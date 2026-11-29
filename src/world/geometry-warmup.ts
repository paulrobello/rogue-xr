import * as THREE from 'three';

const GEOMETRIES_PER_FRAME = 32;

/** Populates this renderer's vertex and index buffers for the mounted floor's shared geometries. */
export async function warmFloorGeometry(
  renderer: THREE.WebGLRenderer,
  root: THREE.Object3D,
  nextFrame: () => Promise<void>,
  isCurrent: () => boolean,
): Promise<void> {
  const geometries = new Set<THREE.BufferGeometry>();
  root.traverse((object) => {
    if (object instanceof THREE.Mesh && object.geometry.getAttribute('position'))
      geometries.add(object.geometry);
  });

  const pending = [...geometries];
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const material = new THREE.MeshBasicMaterial({ toneMapped: false });
  const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  try {
    for (let i = 0; i < pending.length && isCurrent(); i += GEOMETRIES_PER_FRAME) {
      const batch = pending.slice(i, i + GEOMETRIES_PER_FRAME);
      const ranges = batch.map(({ drawRange: { start, count } }) => ({ start, count }));
      const previous = renderer.getRenderTarget();
      const face = renderer.getActiveCubeFace();
      const mip = renderer.getActiveMipmapLevel();
      const xrEnabled = renderer.xr.enabled;
      try {
        for (const geometry of batch) {
          // Three.js sets up buffers even for a zero-count draw.
          geometry.setDrawRange(0, 0);
          const mesh = new THREE.Mesh(geometry, material);
          mesh.frustumCulled = false;
          scene.add(mesh);
        }
        renderer.xr.enabled = false;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      } finally {
        for (const [index, geometry] of batch.entries())
          geometry.setDrawRange(ranges[index].start, ranges[index].count);
        scene.clear();
        renderer.xr.enabled = xrEnabled;
        renderer.setRenderTarget(previous, face, mip);
      }
      await nextFrame();
    }
  } finally {
    material.dispose();
    target.dispose();
  }
}
