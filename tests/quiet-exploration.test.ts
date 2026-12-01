import { expect, it } from 'vitest';
import { QUIET_EXPLORATION_VERSION } from '../src/combat/encounter-choice.ts';
import { guardedConnection, rectsOverlap, worldRooms } from '../src/floor/generate.ts';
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
