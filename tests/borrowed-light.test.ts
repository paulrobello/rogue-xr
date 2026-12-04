// @vitest-environment node
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BORROWED_LIGHT_VERSION, FURNISHED_ROOMS_VERSION } from '../src/combat/encounter-choice.ts';
import { RunFlow } from '../src/flow/flow.ts';
import { activePuzzlePages } from '../src/flow/logbook-puzzles.ts';
import { validateSnapshot } from '../src/persist/saves.ts';
import {
  BORROWED_MIRRORS,
  BORROWED_RECEIVER,
  BORROWED_REFLECTOR,
  BORROWED_SCREEN,
  BORROWED_SKY,
  borrowedLightAligned,
  borrowedLightAlignmentTarget,
  borrowedLightGlyph,
  borrowedLightTarget,
  operateBorrowedLight,
  readBorrowedLight,
  traceBorrowedLight,
  traceBorrowedLightNormals,
} from '../src/rules/borrowed-light.ts';
import { BORROWED_LIGHT_LOGBOOK_CLUE } from '../src/rules/logbook.ts';
import { floorSeedFor } from '../src/rules/run.ts';
import type { BorrowedLightState } from '../src/rules/types.ts';
import { createWorkshop } from '../src/rules/workshop.ts';
import { BorrowedLight } from '../src/world/borrowed-light.ts';
import { playableFloorPlan } from '../src/world/floor-view.ts';
import { buildFloorWorld } from '../src/world/floor-world.ts';

const SEED = 'MAPTEST2';
const DETENTS = [0, 1, 2, 3] as const;
const fresh = () =>
  new RunFlow({
    workshop: createWorkshop(),
    starterDeck: ['strike'],
    rewardPool: ['defend', 'cog-toss', 'ratchet-flurry'],
  });
const planFor = (seed = SEED) =>
  playableFloorPlan(floorSeedFor(seed, 3), BORROWED_LIGHT_VERSION, 3);

