// @vitest-environment node
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { generateFloor } from '../src/floor/generate.ts';
import type { CounterweightPuzzle } from '../src/rules/counterweight.ts';
import { CounterweightStation } from '../src/world/counterweight-station.ts';
import { buildFloorWorld } from '../src/world/floor-world.ts';
import { kitPart } from '../src/world/puzzle-placement.ts';
import { nodeGeometryLoader } from './helpers/gltf-node.ts';

const puzzle = {
  weights: [2, 3, 4],
  target: 6,
  solution: [0, 2],
  missing: 2,
} as const satisfies CounterweightPuzzle;

it('waits for the balanced pair to settle before highlighting the hook', () => {
  const art = new THREE.Group(),
    scale = new THREE.Group(),
    rack = new THREE.Group(),
    beam = new THREE.Group();
  scale.name = 'balance_scale';
  rack.name = 'scale_weights';
  beam.name = 'balance_beam_pivot';
  art.add(scale, rack);
  scale.add(beam);
  for (const name of ['weight', 'knob']) {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.11, 0.1),
      new THREE.MeshStandardMaterial(),
    );
    m.name = name;
    rack.add(m);
  }
  const world = buildFloorWorld(generateFloor('MAPTEST2'));
  const station = new CounterweightStation(world, 0, art);
  const moving = station.object.getObjectByName('counterweight-b-target')!;
  const from = moving.getWorldPosition(new THREE.Vector3());
  station.sync([1], puzzle, false, false, true);
  expect(moving.getWorldPosition(new THREE.Vector3()).distanceTo(from)).toBeLessThan(1e-5);
  station.update(0.2);
  const lifted = moving.getWorldPosition(new THREE.Vector3());
  expect(lifted.y).toBeGreaterThan(from.y + 0.025);
  station.update(0.8);
  expect(Math.abs(station.beam.rotation.z)).toBeGreaterThan(0.15);
  station.sync([0, 1], puzzle, false, true, true);
  expect(station.hookReady).toBe(false);
  station.sync(puzzle.solution, puzzle, false, false, true);
  expect(station.hookReady).toBe(false);
  const cue = station.object.getObjectByName('counterweight-hook-ready');
  expect(cue?.visible).toBe(false);
  for (let frame = 0; frame < 95; frame++) station.update(1 / 60);
  expect(station.beam.rotation.z).toBeCloseTo(0);
  expect(station.hookReady).toBe(true);
  expect(cue?.visible).toBe(true);
  const target = station.object.getObjectByName('counterweight-a-target')!;
  expect(target.parent?.parent).toBe(station.beam);
  station.sync(puzzle.solution, puzzle, true, false, true);
  expect(station.hookReady).toBe(false);
  expect(cue?.visible).toBe(false);
  expect(target.parent?.parent).toBe(station.object);
  expect(station.near(target.getWorldPosition(new THREE.Vector3()), 0.3)).toBeNull();
  station.dispose();
  world.dispose();
});

