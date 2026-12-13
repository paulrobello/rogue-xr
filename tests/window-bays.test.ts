// @vitest-environment node
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { FloorPlan, PlacedRoom } from '../src/floor/generate.ts';
import { dressWindowBays, exposedWindowBays } from '../src/world/window-bays.ts';
import { nodeGeometryLoader } from './helpers/gltf-node.ts';

function room(
  index: number,
  templateId: string,
  position: [number, number],
  turns: 0 | 1 | 2 | 3 = 0,
): PlacedRoom {
  return {
    index,
    templateId,
    position,
    turns,
    role: 'combat',
    wing: 0,
    depth: 0,
    encounter: null,
    loot: [],
  };
}
function plan(rooms: PlacedRoom[]): FloorPlan {
  return { seed: 'test', rooms, connections: [], sealed: [], guardianRoom: 0 };
}

describe('window bays', () => {
  it.each([
    ['study', 0, -4],
    ['hall', 2.6, -5],
  ] as const)(
    'fits the %s walnut frame to both curves of the shipped glass',
    async (id, center, wall) => {
      const bytes = Uint8Array.from(await readFile(`public/assets/rooms/${id}/${id}.glb`));
      const { scene } = await nodeGeometryLoader().parseAsync(bytes.buffer, '');
      const model = scene.clone(true);
      const cleanup = dressWindowBays(
        model,
        { ...plan([room(0, id, [0, 0])]), seed: 'DNGS80EC' },
        0,
        1,
      );
      const bay = model.getObjectByName('window-bay-0');
      if (!bay) throw new Error(`Missing ${id} window`);
      model.updateMatrixWorld(true);
      const ray = new THREE.Raycaster();
      const hit = (x: number, y: number) => {
        ray.set(new THREE.Vector3(center + x, y, wall + 0.5), new THREE.Vector3(0, 0, -1));
        return ray.intersectObject(bay, true)[0];
      };
      for (const side of [-1, 1]) {
        for (const y of [1.8, 2.53, 2.68, 2.94, 3.12, 3.36, 3.52]) {
          const rise = Math.max(0, y - 2.55);
          const edge = Math.sqrt(1.2 ** 2 - rise ** 2) - 0.6;
          const wood = hit(side * (edge + 0.05), y);
          expect(wood?.point.z, `frame at height ${y}`).toBeCloseTo(wall + 0.08, 4);
          expect(wood?.uv?.toArray().every(Number.isFinite)).toBe(true);
          expect(wood?.uv1?.toArray().every(Number.isFinite)).toBe(true);
          expect(hit(side * (edge - 0.025), y)?.point.z).toBeCloseTo(wall + 0.01, 4);
        }
        expect(hit(side * 0.49, 3.65)).toBeUndefined();
        expect(hit(side * 0.66, 3.4)?.point.z).not.toBeCloseTo(wall + 0.08, 4);
      }
      expect(hit(0.01, 3.64)?.point.z).toBeCloseTo(wall + 0.08, 4);
      expect(hit(0.2, 1.35)?.point.z).toBeCloseTo(wall + 0.26, 4);
      cleanup();
      expect(model.getObjectByName('window-bay-0')).toBeUndefined();
    },
  );

  it('blocks partial shared wall overlaps without a doorway, including rotated rooms', () => {
    const north = plan([room(0, 'hall', [0, 0]), room(1, 'corridor', [3, -9])]);
    expect(exposedWindowBays(north, 1)).toEqual([]);
    const east = plan([room(0, 'hall', [0, 0], 1), room(1, 'corridor', [9, 3], 1)]);
    expect(exposedWindowBays(east, 1)).toEqual([]);
    const beside = plan([room(0, 'hall', [0, 0]), room(1, 'corridor', [-3, -9])]);
    expect(exposedWindowBays(beside, 1)).toEqual([{ room: 0, x: 2.6, z: -5 }]);
  });
  it('extracts the original glazing per instance and releases its owned geometry', () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([2.3, 1.5, -4.99, 2.9, 1.5, -4.99, 2.6, 2.5, -4.99], 3),
    );
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
    const material = new THREE.MeshStandardMaterial();
    material.name = 'hall_stained-glass';
    const source = new THREE.Mesh(geometry, material);
    const model = new THREE.Group();
    model.add(source);
    const exposed = plan([room(0, 'hall', [0, 0])]);
    const cleanup = dressWindowBays(model, exposed, 0, 1);
    const part = model.getObjectByName('window-bay-0')?.children[0] as THREE.Mesh;
    expect(part.material).toBe(material);
    expect(part.geometry.getAttribute('uv')).toBeDefined();
    expect(part.geometry.index?.count).toBe(3);
    expect(source.geometry.index?.count).toBe(0);
    cleanup();
    expect(source.geometry).toBe(geometry);
    expect(model.getObjectByName('window-bay-0')).toBeUndefined();
    const closed = plan([room(0, 'hall', [0, 0]), room(1, 'corridor', [3, -9])]);
    const closeCleanup = dressWindowBays(model, closed, 0, 1);
    expect(model.getObjectByName('shared-window-wall')).toBeDefined();
    expect(source.geometry.index?.count).toBe(0);
    closeCleanup();
    expect(source.geometry).toBe(geometry);
  });
});