describe('Borrowed Light', () => {
  it('has exactly one unobstructed route to the receiver in each seeded detent layout', () => {
    const barriers = new THREE.Box3(
      new THREE.Vector3(...BORROWED_SCREEN.min),
      new THREE.Vector3(...BORROWED_SCREEN.max),
    );
    const point = new THREE.Vector3();
    const found = new Set<string>();
    for (let i = 0; i < 48; i++) {
      const seed = `R3LAY${String(i).padStart(3, '0')}`;
      const target = borrowedLightTarget(seed);
      found.add(target.join(','));
      const start = readBorrowedLight({ seed });
      expect(start.open).toBe(false);
      expect(traceBorrowedLight(seed, start.detents).reachesReceiver).toBe(false);
      const lit = DETENTS.flatMap((a) =>
        DETENTS.flatMap((b) =>
          DETENTS.filter((c) => traceBorrowedLight(seed, [a, b, c]).reachesReceiver).map(
            (c) => [a, b, c] as const,
          ),
        ),
      );
      expect(lit).toEqual([target]);
      const { points } = traceBorrowedLight(seed, target);
      expect(points).toHaveLength(5);
      points.at(-1)?.forEach((value, axis) => {
        expect(value).toBeCloseTo(BORROWED_RECEIVER[axis]);
      });
      for (let p = 0; p < points.length - 1; p++) {
        const first = new THREE.Vector3(...points[p]);
        const direction = new THREE.Vector3(...points[p + 1]).sub(first);
        const max = direction.length();
        const hit = new THREE.Ray(first, direction.normalize()).intersectBox(barriers, point);
        expect(hit === null || hit.distanceTo(first) > max).toBe(true);
      }
    }
    expect(found.size).toBeGreaterThan(8);
    const first = new THREE.Vector3(...BORROWED_MIRRORS[0]);
    const receiver = new THREE.Vector3(...BORROWED_RECEIVER);
    expect(
      new THREE.Ray(first, receiver.clone().sub(first).normalize()).intersectBox(barriers, point),
    ).not.toBeNull();
  });

  it('restores an unfinished setting, releases once, and keeps the latch through resetting and Continue', () => {
    const layout = planFor().borrowedLight;
    if (!layout) throw Error('Missing Borrowed Light fixture');
    const flow = fresh();
    flow.newRun(SEED);
    expect(flow.operateBorrowedLight(0)).toBe('ignored');
    expect(flow.travelToFloor(2, 0)).toBe(true);
    expect(flow.travelToFloor(3, layout.opticsRoom)).toBe(true);
    expect(flow.copyBorrowedLightGlyph()).toBe(false);
    const partial = flow.operateBorrowedLight(1);
    expect(partial).toBe('adjusted');
    expect(flow.operateBorrowedLight('take-relay')).toBe('adjusted');
    expect(flow.operateBorrowedLight('install-relay')).toBe('ignored');
    const unfinished = validateSnapshot(flow.snapshot(12));
    const restored = fresh();
    expect(restored.continueRun(unfinished)).toBe(true);
    expect(restored.borrowedLight).toEqual(flow.borrowedLight);
    const opens: string[] = [];
    restored.onChange((event) => {
      if (event.type === 'borrowed-light') opens.push(event.result);
    });
    const target = borrowedLightTarget(SEED);
    expect(restored.operateBorrowedLight('install')).toBe('ignored');
    expect(restored.operateBorrowedLight('take-reflector')).toBe('adjusted');
    expect(restored.operateBorrowedLight('install')).toBe('adjusted');
    expect(restored.borrowedLight.reflector).toBe(true);
    expect(restored.borrowedLight.open).toBe(false);
    expect(restored.operateBorrowedLight('take-key')).toBe('adjusted');
    expect(restored.operateBorrowedLight('install-relay')).toBe('adjusted');
    const notch = borrowedLightAlignmentTarget(SEED);
    for (let steps = 0; steps < 4 && restored.borrowedLight.alignment !== notch; steps++)
      expect(restored.operateBorrowedLight('align')).toBe('adjusted');
    expect(restored.operateBorrowedLight('install')).toBe('ignored');
    for (const axis of [0, 1, 2] as const) {
      const turns = (target[axis] - restored.borrowedLight.detents[axis] + 4) % 4;
      for (let steps = 0; steps < turns; steps++) restored.operateBorrowedLight(axis);
    }
    const glyph = borrowedLightGlyph(SEED);
    const trace = glyph.slice(1).flatMap((end, index) =>
      Array.from({ length: 8 }, (_, step) => ({
        x: THREE.MathUtils.lerp(glyph[index].x, end.x, step / 8) * 0.52,
        y: THREE.MathUtils.lerp(glyph[index].y, end.y, step / 8) * 0.52,
      })),
    );
    expect(restored.borrowedLight.open).toBe(false);
    expect(opens.filter((event) => event === 'revealed')).toHaveLength(1);
    expect(restored.submitBorrowedLightTrace([])).toBe('wrong');
    expect(restored.copyBorrowedLightGlyph()).toBe(true);
    expect(restored.copyBorrowedLightGlyph()).toBe(true);
    expect(
      restored.logbookEntries.filter(({ id }) => id === BORROWED_LIGHT_LOGBOOK_CLUE),
    ).toHaveLength(1);
    expect(activePuzzlePages(restored)).toContainEqual(
      expect.objectContaining({ glyphPoints: glyph }),
    );
    const copied = fresh();
    expect(copied.continueRun(validateSnapshot(restored.snapshot(20)))).toBe(true);
    expect(copied.logbookEntries).toEqual(restored.logbookEntries);
    expect(copied.borrowedLight.open).toBe(false);
    expect(restored.submitBorrowedLightTrace(trace)).toBe('opened');
    expect(restored.submitBorrowedLightTrace(trace)).toBe('ignored');
    expect(restored.borrowedLight).toEqual({
      detents: target,
      reflectorFound: true,
      reflector: true,
      relayFound: true,
      keyFound: true,
      relayInstalled: true,
      alignment: notch,
      open: true,
    });
    expect(restored.operateBorrowedLight('reset')).toBe('ignored');
    expect(opens.filter((event) => event === 'opened')).toHaveLength(1);
    expect(restored.travelToFloor(2, 1)).toBe(true);
    const cleared = validateSnapshot(restored.snapshot(30));
    const continued = fresh();
    expect(continued.continueRun(cleared)).toBe(true);
    expect(continued.travelToFloor(3, layout.recessRoom)).toBe(true);
    expect(continued.borrowedLight).toEqual(restored.borrowedLight);
  });

  it('restores a released legacy two-mirror save with the new beam path intact', () => {
    const layout = planFor().borrowedLight;
    if (!layout) throw Error('Missing Borrowed Light fixture');
    const flow = fresh();
    flow.newRun(SEED);
    flow.travelToFloor(2, 0);
    flow.travelToFloor(3, layout.opticsRoom);
    const snapshot = flow.snapshot(30);
    if (!snapshot) throw Error('Missing run snapshot');
    const legacy = {
      ...snapshot,
      contentVersion: FURNISHED_ROOMS_VERSION - 1,
      run: { ...snapshot.run, borrowedLight: { detents: [0, 1], open: true } },
    };
    const restored = fresh();
    expect(restored.continueRun(validateSnapshot(legacy))).toBe(true);
    expect(restored.borrowedLight).toEqual({
      detents: borrowedLightTarget(SEED),
      reflectorFound: true,
      reflector: true,
      open: true,
    });
  });

  it('requires the separated relay stage and seeded alignment to reveal the glyph', () => {
    const seed = 'STAGED-BORROWED-LIGHT';
    let state: BorrowedLightState = {
      ...readBorrowedLight({ seed }),
      relayFound: false,
      keyFound: false,
      relayInstalled: false,
      alignment: 0 as const,
    };
    state = operateBorrowedLight(seed, state, 'take-reflector');
    state = operateBorrowedLight(seed, { ...state, detents: borrowedLightTarget(seed) }, 'install');
    expect(state.reflector).toBe(true);
    expect(state.open).toBe(false);
    state = operateBorrowedLight(seed, state, 'take-relay');
    state = operateBorrowedLight(seed, state, 'take-key');
    state = operateBorrowedLight(seed, state, 'install-relay');
    const target = borrowedLightAlignmentTarget(seed);
    for (let i = 0; i < target; i++) state = operateBorrowedLight(seed, state, 'align');
    expect(borrowedLightAligned(seed, state)).toBe(true);
    expect(state.open).toBe(false);
    expect(state.relayInstalled).toBe(true);
  });

  it('mounts and retires the three remote controls in their own rooms', () => {
    const plan = playableFloorPlan(floorSeedFor(SEED, 3), FURNISHED_ROOMS_VERSION, 3);
    const layout = plan.borrowedLight;
    if (
      layout?.relayRoom === undefined ||
      layout.keyRoom === undefined ||
      layout.reflectorRoom === undefined
    )
      throw Error('Missing Borrowed Light fixture rooms');
    const world = buildFloorWorld(plan);
    const station = new BorrowedLight(world, layout, SEED, true);
    let state = readBorrowedLight({ seed: SEED }, true);
    for (const [name, room, action] of [
      ['relay', layout.relayRoom, 'take-relay'],
      ['key', layout.keyRoom, 'take-key'],
      ['reflector', layout.reflectorRoom, 'take-reflector'],
    ] as const) {
      const shelf = world.roomGroups[room].getObjectByName(`borrowed-light-${name}-cache`);
      const part = shelf?.getObjectByName(
        name === 'reflector' ? 'borrowed-light-loose-disk' : `borrowed-light-${name}`,
      );
      if (!shelf || !part) throw Error('Missing physical pickup');
      const partPoint = part.getWorldPosition(new THREE.Vector3());
      const eye = shelf.localToWorld(new THREE.Vector3(0, 0.12, 0.78));
      const direction = partPoint.clone().sub(eye).normalize();
      world.current = layout.opticsRoom;
      expect(station.pick(eye, direction)).toBeNull();
      world.current = room;
      expect(station.pick(eye, direction)?.action).toBe(action);
      expect(station.near(partPoint, 0.03)?.action).toBe(action);
      state = operateBorrowedLight(SEED, state, action);
      station.sync(state);
      expect(part.visible).toBe(false);
      expect(station.pick(eye, direction)).toBeNull();
    }
    station.dispose();
    world.dispose();
  });

  it('reflects from the mounted skylight before the relay is aligned', () => {
    const target = traceBorrowedLight(SEED, borrowedLightTarget(SEED));
    const uncalibrated = traceBorrowedLightNormals(target.normals, true, false);
    expect(uncalibrated.points).toHaveLength(4);
    expect(uncalibrated.points[0]).toEqual(BORROWED_SKY);
    expect(uncalibrated.points[1]).toEqual(BORROWED_MIRRORS[0]);
    for (const [index, coord] of uncalibrated.points[2].entries())
      expect(coord).toBeCloseTo(BORROWED_MIRRORS[1][index]);
    for (const [index, coord] of uncalibrated.points[3].entries())
      expect(coord).toBeCloseTo(BORROWED_REFLECTOR[index]);
    expect(uncalibrated.lastMirror).toBe(2);
    expect(uncalibrated.reachesReceiver).toBe(false);

    const plan = playableFloorPlan(floorSeedFor(SEED, 3), FURNISHED_ROOMS_VERSION, 3);
    const layout = plan.borrowedLight;
    if (!layout) throw Error('Missing Borrowed Light fixture');
    const world = buildFloorWorld(plan);
    world.current = layout.opticsRoom;
    const stage = new BorrowedLight(world, layout, SEED, true);
    const beam = stage.object.getObjectByName('borrowed-light-beam-1');
    const skylight = stage.object.getObjectByName('borrowed-light-skylight-glass');
    expect(skylight?.position.toArray()).toEqual(BORROWED_SKY);
    const stored = {
      ...readBorrowedLight({ seed: SEED }, true),
      detents: borrowedLightTarget(SEED),
      reflectorFound: true,
    };
    stage.sync(stored, true);
    expect(beam?.visible).toBe(true);
    const socket = stage.object.getObjectByName('borrowed-light-reflector-socket');
    const hit = socket?.getObjectByName('borrowed-light-install');
    if (!socket || !hit) throw Error('Missing reflector socket');
    const targetPoint = hit.getWorldPosition(new THREE.Vector3());
    const eye = socket.localToWorld(new THREE.Vector3(0.55, 0.6, 1.1));
    expect(stage.pick(eye, targetPoint.clone().sub(eye).normalize())?.action).toBe('install');
    expect(stage.near(targetPoint, 0.03)?.action).toBe('install');
    stage.sync(operateBorrowedLight(SEED, stored, 'install'));
    expect(socket.visible).toBe(false);
    expect(stage.object.getObjectByName('borrowed-light-floor-glyph')?.visible).toBe(false);
    stage.dispose();
    world.dispose();
  });

  it('leaves space between the optical relay and the stone divider', () => {
    const seed = 'SP1RE010';
    const plan = playableFloorPlan(floorSeedFor(seed, 3), FURNISHED_ROOMS_VERSION, 3);
    const layout = plan.borrowedLight;
    if (!layout) throw Error('Missing Borrowed Light fixture');
    const world = buildFloorWorld(plan);
    world.current = layout.opticsRoom;
    const stage = new BorrowedLight(world, layout, seed, true);
    try {
      const divider = stage.object.getObjectByName('borrowed-light-stone-screen');
      if (!divider) throw Error('Missing stone divider');
      stage.object.updateWorldMatrix(true, true);
      const dividerBounds = new THREE.Box3().setFromObject(divider);
      const relay = stage.object.getObjectByName('borrowed-light-optical-relay');
      if (!relay) throw Error('Missing centered relay');
      expect(relay.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(
        dividerBounds.getCenter(new THREE.Vector3()).x,
      );
      const dividerFront = dividerBounds.max.z;
      for (const suffix of ['base', 'post', 'panel', 'install', 'align']) {
        const part = stage.object.getObjectByName(`borrowed-light-relay-${suffix}`);
        if (!part) throw Error(`Missing relay ${suffix}`);
        expect(new THREE.Box3().setFromObject(part).min.z - dividerFront).toBeGreaterThan(0.15);
      }

      let state: BorrowedLightState = {
        ...readBorrowedLight({ seed }, true),
        relayFound: true,
        keyFound: true,
      };
      for (const [id, action] of [
        ['install', 'install-relay'],
        ['align', 'align'],
      ] as const) {
        stage.sync(state, true);
        const control = stage.object.getObjectByName(`borrowed-light-relay-${id}`);
        if (!control) throw Error(`Missing relay control ${id}`);
        const target = control.getWorldPosition(new THREE.Vector3());
        const eye = target.clone().add(new THREE.Vector3(0, 0.57, 0.76));
        expect(stage.pick(eye, target.clone().sub(eye).normalize())?.action).toBe(action);
        expect(stage.near(target, 0.25)?.action).toBe(action);
        state = operateBorrowedLight(seed, state, action);
      }
    } finally {
      stage.dispose();
      world.dispose();
    }
  });

  it('seats and turns the collected key before enabling the marked relay dial', () => {
    const seed = 'SP1RE010';
    const plan = playableFloorPlan(floorSeedFor(seed, 3), FURNISHED_ROOMS_VERSION, 3);
    const layout = plan.borrowedLight;
    if (!layout) throw Error('Missing Borrowed Light fixture');
    const world = buildFloorWorld(plan);
    world.current = layout.opticsRoom;
    const stage = new BorrowedLight(world, layout, seed, false);
    try {
      const key = stage.object.getObjectByName('borrowed-light-relay-seated-key');
      const knob = stage.object.getObjectByName('relay-dial-knob');
      const dial = stage.object.getObjectByName('borrowed-light-relay-align');
      const lens = stage.object.getObjectByName('relay-fitted-lens');
      if (!key || !knob || !dial || !lens) throw Error('Missing relay mechanism');
      const dialPoint = dial.getWorldPosition(new THREE.Vector3());
      const source = dialPoint.clone().add(new THREE.Vector3(0, 0.5, 1));
      let state = readBorrowedLight({ seed }, true);
      const arrive = () => {
        state = operateBorrowedLight(seed, state, 'install-relay');
        stage.sync(state);
      };

      expect(stage.insertRelayKey(source, arrive)).toBe(false);
      state = operateBorrowedLight(seed, state, 'take-relay');
      state = operateBorrowedLight(seed, state, 'take-key');
      stage.sync(state);
      expect(stage.near(dialPoint, 0.03)).toBeNull();
      expect(stage.insertRelayKey(source, arrive)).toBe(true);
      expect(stage.insertRelayKey(source, arrive)).toBe(false);
      expect(key.visible).toBe(true);
      expect(key.getWorldPosition(new THREE.Vector3()).distanceTo(source)).toBeCloseTo(0);
      stage.update(0.56);
      expect(key.rotation.z).toBeLessThan(0);
      expect(state.relayInstalled).toBe(false);
      expect(lens.visible).toBe(false);
      stage.update(0.2);
      expect(state.relayInstalled).toBe(true);
      expect(lens.visible).toBe(true);
      expect(key.rotation.z).toBeCloseTo(-Math.PI / 2);
      const seated = key.position.clone();

      const originalAngle = knob.rotation.z;
      stage.sync(operateBorrowedLight(seed, state, 'align'));
      stage.update(0.09);
      expect(knob.rotation.z).toBeLessThan(originalAngle);
      expect(knob.rotation.z).toBeGreaterThan(originalAngle - Math.PI / 2);
      stage.update(0.12);
      expect(knob.rotation.z).toBeCloseTo(originalAngle - Math.PI / 2);
      stage.sync(state, true);
      expect(key.visible).toBe(true);
      expect(key.position.toArray()).toEqual(seated.toArray());
      expect(key.rotation.z).toBeCloseTo(-Math.PI / 2);
      expect(knob.rotation.z).toBeCloseTo(originalAngle);
    } finally {
      stage.dispose();
      world.dispose();
    }
  });

  it('fits and turns the refractor by trigger or grip at a plate clear of Mirror II', () => {
    const plan = playableFloorPlan(floorSeedFor(SEED, 3), FURNISHED_ROOMS_VERSION, 3);
    const layout = plan.borrowedLight;
    if (!layout) throw Error('Missing Borrowed Light fixture');
    const world = buildFloorWorld(plan);
    const stage = new BorrowedLight(world, layout, SEED, true);
    world.current = layout.opticsRoom;
    const button = stage.object.getObjectByName('borrowed-light-fit-refractor');
    const socket = stage.object.getObjectByName('borrowed-light-reflector-socket');
    const post = stage.object.getObjectByName('borrowed-light-mirror-stand-2');
    if (!button || !socket || !post) throw Error('Missing refractor controls');
    expect(button.position.x).toBeCloseTo(post.position.x);
    expect(
      new THREE.Box3().setFromObject(button).intersectsBox(new THREE.Box3().setFromObject(post)),
    ).toBe(true);
    expect(stage.object.getObjectByName('borrowed-light-fit-arm')).toBeUndefined();

    const seatedRight = stage.object.localToWorld(new THREE.Vector3(3.05, 1.29, 1.52));
    const buttonPoint = button.localToWorld(new THREE.Vector3(0, 0, 0.045));
    const direction = buttonPoint.clone().sub(seatedRight).normalize();
    const handAtPlateEdge = button.localToWorld(new THREE.Vector3(0.303, 0, 0.046));
    expect(
      handAtPlateEdge.distanceTo(button.getWorldPosition(new THREE.Vector3())),
    ).toBeGreaterThan(0.25);
    expect(stage.pick(seatedRight, direction)?.action).not.toBe('install');
    expect(stage.near(handAtPlateEdge, 0.25)?.action).not.toBe('install');

    const held = operateBorrowedLight(
      SEED,
      readBorrowedLight({ seed: SEED }, true),
      'take-reflector',
    );
    stage.sync(held, true);
    expect(stage.pick(seatedRight, direction)?.action).toBe('install');
    expect(stage.near(handAtPlateEdge, 0.25)?.action).toBe('install');

    const handAtRim = socket.localToWorld(new THREE.Vector3(-0.26, 0, 0.055));
    expect(stage.near(handAtRim, 0.25)?.action).toBe('install');
    world.current = layout.reflectorRoom ?? 0;
    expect(stage.near(handAtPlateEdge, 0.25)?.action).not.toBe('install');
    world.current = layout.opticsRoom;
    const fitted = operateBorrowedLight(SEED, held, 'install');
    stage.sync(fitted, true);
    expect(fitted.reflector).toBe(true);
    expect(fitted.relayInstalled).toBe(false);
    expect(socket.visible).toBe(false);
    expect(stage.pick(seatedRight, direction)?.action).toBe(2);
    expect(stage.near(handAtPlateEdge, 0.25)?.action).toBe(2);
    const turned = operateBorrowedLight(SEED, fitted, 2);
    expect(turned.detents[2]).toBe((fitted.detents[2] + 1) % 4);
    expect(turned.open).toBe(false);
    stage.dispose();
    world.dispose();
  });

  it('reveals a circular selectable glyph before opening the traced door', () => {
    const plan = planFor();
    const layout = plan.borrowedLight;
    if (!layout) throw Error('Missing Borrowed Light fixture');
    const world = buildFloorWorld(plan);
    world.current = layout.opticsRoom;
    const stage = new BorrowedLight(world, layout, SEED, false);
    try {
      const leaf = stage.gate.getObjectByName('borrowed-light-stone-leaf');
      const clue = stage.object.getObjectByName('borrowed-light-floor-glyph');
      const mirror = stage.object.getObjectByName('borrowed-light-turn-0');
      expect(mirror).toBeDefined();
      if (!leaf || !clue || !mirror) throw Error('Missing stage geometry');
      const start = readBorrowedLight({ seed: SEED });
      const position = mirror.getWorldPosition(new THREE.Vector3());
      const eye = stage.object.localToWorld(new THREE.Vector3(-1, 1.25, 2.8));
      expect(stage.pick(eye, position.sub(eye).normalize())?.action).toBe(0);
      const glass = stage.object.getObjectByName('borrowed-light-mirror-face-0');
      if (!glass) throw Error('Missing mirror face target');
      for (const x of [-0.1, 0.1]) {
        const point = glass.localToWorld(new THREE.Vector3(x, 0.055, 0));
        const frontOfGlass = glass.localToWorld(new THREE.Vector3(x, 0.055, 0.75));
        expect(stage.pick(frontOfGlass, point.sub(frontOfGlass).normalize())?.action).toBe(0);
      }
      const front = world.colliders[layout.opticsRoom].length;
      const back = world.colliders[layout.recessRoom].length;
      expect(clue.visible).toBe(false);
      const aligned = { detents: borrowedLightTarget(SEED), reflector: true, open: false };
      stage.sync(aligned);
      stage.update(0.45);
      expect(clue.visible).toBe(true);
      expect(leaf.visible).toBe(true);
      const glyphSize = new THREE.Box3().setFromObject(clue).getSize(new THREE.Vector3());
      expect(glyphSize.x).toBeCloseTo(glyphSize.z);
      const glyphCenter = clue.getWorldPosition(new THREE.Vector3());
      const viewer = stage.object.localToWorld(new THREE.Vector3(3.22, 1.5, -1.34));
      expect(stage.pick(viewer, glyphCenter.sub(viewer).normalize())?.action).toBe('glyph');
      const plate = stage.gate.getObjectByName('borrowed-light-trace-face');
      if (!plate) throw Error('Missing tracing surface');
      const traceEye = plate.localToWorld(new THREE.Vector3(0, 0.16, 0.8));
      const traceRay = (x: number, y: number) =>
        plate
          .localToWorld(new THREE.Vector3(x, y, 0))
          .sub(traceEye)
          .normalize();
      expect(stage.begin(traceEye, traceRay(-0.1, 0))).toBe(true);
      stage.sample(traceEye, traceRay(0.1, 0));
      expect(stage.finish()).toHaveLength(2);
      stage.update(1.1);
      expect(leaf.visible).toBe(true);
      expect(world.colliders[layout.opticsRoom]).toHaveLength(front);
      stage.sync({ ...aligned, open: true });
      stage.update(1.1);
      expect(leaf.visible).toBe(false);
      expect(world.colliders[layout.opticsRoom]).toHaveLength(front - 1);
      expect(world.colliders[layout.recessRoom]).toHaveLength(back - 1);
      stage.sync(
        operateBorrowedLight(
          SEED,
          { detents: borrowedLightTarget(SEED), reflector: true, open: true },
          'reset',
        ),
      );
      stage.update(0.4);
      expect(clue.visible).toBe(true);
      expect(leaf.visible).toBe(false);
      expect(world.colliders[layout.opticsRoom]).toHaveLength(front - 1);
      expect(readBorrowedLight({ seed: SEED })).toEqual(start);
    } finally {
      stage.dispose();
      world.dispose();
    }
  });
});
