import { expect, it } from 'vitest';
import {
  FURNISHED_ROOMS_VERSION,
  QUIET_EXPLORATION_VERSION,
  QUIET_ROUTES_VERSION,
} from '../src/combat/encounter-choice.ts';
import {
  type FloorPlan,
  guardedConnection,
  rectsOverlap,
  worldRooms,
} from '../src/floor/generate.ts';
import { placeStairEntry } from '../src/floor/stairs.ts';
import { floorSeedFor } from '../src/rules/run.ts';
import { playableFloorPlan } from '../src/world/floor-view.ts';
import { exposedWindowBays } from '../src/world/window-bays.ts';

it.each([1, 2, 3] as const)(
  'adds fitting quiet passages on floor %i without moving the existing route',
  (floor) => {
    let expanded = 0;
    for (let index = 0; index < 24; index++) {
      const seed = floorSeedFor(`W${String(index).padStart(7, '0')}`, floor);
      const before = playableFloorPlan(seed, QUIET_EXPLORATION_VERSION - 1, floor);
      const after = playableFloorPlan(seed, QUIET_EXPLORATION_VERSION, floor);
      const added = after.rooms.slice(before.rooms.length);
      if (added.length) expanded++;
      expect(added.length).toBeLessThanOrEqual(2);
      expect(after.rooms.slice(0, before.rooms.length)).toEqual(before.rooms);
      expect(after.connections.slice(0, before.connections.length)).toEqual(before.connections);
      expect(guardedConnection(after)).toEqual(guardedConnection(before));
      if (floor !== 3) expect(placeStairEntry(after)).toEqual(placeStairEntry(before));
      expect(exposedWindowBays(after, floor)).toEqual(exposedWindowBays(before, floor));
      const world = worldRooms(after);
      for (const room of added) {
        expect(room).toMatchObject({ role: 'corridor', encounter: null, loot: [] });
        expect(after.connections.find((edge) => edge[1].room === room.index)?.quietPassage).toBe(
          true,
        );
        expect(
          world
            .slice(0, room.index)
            .some(({ footprint }) => rectsOverlap(footprint, world[room.index].footprint)),
        ).toBe(false);
      }
    }
    expect(expanded).toBeGreaterThan(12);
  },
);

function reachable(plan: FloorPlan, start: number) {
  const rooms = new Set([start]);
  const guard = guardedConnection(plan);
  for (const room of rooms) {
    for (const edge of plan.connections) {
      if (edge.puzzleGate || edge === guard) continue;
      const [a, b] = edge;
      if (a.room === room) rooms.add(b.room);
      if (b.room === room) rooms.add(a.room);
    }
  }
  return rooms;
}

it.each([1, 2, 3] as const)('SP1RE010 floor %i has two walkable quiet loops', (floor) => {
  const seed = floorSeedFor('SP1RE010', floor);
  const base = playableFloorPlan(seed, QUIET_EXPLORATION_VERSION - 1, floor);
  const plan = playableFloorPlan(seed, QUIET_ROUTES_VERSION, floor);
  expect(plan.rooms.slice(0, base.rooms.length)).toEqual(base.rooms);
  expect(plan.connections.slice(0, base.connections.length)).toEqual(base.connections);
  expect(plan.connections.length - base.connections.length).toBe(
    plan.rooms.length - base.rooms.length + 2,
  );
  expect(plan.rooms.length).toBeGreaterThan(
    playableFloorPlan(seed, QUIET_EXPLORATION_VERSION, floor).rooms.length,
  );
  expect(plan).toEqual(playableFloorPlan(seed, QUIET_ROUTES_VERSION, floor));
  expect(guardedConnection(plan)).toEqual(guardedConnection(base));
  for (const { index } of base.rooms)
    expect(new Set([...reachable(plan, index)].filter((room) => room < base.rooms.length))).toEqual(
      reachable(base, index),
    );
  if (floor !== 3) expect(placeStairEntry(plan)).toEqual(placeStairEntry(base));
  expect(exposedWindowBays(plan, floor).filter(({ room }) => room < base.rooms.length)).toEqual(
    exposedWindowBays(base, floor),
  );
  const rooms = worldRooms(plan);
  for (const room of rooms.slice(base.rooms.length)) {
    const i = rooms.indexOf(room);
    expect(plan.rooms[i]).toMatchObject({ encounter: null, loot: [], role: 'corridor' });
    expect(rooms.slice(0, i).some((old) => rectsOverlap(room.footprint, old.footprint))).toBe(
      false,
    );
  }
  const quiet = plan.connections.slice(base.connections.length);
  for (const edge of quiet) {
    expect(edge.quietPassage).toBe(true);
    const [a, b] = edge.map((ref) => rooms[ref.room].doors.find((d) => d.id === ref.door));
    expect(a?.world).toBeDefined();
    expect(a?.world).toEqual(b?.world);
  }
  const terminal = plan.rooms
    .slice(base.rooms.length)
    .filter(
      ({ index }) => quiet.filter((edge) => edge.some(({ room }) => room === index)).length === 1,
    );
  expect(terminal).toHaveLength(1);
  expect(terminal[0].templateId).toBe('corridor');
});

const decorationCases = ([1, 2, 3] as const).flatMap((floor) =>
  Array.from({ length: 24 }, (_, index) => ({ floor, run: `W${String(index).padStart(7, '0')}` })),
);

it.each(decorationCases)(
  '$run adds three full decoration rooms on floor $floor',
  ({ run, floor }) => {
    const seed = floorSeedFor(run, floor);
    const plan = playableFloorPlan(seed, FURNISHED_ROOMS_VERSION, floor);
    expect(plan.decorationRooms).toHaveLength(3);
    for (const roomIndex of plan.decorationRooms ?? []) {
      const room = plan.rooms[roomIndex];
      expect(room).toMatchObject({ decorOnly: true, role: 'corridor', encounter: null, loot: [] });
      expect(['hall', 'study']).toContain(room.templateId);
    }
  },
);

it('keeps a crowded Upper Works seed playable with three furnished rooms', () => {
  const seed = floorSeedFor('000R0117', 2);
  const plan = playableFloorPlan(seed, FURNISHED_ROOMS_VERSION, 2);
  expect(plan.seed).toBe(seed);
  expect(plan.rooms.filter(({ decorOnly }) => decorOnly)).toHaveLength(3);
  expect(plan).toEqual(playableFloorPlan(seed, FURNISHED_ROOMS_VERSION, 2));
  expect(placeStairEntry(plan)).not.toBeNull();
});
