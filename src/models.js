import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/* glTF model loader with a cache. Geometry and materials of a loaded model are shared between clones and flagged so the
   floor-change cleanup (FX3.disposeTree) never disposes them. A failed load just resolves to null: callers keep their procedural fallback. */
const loader = new GLTFLoader();
const cache = new Map();

export function loadModel(name) {
  if (!cache.has(name)) {
    cache.set(name, new Promise((resolve) => {
      loader.load(`${import.meta.env.BASE_URL}models/${name}.glb`, (gltf) => {
        gltf.scene.traverse((o) => { if (o.geometry) o.geometry.userData.shared = true; });
        resolve(gltf.scene);
      }, undefined, () => resolve(null));
    }));
  }
  return cache.get(name);
}

/** A fresh instance of a model scaled to `height` units tall, standing on y = 0 and centred on x/z = 0 (or null if unavailable). */
export async function instantiate(name, height) {
  const src = await loadModel(name);
  if (!src) return null;
  const m = src.clone(true);
  const box = new THREE.Box3().setFromObject(m);
  const size = box.getSize(new THREE.Vector3());
  const s = height / (size.y || 1);
  const wrap = new THREE.Group();
  m.scale.setScalar(s);
  m.position.set(-(box.min.x + size.x / 2) * s, -box.min.y * s, -(box.min.z + size.z / 2) * s);
  wrap.add(m);
  return wrap;
}
