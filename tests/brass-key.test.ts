// @vitest-environment node

import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { generateFloor } from '../src/floor/generate.ts';
import { BrassKeyStand } from '../src/world/brass-key.ts';
import { buildFloorWorld } from '../src/world/floor-world.ts';
import { nodeGeometryLoader } from './helpers/gltf-node.ts';

it('seats the PAT00000 brass rack at the raycast wall datum', async () => {
  const bytes = await readFile('public/assets/props/brass-key-kit/brass-key-kit.glb');
  const art = (
    await nodeGeometryLoader().parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
    )
  ).scene;
  const world = buildFloorWorld(generateFloor('PAT00000'));
  const stand = BrassKeyStand.mount(world, art, []);
  const rack = new THREE.Box3().setFromObject(stand.object);
  const local = rack.clone().applyMatrix4(stand.object.matrixWorld.clone().invert());
  expect(local.min.z).toBeGreaterThanOrEqual(-0.002);
  expect(local.min.z).toBeLessThan(0.002);
  expect(stand.key.visible).toBe(true);
  stand.dispose();
  world.dispose();
});
