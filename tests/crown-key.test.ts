// @vitest-environment node
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { floorSeedFor } from '../src/rules/run.ts';
import { CrownKey } from '../src/world/crown-key.ts';
import { playableFloorPlan } from '../src/world/floor-view.ts';
import { buildFloorWorld } from '../src/world/floor-world.ts';
import { PuzzleGateVisual } from '../src/world/puzzle-gates.ts';

it('builds a distinct guardian gate with dark steel, red enamel, and crown relief', () => {
  const gate = new PuzzleGateVisual('guardian', 1.6, 2.4);
  expect(gate.object.name).toBe('puzzle-gate-guardian');
  expect(gate.object.getObjectByName('guardian-vault-panel')).toBeTruthy();
  const materials = new Set<THREE.Material>();
  gate.object.traverse((node) => {
    if (node instanceof THREE.Mesh) materials.add(node.material);
  });
  expect(
    [...materials].some((m) => (m as THREE.MeshStandardMaterial).name === 'gate-guardian-enamel'),
  ).toBe(true);
  gate.setOpen(true, true);
  expect(gate.object.getObjectByName('guardian-vault-panel')?.visible).toBe(false);
  gate.dispose();
});

it('mounts, ray-picks, hides, and disposes the guardian crown key', () => {
  const world = buildFloorWorld(playableFloorPlan(floorSeedFor('PAT00007', 2), 46, 2, 'PAT00007'));
  const key = CrownKey.mount(world);
  expect(key?.room).toBe(world.plan.speakingPipes?.cisternRoom);
  if (!key) throw Error('Missing crown key');
  world.current = key.room;
  const at = key.object
    .getObjectByName('guardian-crown-silhouette')
    ?.getWorldPosition(new THREE.Vector3());
  if (!at) throw Error('Missing crown key pose');
  expect(key.near(at, 0.2)).toBe(true);
  expect(key.pick(at.clone().add(new THREE.Vector3(0, 1, 0)), new THREE.Vector3(0, -1, 0))).toEqual(
    expect.objectContaining({ distance: expect.any(Number) }),
  );
  key.sync(true);
  expect(key.near(at, 0.2)).toBe(false);
  expect(key.pick(at, new THREE.Vector3(0, 0, -1))).toBeNull();
  key.dispose();
  world.dispose();
});
