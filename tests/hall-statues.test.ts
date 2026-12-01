import * as THREE from 'three';
import { expect, it } from 'vitest';
import { FURNISHED_ROOMS_VERSION } from '../src/combat/encounter-choice.ts';
import { STAIR_OUTWARD } from '../src/floor/stair-footprint.ts';
import { floorSeedFor } from '../src/rules/run.ts';
import { playableFloorPlan } from '../src/world/floor-view.ts';
import { buildFloorWorld } from '../src/world/floor-world.ts';
import { dressHallStatues, hallStatueSites } from '../src/world/hall-statues.ts';

it.each([1, 2, 3] as const)('grounds a statue in the floor %i dead-end corridor', (floor) => {
  const world = buildFloorWorld(
    playableFloorPlan(floorSeedFor('SP1RE010', floor), FURNISHED_ROOMS_VERSION, floor),
  );
  const sites = hallStatueSites(world);
  expect(sites).toHaveLength(1);
  const [{ room, wall }] = sites;
  const existing = world.colliders[room].length;
  const template = new THREE.Group();
  const object = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.55, 0.56));
  object.position.y = 0.775;
  template.add(object);
  dressHallStatues(world, sites, template);

  const statue = world.roomGroups[room].getObjectByName('hall-clockmaker-statue');
  expect(world.colliders[room]).toHaveLength(existing + 1);
  const box = world.colliders[room].at(-1);
  if (!statue || !box) throw Error('Expected the statue and its collider');
  expect(box.min[1]).toBeCloseTo(0);
  expect(box.max[1]).toBeCloseTo(1.9375);
  expect(box.max[0] - box.min[0]).toBeCloseTo(0.7);
  expect(box.max[2] - box.min[2]).toBeCloseTo(0.7);
  const direction = statue.getWorldDirection(new THREE.Vector3());
  const [dx, dz] = STAIR_OUTWARD[wall.facing];
  const [x, z] = wall.world;
  const backX = dx > 0 ? box.max[0] : box.min[0];
  const backZ = dz > 0 ? box.max[2] : box.min[2];
  expect((x - backX) * dx + (z - backZ) * dz).toBeCloseTo(0.18);
  expect(direction.dot(new THREE.Vector3(dx, 0, dz))).toBeCloseTo(-1);
  expect(world.stairEntry?.room).not.toBe(room);
  world.dispose();
  object.geometry.dispose();
  (object.material as THREE.Material).dispose();
});
