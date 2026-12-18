'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Loader2,
  Maximize2,
  RotateCcw,
  RotateCw,
  Grid,
  Droplets,
  Download,
  SlidersHorizontal,
} from 'lucide-react';

const GRID_STEP_MM = 10; // Un carreau = 10 mm (1 cm)
const BED_STORAGE_KEY = 'vitrine_stl_bed_profile_v1';

interface BedProfile {
  id: string;
  label: string;
  lengthMm: number; // Axe X
  widthMm: number; // Axe Z
}

const BED_PRESETS: BedProfile[] = [
  { id: 'default', label: 'Plateau actuel (365 × 295)', lengthMm: 365, widthMm: 295 },
  { id: 'photon_m7_max', label: 'Anycubic Photon M7 Max (298 × 164)', lengthMm: 298, widthMm: 164 },
  { id: 'photon_m5s', label: 'Anycubic Photon M5s (218 × 123)', lengthMm: 218, widthMm: 123 },
  { id: 'photon_mono_4', label: 'Anycubic Photon Mono 4 (153 × 87)', lengthMm: 153, widthMm: 87 },
  { id: 'fdm_256', label: 'FDM Standard (256 × 256)', lengthMm: 256, widthMm: 256 },
  { id: 'custom', label: 'Personnalisé...', lengthMm: 220, widthMm: 120 },
];

interface ModelDimensions {
  x: number;
  y: number;
  z: number;
}

interface LysFallbackPreview {
  previewDataUrl: string | null;
  sceneInfo: {
    fileCount: number;
    entries: string[];
    printer?: string;
    resin?: string;
  } | null;
}

function loadSavedBed(): { presetId: string; lengthMm: number; widthMm: number } {
  if (typeof window === 'undefined') {
    return { presetId: 'default', lengthMm: 365, widthMm: 295 };
  }
  try {
    const raw = window.localStorage.getItem(BED_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        presetId?: string;
        lengthMm?: number;
        widthMm?: number;
      };
      if (
        parsed.presetId &&
        typeof parsed.lengthMm === 'number' &&
        typeof parsed.widthMm === 'number' &&
        parsed.lengthMm >= 40 &&
        parsed.widthMm >= 40
      ) {
        return {
          presetId: parsed.presetId,
          lengthMm: parsed.lengthMm,
          widthMm: parsed.widthMm,
        };
      }
    }
  } catch {
    // ignorer
  }
  return { presetId: 'default', lengthMm: 365, widthMm: 295 };
}

// Estimation exacte du volume signé du maillage en cm³ (1 unité = 1 mm -> mm³ / 1000 = cm³)
function computeMeshVolumeCm3(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute('position');
  if (!pos || pos.count < 3) return 0;

  const index = geometry.getIndex();
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const cross = new THREE.Vector3();

  let signedVolumeMm3 = 0;

  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      v0.fromBufferAttribute(pos, index.getX(i));
      v1.fromBufferAttribute(pos, index.getX(i + 1));
      v2.fromBufferAttribute(pos, index.getX(i + 2));
      cross.crossVectors(v1, v2);
      signedVolumeMm3 += v0.dot(cross) / 6;
    }
  } else {
    for (let i = 0; i < pos.count; i += 3) {
      v0.fromBufferAttribute(pos, i);
      v1.fromBufferAttribute(pos, i + 1);
      v2.fromBufferAttribute(pos, i + 2);
      cross.crossVectors(v1, v2);
      signedVolumeMm3 += v0.dot(cross) / 6;
    }
  }

  return Math.round((Math.abs(signedVolumeMm3) / 1000) * 10) / 10;
}

