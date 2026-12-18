'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Loader2, Maximize2, RotateCcw } from 'lucide-react';

// Dimensions exactes du plateau d'impression (en mm)
const BED_LENGTH_MM = 365; // Axe X (gauche -> droite)
const BED_WIDTH_MM = 295; // Axe Z (fond -> avant)
const GRID_STEP_MM = 10; // Un carreau = 10 mm (1 cm)

interface ModelDimensions {
  x: number;
  y: number;
  z: number;
}

// Crée la texture du plateau d'impression gradué avec la mention "Front"
function createBuildPlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1460; // Ratio exact 365 * 4
  canvas.height = 1180; // Ratio exact 295 * 4
  const ctx = canvas.getContext('2d')!;

  // Fond anthracite type plaque PEI texturée
  ctx.fillStyle = '#232529';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const pxPerMmX = canvas.width / BED_LENGTH_MM;
  const pxPerMmZ = canvas.height / BED_WIDTH_MM;

  // Quadrillage fin tous les 10 mm (1 cm)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.5;

  for (let x = 0; x <= BED_LENGTH_MM; x += GRID_STEP_MM) {
    const px = x * pxPerMmX;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, canvas.height);
    ctx.stroke();
  }

  for (let z = 0; z <= BED_WIDTH_MM; z += GRID_STEP_MM) {
    const pz = z * pxPerMmZ;
    ctx.beginPath();
    ctx.moveTo(0, pz);
    ctx.lineTo(canvas.width, pz);
    ctx.stroke();
  }

  // Quadrillage principal tous les 50 mm (5 cm)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 2.5;

  for (let x = 0; x <= BED_LENGTH_MM; x += 50) {
    const px = x * pxPerMmX;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, canvas.height);
    ctx.stroke();
  }

  for (let z = 0; z <= BED_WIDTH_MM; z += 50) {
    const pz = z * pxPerMmZ;
    ctx.beginPath();
    ctx.moveTo(0, pz);
    ctx.lineTo(canvas.width, pz);
    ctx.stroke();
  }

  // Bordure extérieure blanche/grise
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);

  // Indications de dimensions et "FRONT" en bas du plateau
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    `FRONT  —  ${BED_LENGTH_MM} × ${BED_WIDTH_MM} mm`,
    canvas.width / 2,
    canvas.height - 24
  );

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export default function StlViewer({ fileId }: { fileId: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState<ModelDimensions | null>(null);

  const resetCamera = () => {
    if (!cameraRef.current || !controlsRef.current) return;
    // Vue isométrique par défaut embrassant tout le plateau 365x295mm
    cameraRef.current.position.set(0, 260, 340);
    controlsRef.current.target.set(0, 20, 0);
    controlsRef.current.update();
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    setLoading(true);
    setError(null);
    setDimensions(null);

    const width = container.clientWidth || 600;
    const height = container.clientHeight || 400;

    // 1. Scène
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#121316');

    // 2. Caméra configurée en millimètres (near = 1mm, far = 5000mm)
    const camera = new THREE.PerspectiveCamera(45, width / height, 1, 5000);
    camera.position.set(0, 260, 340);
    cameraRef.current = camera;

    // 3. Renderer
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // 4. Contrôles souris
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 20, 0);
    controls.maxPolarAngle = Math.PI / 2 - 0.02; // Empêche de passer sous le plateau
    controlsRef.current = controls;

    // 5. Éclairage studio
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.75);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.1);
    dirLight1.position.set(220, 420, 260);
    dirLight1.castShadow = true;
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0x93c5fd, 0.45);
    dirLight2.position.set(-250, 200, -220);
    scene.add(dirLight2);

    // 6. Construction du plateau d'impression fixe (365 mm x 295 mm)
    const bedGroup = new THREE.Group();

    const plateTexture = createBuildPlateTexture();
    const plateGeo = new THREE.BoxGeometry(BED_LENGTH_MM, 3, BED_WIDTH_MM);
    const darkEdgeMat = new THREE.MeshStandardMaterial({
      color: 0x18191c,
      roughness: 0.8,
    });
    const topFaceMat = new THREE.MeshStandardMaterial({
      map: plateTexture,
      roughness: 0.65,
      metalness: 0.1,
    });

    const plateMesh = new THREE.Mesh(plateGeo, [
      darkEdgeMat,
      darkEdgeMat,
      topFaceMat,
      darkEdgeMat,
      darkEdgeMat,
      darkEdgeMat,
    ]);
    plateMesh.position.y = -1.5; // Surface supérieure exactement à Y = 0
    plateMesh.receiveShadow = true;
    bedGroup.add(plateMesh);

    // Languette "Front" avant comme sur Bambu Studio / OrcaSlicer
    const tabGeo = new THREE.BoxGeometry(96, 3, 18);
    const tabMesh = new THREE.Mesh(tabGeo, darkEdgeMat);
    tabMesh.position.set(0, -1.5, BED_WIDTH_MM / 2 + 9);
    bedGroup.add(tabMesh);

    scene.add(bedGroup);

    // 7. Chargement annulable du fichier STL à l'échelle réelle (1 unité = 1 mm)
    const abortController = new AbortController();
    let loadedGeometry: THREE.BufferGeometry | null = null;
    let loadedMaterial: THREE.MeshStandardMaterial | null = null;

    (async () => {
      try {
        const res = await fetch(`/api/file/${fileId}`, {
          signal: abortController.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const buffer = await res.arrayBuffer();
        if (abortController.signal.aborted) return;

        const loader = new STLLoader();
        const geometry = loader.parse(buffer);
        loadedGeometry = geometry;

        geometry.computeVertexNormals();
        geometry.computeBoundingBox();

        const box = geometry.boundingBox!;
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        // Centrer horizontalement (X, Z) au milieu du plateau et poser la base à Y = 0
        geometry.translate(-center.x, -box.min.y, -center.z);

        setDimensions({
          x: Math.round(size.x * 10) / 10,
          z: Math.round(size.z * 10) / 10,
          y: Math.round(size.y * 10) / 10,
        });

        const exceedsBed = size.x > BED_LENGTH_MM || size.z > BED_WIDTH_MM;

        const material = new THREE.MeshStandardMaterial({
          color: exceedsBed ? 0xf87171 : 0xb8bec8,
          roughness: 0.42,
          metalness: 0.12,
        });
        loadedMaterial = material;

        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);

        controls.target.set(0, Math.min(size.y / 2, 120), 0);
        controls.update();

        setLoading(false);
      } catch (err) {
        if (abortController.signal.aborted) return;
        console.error('Erreur chargement STL:', err);
        setError('Impossible de charger ce fichier 3D.');
        setLoading(false);
      }
    })();

    // 8. Boucle d'animation
    let animationFrameId: number;
    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // 9. Redimensionnement responsive via ResizeObserver
    const handleResize = () => {
      const newW = container.clientWidth;
      const newH = container.clientHeight;
      if (newW > 0 && newH > 0) {
        camera.aspect = newW / newH;
        camera.updateProjectionMatrix();
        renderer.setSize(newW, newH);
      }
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    return () => {
      abortController.abort();
      resizeObserver.disconnect();
      cancelAnimationFrame(animationFrameId);
      controls.dispose();
      loadedGeometry?.dispose();
      loadedMaterial?.dispose();
      plateGeo.dispose();
      tabGeo.dispose();
      darkEdgeMat.dispose();
      topFaceMat.dispose();
      plateTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [fileId]);

  const exceedsBed =
    dimensions !== null &&
    (dimensions.x > BED_LENGTH_MM || dimensions.z > BED_WIDTH_MM);

  return (
    <div className="relative w-full h-full min-h-[280px] sm:min-h-[380px] bg-zinc-950 rounded-xl overflow-hidden border border-zinc-800">
      <div ref={containerRef} className="w-full h-full" />

      {/* Badge dimensions réelles en mm + info plateau */}
      {dimensions && !loading && (
        <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2 pointer-events-none">
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium backdrop-blur border ${
              exceedsBed
                ? 'bg-red-950/85 border-red-500/50 text-red-200'
                : 'bg-zinc-900/85 border-zinc-700/80 text-zinc-200'
            }`}
          >
            <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
            <span>
              Modèle : <strong>{dimensions.x}</strong> ×{' '}
              <strong>{dimensions.z}</strong> × <strong>{dimensions.y} mm</strong>
            </span>
          </div>

          <div className="px-2.5 py-1 rounded-lg text-[11px] bg-zinc-900/80 border border-zinc-800 text-zinc-400 backdrop-blur">
            Plateau : {BED_LENGTH_MM} × {BED_WIDTH_MM} mm (1 carreau = 10 mm)
          </div>
        </div>
      )}

      {/* Bouton recentrer la vue */}
      {!loading && !error && (
        <button
          type="button"
          onClick={resetCamera}
          title="Recentrer la caméra sur le plateau"
          className="absolute bottom-3 right-3 flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 rounded-lg text-xs transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Vue plateau
        </button>
      )}

      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/80 text-zinc-300 text-xs">
          <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
          <span>Chargement du modèle 3D à l&apos;échelle...</span>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/90 text-red-400 text-xs p-4 text-center">
          {error}
        </div>
      )}
    </div>
  );
}