it('seats the shipped weights on level pans and keeps parked weights clear throughout each swing', async () => {
  const [instrument, calibration] = await Promise.all(
    ['puzzle-instruments', 'calibration-kit'].map(async (name) => {
      const data = await readFile(`public/assets/props/${name}/${name}.glb`);
      return (
        await nodeGeometryLoader().parseAsync(
          data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
          '',
        )
      ).scene;
    }),
  );
  const world = buildFloorWorld(generateFloor('MAPTEST2'));
  const station = new CounterweightStation(world, 0, instrument);
  station.dress(calibration);
  station.placeLooseWeight(puzzle, []);
  station.sync([], puzzle, false, true);
  const parked = kitPart(station.object, 'counterweight-c-target');
  expect(parked.parent?.visible).toBe(false);
  expect(station.pickupRoom).toBeDefined();
  expect(station.pickupRoom).not.toBe(station.room);
  const mount = kitPart(world.group, 'counterweight-pickup-shelf');
  const loose = kitPart(mount, 'counterweight-pickup-target');
  const pickupAt = loose.getWorldPosition(new THREE.Vector3());
  const origin = mount.localToWorld(new THREE.Vector3(0, 0.1, 1));
  const direction = pickupAt.clone().sub(origin).normalize();
  world.current = station.room;
  expect(station.near(pickupAt, 0.02)).toBeNull();
  world.current = station.pickupRoom ?? station.room;
  expect(station.near(pickupAt, 0.02)?.action).toBe('collect');
  expect(station.pick(origin, direction)?.action).toBe('collect');
  station.sync([], puzzle, false, true, true);
  expect(parked.parent?.visible).toBe(true);
  expect(station.near(pickupAt, 0.02)).toBeNull();
  expect(station.pick(origin, direction)).toBeNull();
  world.current = station.room;
  const pans = station.beam.children.filter((part) => part.name === 'AssayPan');
  expect(pans).toHaveLength(2);
  const dishes = pans.map((pan) => kitPart(pan, 'AssayPan_Visual'));
  const rack = kitPart(station.object, 'AssayCase_Visual');
  const weights = ['AssayWeightA', 'AssayWeightB', 'AssayWeightC'].map((n) =>
    kitPart(station.object, n),
  );
  const reference = kitPart(station.object, 'counterweight-reference');
  const downward = new THREE.Vector3(0, -1, 0);
  const bounds = (part: THREE.Object3D) => new THREE.Box3().setFromObject(part, true);
  const seated = (weight: THREE.Object3D, support: THREE.Object3D) => {
    const body = bounds(weight);
    const center = body.getCenter(new THREE.Vector3());
    for (const offset of [-0.018, 0, 0.018]) {
      const start = new THREE.Vector3(center.x + offset, body.min.y + 0.02, center.z);
      const surface = new THREE.Raycaster(start, downward).intersectObject(support)[0];
      expect(surface?.point.y).toBeCloseTo(body.min.y, 5);
    }
  };
  const checkPans = (parked: readonly number[]) => {
    station.object.updateWorldMatrix(true, true);
    for (const pan of pans) {
      const up = new THREE.Vector3(0, 1, 0).transformDirection(pan.matrixWorld);
      expect(up.y).toBeCloseTo(1, 6);
    }
    seated(reference, dishes[1]);
    for (const i of parked) {
      seated(weights[i], rack);
      const body = bounds(weights[i]);
      const dish = bounds(dishes[i === 0 ? 0 : 1]);
      const separation = i === 0 ? dish.min.x - body.max.x : body.min.x - dish.max.x;
      expect(separation).toBeGreaterThan(0.01);
    }
  };
  checkPans([0, 1, 2]);
  for (const [selected, parked] of [
    [[0, 1], [2]],
    [[1, 2], [0]],
    [puzzle.solution, [1]],
  ] as const) {
    station.sync([], puzzle, false, true, true);
    station.sync(selected, puzzle, false, false, true);
    for (let frame = 0; frame < 120; frame++) {
      station.update(1 / 60);
      checkPans(parked);
    }
    for (const id of selected) {
      const target = kitPart(station.object, `counterweight-${'abc'[id]}-target`);
      expect(target.parent?.parent).toBe(pans[0]);
      const body = bounds(weights[id]);
      expect(body.min.y).toBeCloseTo(bounds(dishes[0]).min.y, 1);
    }
    const load = selected.reduce<number>((sum, id) => sum + puzzle.weights[id], 0);
    expect(station.beam.rotation.z).toBeCloseTo((load - puzzle.target) * 0.072, 4);
    expect(station.hookReady).toBe(load === puzzle.target);
  }
  station.sync(puzzle.solution, puzzle, true, false, true);
  for (let frame = 0; frame < 100; frame++) station.update(1 / 60);
  checkPans([1]);
  for (const id of puzzle.solution) expect(weights[id].parent?.parent?.name).toBe('AssayHanger');
  station.dispose();
  world.dispose();
});