// Crée la texture du plateau d'impression gradué avec la mention "Front"
function createBuildPlateTexture(
  bedLengthMm: number,
  bedWidthMm: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(512, Math.round(bedLengthMm * 4));
  canvas.height = Math.max(512, Math.round(bedWidthMm * 4));
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#232529';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const pxPerMmX = canvas.width / bedLengthMm;
  const pxPerMmZ = canvas.height / bedWidthMm;

  // Quadrillage fin tous les 10 mm (1 cm)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.5;

  for (let x = 0; x <= bedLengthMm; x += GRID_STEP_MM) {
    const px = x * pxPerMmX;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, canvas.height);
    ctx.stroke();
  }

  for (let z = 0; z <= bedWidthMm; z += GRID_STEP_MM) {
    const pz = z * pxPerMmZ;
    ctx.beginPath();
    ctx.moveTo(0, pz);
    ctx.lineTo(canvas.width, pz);
    ctx.stroke();
  }

  // Quadrillage principal tous les 50 mm (5 cm)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 2.5;

  for (let x = 0; x <= bedLengthMm; x += 50) {
    const px = x * pxPerMmX;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, canvas.height);
    ctx.stroke();
  }

  for (let z = 0; z <= bedWidthMm; z += 50) {
    const pz = z * pxPerMmZ;
    ctx.beginPath();
    ctx.moveTo(0, pz);
    ctx.lineTo(canvas.width, pz);
    ctx.stroke();
  }

  // Bordure extérieure
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);

  // Indications de dimensions et "FRONT" en bas du plateau
  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  const fontSize = Math.max(20, Math.min(30, Math.round(canvas.width / 46)));
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(
    `FRONT  —  ${bedLengthMm} × ${bedWidthMm} mm`,
    canvas.width / 2,
    canvas.height - Math.max(18, Math.round(fontSize * 0.8))
  );

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export default function StlViewer({
  fileId,
  fileType = 'stl',
}: {
  fileId: string;
  fileType?: 'stl' | 'lys';
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);
  const materialRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const originalGeoRef = useRef<THREE.BufferGeometry | null>(null);
  const bedGroupRef = useRef<THREE.Group | null>(null);
  const bedDisposablesRef = useRef<Array<{ dispose: () => void }>>([]);

  const [bedPresetId, setBedPresetId] = useState<string>(
    () => loadSavedBed().presetId
  );
  const [bedLengthMm, setBedLengthMm] = useState<number>(
    () => loadSavedBed().lengthMm
  );
  const [bedWidthMm, setBedWidthMm] = useState<number>(
    () => loadSavedBed().widthMm
  );
  const [showBedPicker, setShowBedPicker] = useState(false);

  const [wireframe, setWireframe] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState<ModelDimensions | null>(null);
  const [volumeCm3, setVolumeCm3] = useState<number | null>(null);
  const [lysPreview, setLysPreview] = useState<LysFallbackPreview | null>(null);

  // Persister le profil de plateau sélectionné
  useEffect(() => {
    try {
      window.localStorage.setItem(
        BED_STORAGE_KEY,
        JSON.stringify({
          presetId: bedPresetId,
          lengthMm: bedLengthMm,
          widthMm: bedWidthMm,
        })
      );
    } catch {
      // ignorer
    }
  }, [bedPresetId, bedLengthMm, bedWidthMm]);

  const updateMaterialOverflowColor = useCallback(
    (dims: ModelDimensions | null, lengthMm: number, widthMm: number) => {
      if (!materialRef.current || !dims) return;
      const exceeds = dims.x > lengthMm || dims.z > widthMm;
      materialRef.current.color.setHex(exceeds ? 0xf87171 : 0xb8bec8);
    },
    []
  );

  const rebuildBed = useCallback(
    (scene: THREE.Scene, lengthMm: number, widthMm: number) => {
      if (bedGroupRef.current) {
        scene.remove(bedGroupRef.current);
      }
      for (const item of bedDisposablesRef.current) {
        item.dispose();
      }
      bedDisposablesRef.current = [];

      const bedGroup = new THREE.Group();
      const plateTexture = createBuildPlateTexture(lengthMm, widthMm);
      const plateGeo = new THREE.BoxGeometry(lengthMm, 3, widthMm);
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
      plateMesh.position.y = -1.5;
      plateMesh.receiveShadow = true;
      bedGroup.add(plateMesh);

      const tabWidth = Math.min(96, Math.max(48, Math.round(lengthMm * 0.28)));
      const tabGeo = new THREE.BoxGeometry(tabWidth, 3, 16);
      const tabMesh = new THREE.Mesh(tabGeo, darkEdgeMat);
      tabMesh.position.set(0, -1.5, widthMm / 2 + 8);
      bedGroup.add(tabMesh);

      scene.add(bedGroup);
      bedGroupRef.current = bedGroup;
      bedDisposablesRef.current = [
        plateTexture,
        plateGeo,
        tabGeo,
        darkEdgeMat,
        topFaceMat,
      ];
    },
    []
  );

  const resetCamera = useCallback(() => {
    if (!cameraRef.current || !controlsRef.current) return;
    const maxDim = Math.max(bedLengthMm, bedWidthMm, 180);
    cameraRef.current.position.set(0, maxDim * 0.72, maxDim * 0.94);
    controlsRef.current.target.set(0, 20, 0);
    controlsRef.current.update();
  }, [bedLengthMm, bedWidthMm]);

  // Recentre et pose la pièce sur le plateau (Y = 0) + recalcule les dimensions
  const seatMeshOnBed = useCallback(
    (geometry: THREE.BufferGeometry) => {
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      geometry.translate(-center.x, -box.min.y, -center.z);
      geometry.computeBoundingSphere();

      const nextDims: ModelDimensions = {
        x: Math.round(size.x * 10) / 10,
        z: Math.round(size.z * 10) / 10,
        y: Math.round(size.y * 10) / 10,
      };
      setDimensions(nextDims);
      updateMaterialOverflowColor(nextDims, bedLengthMm, bedWidthMm);

      if (controlsRef.current) {
        controlsRef.current.target.set(0, Math.min(size.y / 2, 120), 0);
        controlsRef.current.update();
      }
    },
    [bedLengthMm, bedWidthMm, updateMaterialOverflowColor]
  );

  const rotateModel90 = useCallback(
    (axis: 'x' | 'y' | 'z') => {
      const mesh = meshRef.current;
      if (!mesh) return;
      const geo = mesh.geometry as THREE.BufferGeometry;
      if (axis === 'x') geo.rotateX(Math.PI / 2);
      if (axis === 'y') geo.rotateY(Math.PI / 2);
      if (axis === 'z') geo.rotateZ(Math.PI / 2);
      seatMeshOnBed(geo);
    },
    [seatMeshOnBed]
  );

  const resetOrientation = useCallback(() => {
    const mesh = meshRef.current;
    const orig = originalGeoRef.current;
    if (!mesh || !orig) return;
    const oldGeo = mesh.geometry as THREE.BufferGeometry;
    const freshGeo = orig.clone();
    mesh.geometry = freshGeo;
    oldGeo.dispose();
    seatMeshOnBed(freshGeo);
  }, [seatMeshOnBed]);

  // Synchronise le mode filaire en direct
  useEffect(() => {
    if (materialRef.current) {
      materialRef.current.wireframe = wireframe;
    }
  }, [wireframe]);

  // Reconstruit uniquement le plateau quand ses dimensions changent
  useEffect(() => {
    if (!sceneRef.current) return;
    rebuildBed(sceneRef.current, bedLengthMm, bedWidthMm);
    updateMaterialOverflowColor(dimensions, bedLengthMm, bedWidthMm);
  }, [
    bedLengthMm,
    bedWidthMm,
    dimensions,
    rebuildBed,
    updateMaterialOverflowColor,
  ]);

  // Initialisation de la scène WebGL et chargement du fichier 3D
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    setLoading(true);
    setError(null);
    setDimensions(null);
    setVolumeCm3(null);
    setLysPreview(null);

    const width = container.clientWidth || 600;
    const height = container.clientHeight || 400;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#121316');
    sceneRef.current = scene;

    const maxDim = Math.max(bedLengthMm, bedWidthMm, 180);
    const camera = new THREE.PerspectiveCamera(45, width / height, 1, 6000);
    camera.position.set(0, maxDim * 0.72, maxDim * 0.94);
    cameraRef.current = camera;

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

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 20, 0);
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controlsRef.current = controls;

    // Éclairage studio
    scene.add(new THREE.AmbientLight(0xffffff, 0.75));

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.1);
    dirLight1.position.set(220, 420, 260);
    dirLight1.castShadow = true;
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0x93c5fd, 0.45);
    dirLight2.position.set(-250, 200, -220);
    scene.add(dirLight2);

    rebuildBed(scene, bedLengthMm, bedWidthMm);

    const abortController = new AbortController();
    let loadedMaterial: THREE.MeshStandardMaterial | null = null;

    (async () => {
      try {
        const endpoint =
          fileType === 'lys' ? `/api/lys/${fileId}` : `/api/file/${fileId}`;
        const res = await fetch(endpoint, { signal: abortController.signal });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        if (fileType === 'lys') {
          const lysKind = res.headers.get('X-Lys-Kind');
          if (lysKind !== 'stl') {
            const payload = (await res.json()) as {
              kind: string;
              previewDataUrl: string | null;
              sceneInfo: LysFallbackPreview['sceneInfo'];
            };
            if (abortController.signal.aborted) return;
            setLysPreview({
              previewDataUrl: payload.previewDataUrl,
              sceneInfo: payload.sceneInfo,
            });
            setLoading(false);
            return;
          }
        }

        const buffer = await res.arrayBuffer();
        if (abortController.signal.aborted) return;

        const loader = new STLLoader();
        const geometry = loader.parse(buffer);
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();

        // Garder un clone intact pour le bouton "Reset orientation"
        originalGeoRef.current = geometry.clone();

        const vol = computeMeshVolumeCm3(geometry);
        setVolumeCm3(vol);

        const box = geometry.boundingBox!;
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        geometry.translate(-center.x, -box.min.y, -center.z);

        const dims: ModelDimensions = {
          x: Math.round(size.x * 10) / 10,
          z: Math.round(size.z * 10) / 10,
          y: Math.round(size.y * 10) / 10,
        };
        setDimensions(dims);

        const exceeds = dims.x > bedLengthMm || dims.z > bedWidthMm;
        const material = new THREE.MeshStandardMaterial({
          color: exceeds ? 0xf87171 : 0xb8bec8,
          roughness: 0.42,
          metalness: 0.12,
          wireframe,
        });
        loadedMaterial = material;
        materialRef.current = material;

        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        meshRef.current = mesh;
        scene.add(mesh);

        controls.target.set(0, Math.min(size.y / 2, 120), 0);
        controls.update();

        setLoading(false);
      } catch (err) {
        if (abortController.signal.aborted) return;
        console.error('Erreur chargement 3D:', err);
        setError('Impossible de charger ce fichier 3D.');
        setLoading(false);
      }
    })();

    let animationFrameId: number;
    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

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
      if (meshRef.current) {
        (meshRef.current.geometry as THREE.BufferGeometry).dispose();
        meshRef.current = null;
      }
      originalGeoRef.current?.dispose();
      originalGeoRef.current = null;
      loadedMaterial?.dispose();
      materialRef.current = null;
      for (const item of bedDisposablesRef.current) {
        item.dispose();
      }
      bedDisposablesRef.current = [];
      bedGroupRef.current = null;
      sceneRef.current = null;
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // Note: bedLengthMm/bedWidthMm/wireframe sont gérés par des effets dédiés sans recharger le STL
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId, fileType]);

  const handleSelectBedPreset = (presetId: string) => {
    setBedPresetId(presetId);
    const found = BED_PRESETS.find((p) => p.id === presetId);
    if (found && presetId !== 'custom') {
      setBedLengthMm(found.lengthMm);
      setBedWidthMm(found.widthMm);
    }
  };

  const exceedsBed =
    dimensions !== null &&
    (dimensions.x > bedLengthMm || dimensions.z > bedWidthMm);

  return (
    <div className="relative w-full h-full min-h-[280px] sm:min-h-[380px] bg-zinc-950 rounded-xl overflow-hidden border border-zinc-800">
      <div ref={containerRef} className="w-full h-full" />

      {/* Fallback élégant pour les scènes .lys propriétaires (aperçu + métadonnées Lychee) */}
      {lysPreview && !loading && (
        <div className="absolute inset-0 bg-zinc-950 flex flex-col items-center justify-center p-6 gap-4 text-center">
          {lysPreview.previewDataUrl ? (
            <img
              src={lysPreview.previewDataUrl}
              alt="Aperçu scène Lychee"
              className="max-h-[55%] max-w-full object-contain rounded-xl border border-zinc-800 bg-zinc-900 p-2"
            />
          ) : (
            <div className="px-4 py-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs max-w-md">
              Scène Lychee Slicer (format propriétaire binaire sans STL brut
              embarqué).
            </div>
          )}

          <div className="space-y-1.5 text-xs text-zinc-400 max-w-md">
            <p className="text-zinc-200 font-semibold">
              Scène Lychee Slicer (.lys)
            </p>
            {lysPreview.sceneInfo?.printer && (
              <p>Imprimante : {lysPreview.sceneInfo.printer}</p>
            )}
            {lysPreview.sceneInfo?.resin && (
              <p>Résine : {lysPreview.sceneInfo.resin}</p>
            )}
            <p className="text-[11px] text-zinc-500">
              Télécharge ce fichier pour l&apos;ouvrir avec ses supports éditables
              dans Lychee Slicer.
            </p>
          </div>

          <a
            href={`/api/file/${fileId}?download=1`}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-500 hover:bg-indigo-400 text-zinc-950 font-semibold rounded-xl text-xs transition"
          >
            <Download className="w-4 h-4" />
            Télécharger le fichier .lys
          </a>
        </div>
      )}

      {/* Badge dimensions réelles + volume cm³ + info plateau */}
      {dimensions && !loading && !lysPreview && (
        <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium backdrop-blur border ${
                exceedsBed
                  ? 'bg-red-950/85 border-red-500/50 text-red-200'
                  : 'bg-zinc-900/85 border-zinc-700/80 text-zinc-200'
              }`}
            >
              <Maximize2 className="w-3.5 h-3.5 text-sky-400" />
              <span>
                <strong>{dimensions.x}</strong> × <strong>{dimensions.z}</strong>{' '}
                × <strong>{dimensions.y} mm</strong>
              </span>
            </div>

            {volumeCm3 !== null && volumeCm3 > 0 && (
              <div
                title="Volume estimé du maillage (utile pour estimer la résine en mL)"
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-zinc-900/85 border border-zinc-700/80 text-emerald-300 backdrop-blur"
              >
                <Droplets className="w-3.5 h-3.5 text-emerald-400" />
                <span>~{volumeCm3} cm³</span>
              </div>
            )}
          </div>

          {/* Sélecteur de profil de plateau */}
          <div className="relative pointer-events-auto">
            <button
              type="button"
              onClick={() => setShowBedPicker((prev) => !prev)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 backdrop-blur transition"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
              <span>
                Plateau : {bedLengthMm} × {bedWidthMm} mm
              </span>
            </button>

            {showBedPicker && (
              <div className="absolute right-0 mt-1.5 w-64 p-3 rounded-xl bg-zinc-900 border border-zinc-700 shadow-2xl space-y-2.5 z-20 text-xs">
                <p className="font-semibold text-zinc-200">
                  Profil du plateau (mm)
                </p>
                <select
                  value={bedPresetId}
                  onChange={(e) => handleSelectBedPreset(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-zinc-950 border border-zinc-700 rounded-lg text-xs text-zinc-100 focus:outline-none focus:border-sky-500"
                >
                  {BED_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[11px] text-zinc-400">
                    <span>Largeur X (mm)</span>
                    <input
                      type="number"
                      min={50}
                      max={1000}
                      value={bedLengthMm}
                      onChange={(e) => {
                        setBedPresetId('custom');
                        setBedLengthMm(
                          Math.max(50, Math.min(1000, Number(e.target.value) || 50))
                        );
                      }}
                      className="w-full px-2 py-1 bg-zinc-950 border border-zinc-700 rounded-lg text-xs text-zinc-100"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-zinc-400">
                    <span>Profondeur Z (mm)</span>
                    <input
                      type="number"
                      min={50}
                      max={1000}
                      value={bedWidthMm}
                      onChange={(e) => {
                        setBedPresetId('custom');
                        setBedWidthMm(
                          Math.max(50, Math.min(1000, Number(e.target.value) || 50))
                        );
                      }}
                      className="w-full px-2 py-1 bg-zinc-950 border border-zinc-700 rounded-lg text-xs text-zinc-100"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Barre d'outils basse : rotations ±90°, mode filaire, vue plateau */}
      {!loading && !error && !lysPreview && (
        <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 bg-zinc-900/90 border border-zinc-700 rounded-lg p-1 backdrop-blur">
            <button
              type="button"
              onClick={() => rotateModel90('x')}
              title="Pivoter +90° autour de X"
              className="flex items-center gap-1 px-2 py-1 hover:bg-zinc-800 text-zinc-200 rounded text-[11px] font-medium transition"
            >
              <RotateCw className="w-3 h-3 text-rose-400" />X 90°
            </button>
            <button
              type="button"
              onClick={() => rotateModel90('y')}
              title="Pivoter +90° autour de Y"
              className="flex items-center gap-1 px-2 py-1 hover:bg-zinc-800 text-zinc-200 rounded text-[11px] font-medium transition"
            >
              <RotateCw className="w-3 h-3 text-emerald-400" />Y 90°
            </button>
            <button
              type="button"
              onClick={() => rotateModel90('z')}
              title="Pivoter +90° autour de Z"
              className="flex items-center gap-1 px-2 py-1 hover:bg-zinc-800 text-zinc-200 rounded text-[11px] font-medium transition"
            >
              <RotateCw className="w-3 h-3 text-sky-400" />Z 90°
            </button>
            <button
              type="button"
              onClick={resetOrientation}
              title="Réinitialiser l'orientation d'origine"
              className="px-2 py-1 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 rounded text-[11px] transition"
            >
              Reset
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWireframe((prev) => !prev)}
              title="Activer / désactiver le mode filaire"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 border rounded-lg text-xs transition ${
                wireframe
                  ? 'bg-sky-500 text-zinc-950 border-sky-400 font-semibold'
                  : 'bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 border-zinc-700'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              Filaire
            </button>

            <button
              type="button"
              onClick={resetCamera}
              title="Recentrer la caméra sur le plateau"
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 rounded-lg text-xs transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Vue plateau
            </button>
          </div>
        </div>
      )}

      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/80 text-zinc-300 text-xs">
          <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
          <span>
            {fileType === 'lys'
              ? 'Analyse du fichier Lychee (.lys)...'
              : "Chargement du modèle 3D à l'échelle..."}
          </span>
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
