import * as THREE from 'three';
import { expect, it } from 'vitest';
import { FURNISHED_ROOMS_VERSION } from '../src/combat/encounter-choice.ts';
import { STAIR_OUTWARD } from '../src/floor/stair-footprint.ts';
import { floorSeedFor } from '../src/rules/run.ts';
import { playableFloorPlan } from '../src/world/floor-view.ts';
import { buildFloorWorld } from '../src/world/floor-world.ts';
import {
  dressHallDecor,
  dressHallStatues,
  hallEndpointDecorKind,
  hallEndpointSites,
} from '../src/world/hall-statues.ts';

it.each([1, 2, 3] as const)('grounds a statue in the floor %i dead-end corridor', (floor) => {
  const world = buildFloorWorld(
    playableFloorPlan(floorSeedFor('SP1RE010', floor), FURNISHED_ROOMS_VERSION, floor),
  );
  const sites = hallEndpointSites(world);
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

it('keeps SP1RE010 on the approved statue while mixing passive endpoint décor by seed', () => {
  const kinds = ([1, 2, 3] as const).map((floor) => {
    const world = buildFloorWorld(
      playableFloorPlan(floorSeedFor('SP1RE010', floor), FURNISHED_ROOMS_VERSION, floor),
    );
    const site = hallEndpointSites(world)[0];
    if (!site) throw Error(`Expected a sealed endpoint on floor ${floor}`);
    const kind = hallEndpointDecorKind(world, site.room);
    world.dispose();
    return kind;
  });
  expect(kinds[0]).toBe('statue');
  expect(new Set(kinds).size).toBeGreaterThan(1);
});

it('mounts passive endpoint décor facing into the corridor with a fixture collider', () => {
  const world = buildFloorWorld(
    playableFloorPlan(floorSeedFor('SP1RE010', 3), FURNISHED_ROOMS_VERSION, 3),
  );
  const sites = hallEndpointSites(world);
  const existing = world.colliders[sites[0]?.room ?? 0].length;
  const template = new THREE.Group();
  const object = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.55, 0.56));
  object.position.y = 0.775;
  template.add(object);
  dressHallDecor(world, sites, template);
  const room = sites[0]?.room;
  if (room === undefined) throw Error('Expected a sealed endpoint');
  const mounted = world.roomGroups[room].children.find((child) =>
    child.name.startsWith('hall-endpoint-'),
  );
  expect(mounted).toBeDefined();
  expect(world.colliders[room].length).toBeGreaterThan(existing);
  world.dispose();
  object.geometry.dispose();
  (object.material as THREE.Material).dispose();
});

it.each([
  ['SP1RE010', 2],
  ['DNGS80EC', 3],
] as const)('hangs %s floor %i endpoint art above the rail without a blocker', (seed, floor) => {
  const world = buildFloorWorld(
    playableFloorPlan(floorSeedFor(seed, floor), FURNISHED_ROOMS_VERSION, floor),
  );
  const sites = hallEndpointSites(world);
  const [{ room }] = sites;
  const existing = world.colliders[room].length;
  const texture = new THREE.Texture();
  dressHallDecor(world, sites, null, texture);
  const picture = world.roomGroups[room].getObjectByName('hall-endpoint-wall-art');
  if (!picture) throw Error('Missing terminal corridor painting');
  const bounds = new THREE.Box3().setFromObject(picture);
  expect(bounds.min.y).toBeCloseTo(1.65);
  expect(bounds.max.y).toBeLessThan(2.5);
  expect(
    picture.children.some(
      (node) =>
        node instanceof THREE.Mesh &&
        node.material instanceof THREE.MeshBasicMaterial &&
        node.material.map === texture,
    ),
  ).toBe(true);
  expect(world.colliders[room]).toHaveLength(existing);
  world.dispose();
  texture.dispose();
});

it('uses glazed ceramic and metallic inlays on the PAT00000 vase without covering the mouth', () => {
  const world = buildFloorWorld(playableFloorPlan('PAT00000', 45, 1));
  try {
    dressHallDecor(world, hallEndpointSites(world), null);
    const urn = world.group.getObjectByName('hall-endpoint-urn');
    if (!(urn instanceof THREE.Mesh)) throw Error('No vase');
    expect(urn.material.map.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(urn.material.bumpMap).toBe(urn.material.metalnessMap);
    const pixels = urn.material.metalnessMap.image.data as Uint8Array;
    const metal = new Set(pixels.filter((_, i) => i % 4 === 2));
    expect(metal.size).toBeGreaterThan(1);
    expect(urn.geometry.parameters.points.at(-1).y).toBeLessThan(0.6);
  } finally {
    world.dispose();
  }
});
