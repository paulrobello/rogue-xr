import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PbrSet } from './materials.ts';

export function fixtureBox(
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  bevel = 0,
): THREE.BufferGeometry {
  const box = bevel
    ? new RoundedBoxGeometry(width, height, depth, 1, bevel)
    : new THREE.BoxGeometry(width, height, depth);
  // Six face islands, in three.js box order. Cabinet wood and metals tile every half metre.
  const uv = box.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const axis = Math.floor((3 * i) / uv.count);
    uv.setXY(
      i,
      uv.getX(i) * (axis === 0 ? depth : width) * 2 + x,
      uv.getY(i) * (axis === 1 ? depth : height) * 2 + y,
    );
  }
  return box.translate(x, y, z);
}

/** One draw per finish on a rigid part. Only the merged geometry survives the build. */
export function fixtureGeometry(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const surfaces = parts.map((part) => {
    if (!part.index) return part;
    const surface = part.toNonIndexed();
    part.dispose();
    return surface;
  });
  const geometry = mergeGeometries(surfaces);
  for (const surface of surfaces) surface.dispose();
  return geometry;
}

export function dressFixture(
  set: PbrSet,
  environment: THREE.Texture | null,
  finishes: readonly (readonly [
    THREE.MeshStandardMaterial,
    'walnut' | 'brass-aged' | 'brass-polished',
  ])[],
): void {
  for (const [material, slot] of finishes) {
    const source = set.materials.get(slot);
    if (!source) continue;
    material.map = source.map;
    material.normalMap = source.normalMap;
    material.normalScale.setScalar(0.13);
    material.roughnessMap = source.roughnessMap;
    material.envMap = environment;
    material.envMapIntensity = 0.5;
    material.needsUpdate = true;
  }
}
