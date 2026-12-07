// @vitest-environment node
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHADOW_STENCIL_VERSION } from '../src/combat/encounter-choice.ts';
import { rectsOverlap, worldRooms } from '../src/floor/generate.ts';
import { placeStairEntry } from '../src/floor/stairs.ts';
import { RunFlow } from '../src/flow/flow.ts';
import { validateSnapshot } from '../src/persist/saves.ts';
import {
  operateShadowStencil,
  readShadowStencil,
  shadowStencilTarget,
} from '../src/rules/shadow-stencil.ts';
import { createWorkshop } from '../src/rules/workshop.ts';
import { mountFloorView, playableFloorPlan } from '../src/world/floor-view.ts';
import { STENCIL_RELEASE_SECONDS, STENCIL_SLIDE_SECONDS } from '../src/world/shadow-stencil.ts';
import { exposedWindowBays } from '../src/world/window-bays.ts';

const SEED = 'MAPTEST2';
const fresh = () =>
  new RunFlow({ workshop: createWorkshop(), starterDeck: ['strike'], rewardPool: ['cog-toss'] });

describe('shadow stencil', () => {
  it('starts closed and derives a stable target', () => {
    expect(readShadowStencil({})).toEqual({
      detent: 0,
      pitch: 0,
      opened: false,
      plate: 'missing',
      entry: [],
    });
    expect(shadowStencilTarget('ALPHA')).toEqual(shadowStencilTarget('ALPHA'));
  });

  it('requires a fitted plate, aligned projector and the full sequence', () => {
    const seed = 'ALPHA';
    const target = shadowStencilTarget(seed);
    const start = readShadowStencil({});
    expect(operateShadowStencil(seed, start, { kind: 'slide', detent: target.detent })).toBe(start);
    expect(operateShadowStencil(seed, start, { kind: 'insert-plate' })).toBe(start);
    const held = operateShadowStencil(seed, start, { kind: 'take-plate' });
    const installed = operateShadowStencil(seed, held, { kind: 'insert-plate' });
    expect(installed.plate).toBe('installed');
    const moved = operateShadowStencil(seed, installed, { kind: 'slide', detent: target.detent });
    const aligned = operateShadowStencil(seed, moved, { kind: 'pitch', pitch: target.pitch });
    const first = operateShadowStencil(seed, aligned, { kind: 'tile', tile: target.code[0] });
    expect(first).toMatchObject({ entry: target.code.slice(0, 1), opened: false });
    expect(operateShadowStencil(seed, first, { kind: 'tile', tile: target.code[0] })).toMatchObject(
      {
        entry: [],
        opened: false,
      },
    );
    const opened = target.code.reduce(
      (state, tile) => operateShadowStencil(seed, state, { kind: 'tile', tile }),
      aligned,
    );
    expect(opened).toMatchObject({ entry: target.code, opened: true });
    expect(operateShadowStencil(seed, opened, { kind: 'slide', detent: 0 })).toBe(opened);
  });

  it('adds the hall without changing rooms, stairs, exposed windows, or puzzle-gated routes', () => {
    let placed = 0;
    for (const seed of [
      SEED,
      ...Array.from({ length: 48 }, (_, i) => `STENC${String(i).padStart(3, '0')}`),
    ]) {
      const earlier = playableFloorPlan(seed, SHADOW_STENCIL_VERSION - 1, 1);
      const latest = playableFloorPlan(seed, SHADOW_STENCIL_VERSION, 1);
      expect(placeStairEntry(latest)).toEqual(placeStairEntry(earlier));
      expect(exposedWindowBays(latest, 1)).toEqual(exposedWindowBays(earlier, 1));
      if (!latest.shadowStencil) {
        expect(latest).toEqual(earlier);
        continue;
      }
      placed++;
      const { room } = latest.shadowStencil;
      expect(room).toBe(earlier.rooms.length);
      expect(latest.rooms.slice(0, room)).toEqual(earlier.rooms);
      expect(latest.rooms[room].loot).toEqual([{ socketId: 'chest', kind: 'card' }]);
      expect(latest.connections.slice(0, -1)).toEqual(earlier.connections);
      const entry = latest.connections.at(-1);
      expect(entry?.[1].room).toBe(room);
      expect(entry?.puzzleGate).toBeUndefined();
      const reachable = new Set([0]);
      for (const visited of reachable) {
        for (const edge of latest.connections) {
          if (edge.puzzleGate) continue;
          if (edge[0].room === visited) reachable.add(edge[1].room);
          if (edge[1].room === visited) reachable.add(edge[0].room);
        }
      }
      expect(reachable.has(room)).toBe(true);
      const footprints = worldRooms(latest).map((entry) => entry.footprint);
      expect(footprints.slice(0, room).some((area) => rectsOverlap(area, footprints[room]))).toBe(
        false,
      );
    }
    expect(placed).toBeGreaterThan(35);
  });

  it('preserves the plate, tuning, sequence progress and release through Continue', () => {
    const flow = fresh();
    flow.newRun(SEED);
    const target = shadowStencilTarget(SEED);
    expect(flow.operateShadowStencil({ kind: 'insert-plate' })).toBe('ignored');
    expect(flow.operateShadowStencil({ kind: 'take-plate' })).toBe('moved');
    const continued = fresh();
    expect(continued.continueRun(validateSnapshot(flow.snapshot(10)))).toBe(true);
    expect(continued.shadowStencil.plate).toBe('held');
    expect(continued.operateShadowStencil({ kind: 'insert-plate' })).toBe('moved');
    expect(continued.operateShadowStencil({ kind: 'slide', detent: target.detent })).toBe('moved');
    continued.operateShadowStencil({ kind: 'pitch', pitch: target.pitch });
    expect(continued.operateShadowStencil({ kind: 'tile', tile: target.code[0] })).toBe('moved');
    expect(continued.travelToFloor(2, 0)).toBe(true);
    const restored = fresh();
    expect(restored.continueRun(validateSnapshot(continued.snapshot(20)))).toBe(true);
    expect(restored.travelToFloor(1, 0)).toBe(true);
    expect(restored.shadowStencil).toMatchObject({
      detent: target.detent,
      pitch: target.pitch,
      plate: 'installed',
      entry: [target.code[0]],
      opened: false,
    });
    expect(restored.operateShadowStencil({ kind: 'tile', tile: target.code[1] })).toBe('moved');
    expect(restored.operateShadowStencil({ kind: 'tile', tile: target.code[2] })).toBe('released');
    expect(restored.shadowStencil.opened).toBe(true);
  });

  it('shows the one plate cutting all three code symbols, left to right, once fitted', () => {
    const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), SEED);
    try {
      floor.dressShadowStencil(undefined, SEED, false, null);
      const station = floor.shadowStencil;
      if (!station) throw Error('Missing the showcase station');
      const sides = [3, 4, 28];
      const openings = (name: string, root: THREE.Object3D) => {
        const mesh = root.getObjectByName(name) as THREE.Mesh<THREE.ExtrudeGeometry> | undefined;
        if (!mesh) throw Error(`Missing ${name}`);
        const shape = [mesh.geometry.parameters.shapes].flat()[0] as THREE.Shape;
        const meanX = (points: THREE.Vector2[]) =>
          points.reduce((sum, { x }) => sum + x, 0) / points.length;
        return shape.holes
          .map((hole) => hole.getPoints())
          .sort((a, b) => meanX(a) - meanX(b))
          .map((points) => points.length);
      };
      const code = station.target.code.map((tile) => sides[tile]);
      expect(openings('stencil-loose-plate', floor.world.group)).toEqual(code);
      expect(openings('stencil-fitted-plate', station.object)).toEqual(code);
      const fitted = station.object.getObjectByName('stencil-fitted-plate');
      expect(fitted?.visible).toBe(false);
      station.sync({ detent: 0, plate: 'installed', opened: false });
      expect(fitted?.visible).toBe(true);
    } finally {
      floor.dispose();
    }
  });

  it('slides the projection, then releases the coffer padlock before allowing loot', () => {
    const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), SEED);
    try {
      floor.dressShadowStencil(undefined, SEED, false, null);
      const station = floor.shadowStencil;
      if (!station) throw Error('Missing the showcase station');
      expect(station.plateRoom).not.toBe(station.room);
      const holder = floor.world.group.getObjectByName('stencil-plate-rack');
      const pickup = holder?.getObjectByName('stencil-loose-plate-target');
      if (!holder || !pickup) throw Error('Missing remote stencil plate');
      floor.world.current = station.plateRoom;
      const at = pickup.getWorldPosition(new THREE.Vector3());
      const fromRack = holder.localToWorld(new THREE.Vector3(0, 0, 1.1));
      expect(station.pick(fromRack, at.clone().sub(fromRack).normalize())?.action.kind).toBe(
        'take-plate',
      );
      expect(station.near(at, 0.08)?.action.kind).toBe('take-plate');
      station.sync({ detent: 0, plate: 'held', opened: false });
      expect(station.pick(fromRack, at.clone().sub(fromRack).normalize())).toBeNull();
      floor.world.current = station.room;
      const slider = station.object.getObjectByName('shadow-stencil-slider');
      const cast = station.object.getObjectByName('stencil-floor-projection');
      const crest = station.object.getObjectByName('stencil-crest-shadow');
      const detent = station.object.getObjectByName(`stencil-detent-${station.target.detent}`);
      const tile = station.object.getObjectByName(`stencil-tile-${station.target.tile}`);
      if (!slider || !cast || !crest || !detent || !tile) throw Error('Missing mounted targets');
      const eye = station.object.localToWorld(new THREE.Vector3(0, 1.54, 1.86));
      const aimAt = (target: THREE.Object3D) =>
        target.getWorldPosition(new THREE.Vector3()).sub(eye).normalize();
      expect(station.pick(eye, aimAt(detent))?.action).toEqual({
        kind: 'slide',
        detent: station.target.detent,
      });
      expect(station.near(detent.getWorldPosition(new THREE.Vector3()), 0.24)?.action.kind).toBe(
        'slide',
      );
      expect(crest.visible).toBe(false);
      expect(station.aligned).toBe(false);
      const from = slider.position.x;
      const magnification = cast.position.x / from;
      expect(cast.visible).toBe(false);
      station.sync({
        detent: station.target.detent,
        pitch: station.target.pitch,
        plate: 'installed',
        opened: false,
      });
      station.update(STENCIL_SLIDE_SECONDS / 2);
      expect(slider.position.x).toBeGreaterThan(from);
      expect(cast.position.x).toBeCloseTo(slider.position.x * magnification);
      expect(crest.visible).toBe(false);
      station.update(STENCIL_SLIDE_SECONDS / 2);
      expect(cast.position.x).toBeCloseTo(0);
      expect(crest.visible).toBe(true);
      expect(station.pick(eye, aimAt(tile))?.action).toEqual({
        kind: 'tile',
        tile: station.target.tile,
      });
      const reward = { kind: 'card', card: 'cog-toss' } as const;
      const coffer = floor.loot.coffers.find((entry) => entry.room === station.room);
      const lock = coffer?.object.getObjectByName('coffer-padlock');
      expect(lock?.visible).toBe(true);
      expect(
        floor.world.roomGroups[station.room].getObjectByName('stencil-lock-crossbar'),
      ).toBeUndefined();
      expect(floor.loot.open(station.room, 'chest', reward)).toBe(false);
      station.sync({ detent: station.target.detent, plate: 'installed', opened: true });
      station.update(STENCIL_RELEASE_SECONDS / 2);
      expect(floor.loot.open(station.room, 'chest', reward)).toBe(false);
      station.update(STENCIL_RELEASE_SECONDS / 2);
      expect(station.released).toBe(true);
      coffer?.update(STENCIL_RELEASE_SECONDS);
      expect(lock?.visible).toBe(false);
      coffer?.open(false);
      expect(coffer?.opened).toBe(true);
      expect(station.pick(eye, aimAt(tile))).toBeNull();
    } finally {
      floor.dispose();
    }
  });
});
