'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Loader2, RotateCcw } from 'lucide-react';

export default function StlViewer({ fileId }: { fileId: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    setLoading(true);
    setError(null);

    const width = container.clientWidth || 600;
    const height = container.clientHeight || 400;

    // Scène et caméra
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x18181b);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 2000);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(window.devicePixelRatio);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Contrôles souris
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controlsRef.current = controls;

    // Éclairage studio
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight1.position.set(1, 2, 1.5);
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0x93c5fd, 0.6);
    dirLight2.position.set(-1.5, -1, -1);
    scene.add(dirLight2);

    // Grille au sol
    const grid = new THREE.GridHelper(100, 20, 0x3f3f46, 0x27272a);
    scene.add(grid);

    // Chargement du fichier STL via notre API sécurisée
    const loader = new STLLoader();
    loader.load(
      `/api/file/${fileId}`,
      (geometry) => {
        geometry.computeVertexNormals();
        geometry.center();

        // Mise à l'échelle automatique pour tenir dans la vue
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;
        const maxDim = Math.max(
          box.max.x - box.min.x,
          box.max.y - box.min.y,
          box.max.z - box.min.z
        );
        const scale = 50 / (maxDim || 1);

        const material = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          roughness: 0.35,
          metalness: 0.15,
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.scale.set(scale, scale, scale);
        // Orienter correctement (Z-up STL vers Y-up Three.js)
        mesh.rotation.x = -Math.PI / 2;

        // Poser le modèle sur la grille
        const scaledHeight = (box.max.z - box.min.z) * scale;
        mesh.position.y = scaledHeight / 2;

        scene.add(mesh);

        camera.position.set(65, 50, 65);
        controls.target.set(0, scaledHeight / 2, 0);
        controls.update();

        setLoading(false);
      },
      undefined,
      () => {
        setError('Impossible de charger le modèle 3D.');
        setLoading(false);
      }
    );

    let animId: number;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
    };
  }, [fileId]);

  const resetCamera = () => {
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.set(65, 50, 65);
      controlsRef.current.target.set(0, 15, 0);
      controlsRef.current.update();
    }
  };

  return (
    <div className="relative w-full h-[420px] rounded-xl overflow-hidden border border-zinc-700 bg-zinc-900">
      <div ref={containerRef} className="w-full h-full" />

      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-900/80 text-zinc-200 gap-2">
          <Loader2 className="w-8 h-8 animate-spin text-sky-400" />
          <span className="text-sm">Chargement du modèle 3D...</span>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-900/90 text-red-400 text-sm">
          {error}
        </div>
      )}

      {!loading && !error && (
        <button
          onClick={resetCamera}
          title="Recentrer la vue"
          className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 text-xs px-3 py-1.5 rounded-lg border border-zinc-600 transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Recentrer
        </button>
      )}
    </div>
  );
}