// @vitest-environment node
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DARK_CIRCUIT_VERSION } from '../src/combat/encounter-choice.ts';
import { rectsOverlap, worldRooms } from '../src/floor/generate.ts';
import { placeStairEntry } from '../src/floor/stairs.ts';
import { stoneRoomsFor } from '../src/floor/stone-rooms.ts';
import { RunFlow } from '../src/flow/flow.ts';
import { validateSnapshot } from '../src/persist/saves.ts';
import {
  CIRCUIT_RECEIVERS,
  CIRCUIT_SIZE,
  CIRCUIT_SOURCE,
  type CircuitTile,
  circuitLayout,
  circuitPower,
  readDarkCircuit,
  turnCircuitTile,
} from '../src/rules/dark-circuit.ts';
import { floorSeedFor } from '../src/rules/run.ts';
import { createWorkshop } from '../src/rules/workshop.ts';
import { DARK_CIRCUIT_GATE_SECONDS } from '../src/world/dark-circuit.ts';
import { mountFloorView, playableFloorPlan } from '../src/world/floor-view.ts';
import { exposedWindowBays } from '../src/world/window-bays.ts';

const SEED = 'C1RC0000';
const UPPER = floorSeedFor(SEED, 2);
const SEEDS = Array.from({ length: 40 }, (_, i) => `C1RC${String(i).padStart(4, '0')}`);
const SOLUTION = [0, 2, 7, 8, 8, 10, 11] as const;
const aligned = () => Array<number>(CIRCUIT_SIZE).fill(0);
const fresh = () =>
  new RunFlow({ workshop: createWorkshop(), starterDeck: ['strike'], rewardPool: ['cog-toss'] });

