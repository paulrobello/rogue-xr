import * as THREE from 'three';

export interface LancetProfile {
  readonly x: number;
  readonly z: number;
  readonly halfWidth: number;
  readonly sill: number;
  readonly spring: number;
  readonly apex: number;
}

export const SINGLE_LANCETS = {
  hall: { x: 2.6, z: -5, halfWidth: 0.6, sill: 1.4, spring: 2.55 },
  study: { x: 0, z: -4, halfWidth: 0.6, sill: 1.4, spring: 2.55 },
};
export const JAMB_WIDTH = 0.12;

const SEGMENTS = 10; // Match the exported stained-glass edges from arch_points.
const EPSILON = 0.001;

/** Bend the baked walnut jambs, keeping the grain and lightmap islands of each face. */
export function fitLancetFrame(part: THREE.BufferGeometry, bay: LancetProfile): void {
  const { index, attributes } = part;
  const { position, normal, uv, uv1 } = attributes;
  if (!index || !position || !normal || !uv || !uv1) return;
  const kept: number[] = [];
  const jambs: number[] = [];
  const edges = new Map<number, number>();
  for (let i = 0; i < index.count; i += 3) {
    const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const heights = face.map((v) => position.getY(v));
    const inFrame = face.every((v) => {
      const inset = Math.abs(position.getX(v) - bay.x) - bay.halfWidth;
      return inset >= -EPSILON && inset <= JAMB_WIDTH + EPSILON;
    });
    if (inFrame && Math.min(...heights) >= bay.apex - EPSILON) continue;
    if (!inFrame || Math.max(...heights) <= bay.apex || Math.min(...heights) > bay.sill) {
      kept.push(...face);
      continue;
    }
    // Each triangle on a jamb has exactly one vertical edge, independent of the diagonal.
    for (const bottom of face) {
      if (position.getY(bottom) > bay.sill) continue;
      const top = face.find(
        (v) =>
          position.getY(v) > bay.apex &&
          position.getX(v) === position.getX(bottom) &&
          position.getZ(v) === position.getZ(bottom),
      );
      if (top !== undefined) edges.set(bottom, top);
    }
    jambs.push(...face);
  }
  if (!edges.size) return;

  const positions: number[] = [];
  const normals: number[] = [];
  const grain: number[] = [];
  const light: number[] = [];
  const offsets = new Map<number, number>();
  const vertex = (a: number, b: number, t: number, angle: number, x: number, y: number): void => {
    positions.push(x, y, position.getZ(a));
    const nx = normal.getX(a);
    const side = Math.sign(position.getX(a) - bay.x);
    normals.push(
      nx * Math.cos(angle),
      normal.getY(a) + side * nx * Math.sin(angle),
      normal.getZ(a),
    );
    for (const [attr, out] of [
      [uv, grain],
      [uv1, light],
    ] as const) {
      out.push(
        THREE.MathUtils.lerp(attr.getX(a), attr.getX(b), t),
        THREE.MathUtils.lerp(attr.getY(a), attr.getY(b), t),
      );
    }
  };
  for (const v of new Set(kept)) {
    offsets.set(v, positions.length / 3);
    vertex(v, v, 0, 0, position.getX(v), position.getY(v));
  }
  for (const [bottom, top] of edges) {
    const x = position.getX(bottom);
    const y = position.getY(bottom);
    offsets.set(bottom, positions.length / 3);
    vertex(bottom, bottom, 0, 0, x, y);
    offsets.set(top, positions.length / 3);
    const side = Math.sign(x - bay.x);
    const radius = Math.abs(x - bay.x) + bay.halfWidth;
    const end = Math.acos(bay.halfWidth / radius);
    const straight = bay.spring - y;
    for (let i = 0; i <= SEGMENTS; i++) {
      const angle = (i * end) / SEGMENTS;
      const t = (straight + radius * angle) / (straight + radius * end);
      const dx = radius * Math.cos(angle) - bay.halfWidth;
      vertex(bottom, top, t, angle, bay.x + side * dx, bay.spring + radius * Math.sin(angle));
    }
  }
  const indices = kept.map((v) => offsets.get(v) as number);
  // The two ends of each edge index consecutive vertices. Sliding both up one
  // row reproduces the original face winding along the whole arch.
  for (let row = 0; row <= SEGMENTS; row++) {
    for (const v of jambs) {
      const offset = offsets.get(v);
      if (offset === undefined) return;
      indices.push(offset + row);
    }
  }
  part.setIndex(indices);
  part.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  part.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  part.setAttribute('uv', new THREE.Float32BufferAttribute(grain, 2));
  part.setAttribute('uv1', new THREE.Float32BufferAttribute(light, 2));
  part.computeBoundingBox();
  part.computeBoundingSphere();
}