describe('Dark Circuit', () => {
  it('adds a reachable stone switchboard and one gated coffer without displacing older rooms', () => {
    let appended = 0;
    for (const seed of SEEDS) {
      const upper = floorSeedFor(seed, 2);
      const before = playableFloorPlan(upper, DARK_CIRCUIT_VERSION - 1, 2);
      const after = playableFloorPlan(upper, DARK_CIRCUIT_VERSION, 2);
      expect(before.darkCircuit).toBeUndefined();
      expect(placeStairEntry(after)).toEqual(placeStairEntry(before));
      expect(exposedWindowBays(after, 2)).toEqual(exposedWindowBays(before, 2));
      if (!after.darkCircuit) {
        expect(after).toEqual(before);
        continue;
      }
      appended++;
      const { switchboard, recess, gate } = after.darkCircuit;
      expect(after.rooms.slice(0, switchboard)).toEqual(before.rooms);
      expect(after.connections.slice(0, -2)).toEqual(before.connections);
      expect(after.connections.at(-2)).toMatchObject({ 1: { room: switchboard } });
      expect(after.connections.at(-2)?.puzzleGate).toBeUndefined();
      expect(after.connections.at(-1)).toMatchObject({
        0: gate,
        1: { room: recess },
        puzzleGate: 'dark-circuit',
      });
      expect(after.rooms[recess].loot).toHaveLength(1);
      const style = stoneRoomsFor(after, 2);
      expect(style.get(switchboard)).toBe('circuit');
      expect(style.get(recess)).toBe('dungeon');
      const rooms = worldRooms(after);
      for (const index of [switchboard, recess])
        expect(
          rooms.slice(0, index).some((r) => rectsOverlap(r.footprint, rooms[index].footprint)),
        ).toBe(false);
    }
    expect(appended).toBeGreaterThan(0);
    expect(playableFloorPlan(UPPER, DARK_CIRCUIT_VERSION, 2).darkCircuit).toBeDefined();
  });

  it('scrambles seeded networks reproducibly and solves each through clockwise turns', () => {
    const layouts = new Set<string>();
    for (const seed of SEEDS) {
      const layout = circuitLayout(seed);
      layouts.add(layout.join());
      let state = readDarkCircuit({ seed });
      expect(state).toEqual(readDarkCircuit({ seed }));
      expect(circuitPower(layout, state.turns).open).toBe(false);
      expect(circuitPower(layout, aligned()).live.size).toBe(CIRCUIT_SIZE);
      for (const [i, turn] of state.turns.entries()) {
        for (let n = turn; n > 0 && n < 4 && !state.open; n++) {
          const { state: next, outcome } = turnCircuitTile(seed, state, i as CircuitTile);
          expect(next.turns[i]).toBe((state.turns[i] + 1) % 4);
          expect(outcome).toBe(next.open ? 'opened' : 'turned');
          state = next;
        }
      }
      expect(state.open).toBe(true);
      expect(turnCircuitTile(seed, state, 0)).toEqual({ state, outcome: 'ignored' });
    }
    expect(layouts.size).toBeGreaterThan(1);
  });

  it('conducts only through matching contacts and drops downstream loads when a link breaks', () => {
    const layout = circuitLayout(SEED);
    const turns = aligned();
    for (const [row, tile] of CIRCUIT_RECEIVERS.entries()) {
      turns[tile] = 1;
      const power = circuitPower(layout, turns);
      expect(power.receivers).toEqual(CIRCUIT_RECEIVERS.map((_, i) => i !== row));
      expect(power.live.has(tile)).toBe(false);
      expect(power.open).toBe(false);
      turns[tile] = 0;
    }
    turns[CIRCUIT_SOURCE] = 2;
    expect(circuitPower(layout, turns).live.size).toBe(0);
    turns[CIRCUIT_SOURCE] = 0;
    turns[0] = 1;
    expect(circuitPower(layout, turns).receivers).toEqual([false, true, true]);
    turns[0] = 0;
    expect(circuitPower(layout, turns).open).toBe(true);
  });

  it('migrates both bridge formats and preserves each completed line and the grille', () => {
    const flow = fresh();
    flow.newRun(SEED);
    flow.travelToFloor(2, 0);
    const snapshot = validateSnapshot(flow.snapshot(12));
    const migrate = (darkCircuit: unknown) =>
      validateSnapshot({
        ...snapshot,
        run: { ...snapshot.run, darkCircuit },
      }).run.darkCircuit;
    for (const count of [0, 1, 2, 3]) {
      const state = migrate({
        sockets: count === 3 ? [] : [0],
        open: count === 3,
        completed: [6, 5, 3].slice(0, count),
      });
      if (!state) throw Error('Missing migrated circuit');
      expect(circuitPower(circuitLayout(SEED), state.turns).receivers.filter(Boolean)).toHaveLength(
        count,
      );
      expect(state.open).toBe(count === 3);
    }
    expect(migrate({ sockets: [1, 2], open: true })).toEqual({ turns: aligned(), open: true });
    expect(migrate({ sockets: [0], open: false })).toEqual(readDarkCircuit({ seed: SEED }));
    expect(() => migrate({ sockets: [1, 1], open: true })).toThrow('distinct bridge sockets');
    expect(() => migrate({ sockets: [], open: false, completed: [5] })).toThrow('seeded order');
  });

  it('validates partial and solved saves and restores the floor-local latch and claimed coffer', () => {
    const flow = fresh();
    flow.newRun(SEED);
    expect(flow.turnCircuitTile(0)).toBe('ignored');
    expect(flow.travelToFloor(2, 0)).toBe(true);
    expect(flow.turnCircuitTile(SOLUTION[0])).toBe('turned');
    const partial = validateSnapshot(flow.snapshot(12));
    expect(partial.run.darkCircuit).toEqual(flow.darkCircuit);
    const validate = (turns: number[], open: boolean) =>
      validateSnapshot({
        ...partial,
        run: { ...partial.run, darkCircuit: { turns, open } },
      });
    expect(() => validate([], false)).toThrow('one rotation');
    expect(() => validate(aligned().fill(4), false)).toThrow('turns[0]');
    expect(() => validate(aligned(), false)).toThrow('powered receivers');
    expect(() => validate([...flow.darkCircuit.turns], true)).toThrow('powered receivers');
    const continued = fresh();
    expect(continued.continueRun(partial)).toBe(true);
    expect(continued.darkCircuit).toEqual(flow.darkCircuit);
    for (const tile of SOLUTION.slice(1, -1))
      expect(continued.turnCircuitTile(tile)).toBe('turned');
    expect(continued.turnCircuitTile(11)).toBe('opened');
    expect(continued.turnCircuitTile(0)).toBe('ignored');
    const annex = playableFloorPlan(UPPER, DARK_CIRCUIT_VERSION, 2).darkCircuit;
    if (!annex) throw Error('Fixture seed is missing its circuit');
    const coffer = 'desk-drawer';
    expect(continued.openLoot(annex.recess, coffer, 'card')).toBeDefined();
    expect(continued.claimLoot(annex.recess, coffer)).not.toBeNull();
    expect(continued.travelToFloor(1, 0)).toBe(true);
    const restored = fresh();
    expect(restored.continueRun(validateSnapshot(continued.snapshot(22)))).toBe(true);
    expect(restored.travelToFloor(2, 0)).toBe(true);
    expect(restored.darkCircuit?.open).toBe(true);
    expect(restored.openLoot(annex.recess, coffer, 'card')).toBeNull();
  });

  it.each([false, true])(
    'keeps the grille blocked until it clears with reduced motion %s',
    (reduced) => {
      const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), UPPER, { floorNumber: 2 });
      try {
        floor.dressDarkCircuit(SEED, reduced, null);
        const station = floor.darkCircuit;
        if (!station) throw Error('Fixture seed is missing its switchboard');
        const { switchboard, recess } = station.layout;
        const door = floor.world.rooms[switchboard].doors.find(
          ({ id }) => id === station.layout.gate.door,
        );
        if (!door) throw Error('Missing grille doorway');
        const gate = station.gate.getWorldPosition(new THREE.Vector3());
        expect(gate.y).toBeCloseTo(0);
        expect(Math.hypot(gate.x - door.world[0], gate.z - door.world[1])).toBeCloseTo(0.14);
        const jambs = station.gate.children.filter((child) => child.position.x !== 0);
        expect(jambs).toHaveLength(2);
        floor.world.current = switchboard;
        const blocked = () =>
          [switchboard, recess].map((room) => floor.world.colliders[room].length);
        const before = blocked();
        for (let i = 0; i < CIRCUIT_SIZE; i++) {
          const tile = station.object.getObjectByName(`dark-circuit-tile-${i}`);
          if (!tile?.parent) throw Error('Missing conductor');
          const target = tile.getWorldPosition(new THREE.Vector3());
          const eye = tile.parent.localToWorld(new THREE.Vector3(0, 0.04, 1.6));
          expect(station.pick(eye, target.clone().sub(eye).normalize())?.action).toBe(i);
          expect(station.near(target, 0.12)?.action).toBe(i);
        }
        const wire = station.object.getObjectByName('dark-circuit-conductor-0');
        const lamp = station.object.getObjectByName('dark-circuit-lamp-0');
        if (!(wire instanceof THREE.Mesh) || !(lamp instanceof THREE.Mesh))
          throw Error('Missing fixtures');
        const initialAngle = wire.rotation.z;
        const idle = wire.material.color.getHex();
        const dark = lamp.material.emissiveIntensity;
        station.sync(turnCircuitTile(SEED, readDarkCircuit({ seed: SEED }), 0).state);
        if (!reduced) expect(wire.rotation.z).toBe(initialAngle);
        station.update(0.15);
        expect(wire.rotation.z).toBeCloseTo(reduced ? 0 : initialAngle - Math.PI / 2);
        expect(wire.material.color.getHex()).not.toBe(idle);
        station.sync({ turns: aligned(), open: true });
        expect(lamp.material.emissiveIntensity).toBeGreaterThan(dark);
        expect(station.near(station.soundPoint(0), 0.12)).toBeNull();
        if (!reduced) {
          station.update(DARK_CIRCUIT_GATE_SECONDS / 2);
          expect(station.leaf.position.y).toBeLessThan(0);
          expect(station.released).toBe(false);
          expect(blocked()).toEqual(before);
          station.update(DARK_CIRCUIT_GATE_SECONDS / 2);
        }
        expect(station.released).toBe(true);
        expect(station.leaf.visible).toBe(false);
        expect(blocked()).toEqual(before.map((count) => count - 1));
      } finally {
        floor.dispose();
      }
    },
  );
});
