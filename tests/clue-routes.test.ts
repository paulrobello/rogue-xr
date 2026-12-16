// @vitest-environment node
import { expect, it } from 'vitest';
import { CLUE_ROUTES_VERSION, SALON_VERSION } from '../src/combat/encounter-choice.ts';
import { rankClueRooms } from '../src/floor/clue-routes.ts';
import { type FloorPlan, generateFloor } from '../src/floor/generate.ts';
import { floorSeedFor } from '../src/rules/run.ts';
import { playableFloorPlan } from '../src/world/floor-view.ts';
import { serviceNoteRooms } from '../src/world/service-note.ts';
import { dressAuditFloor, loadAuditAssets } from './helpers/wall-relief.ts';

it('uses the shortest walk around loops and excludes locked branches, decorative rooms and the guardian', () => {
  const base = generateFloor('MAPTEST2');
  const connect = (a: number, b: number) =>
    [
      { room: a, door: 'n' },
      { room: b, door: 's' },
    ] as const;
  const plan: FloorPlan = {
    ...base,
    guardianRoom: 7,
    rooms: Array.from({ length: 8 }, (_, index) => ({
      ...base.rooms[0],
      index,
      decorOnly: index === 6 ? true : undefined,
    })),
    connections: [
      connect(0, 1),
      connect(1, 2),
      connect(2, 3),
      connect(3, 4),
      connect(4, 0),
      connect(2, 6),
      connect(2, 7),
      Object.assign(connect(3, 5), { puzzleGate: 'prism' as const }),
    ],
  };
  expect(rankClueRooms(plan, 0, [0, 1, 2, 3, 4, 5, 6, 7])).toEqual([2, 3, 1, 4]);
  expect(rankClueRooms(plan, 0, [2, 3], [2])[0]).toBe(3);
});

it.each([1, 2, 3] as const)(
  'keeps v44 topology and spreads the actual clues on DNGS80EC floor %i',
  async (floor) => {
    const run = 'DNGS80EC';
    const seed = floorSeedFor(run, floor);
    const old = playableFloorPlan(seed, SALON_VERSION, floor);
    const plan = playableFloorPlan(seed, CLUE_ROUTES_VERSION, floor);
    expect(old.spreadClues).toBeUndefined();
    expect(plan.rooms).toEqual(old.rooms);
    expect(plan.connections).toEqual(old.connections);
    expect(playableFloorPlan(seed, CLUE_ROUTES_VERSION, floor)).toEqual(plan);
    const { view } = dressAuditFloor(run, floor, await loadAuditAssets());
    try {
      const check = (station: number | undefined, clue: number | undefined, min = 3) => {
        if (station === undefined || clue === undefined) throw Error('Missing station or clue');
        const seen = new Set([station]);
        let frontier = [station];
        for (let step = 1; step <= plan.rooms.length; step++) {
          const next: number[] = [];
          for (const edge of plan.connections) {
            if (edge.puzzleGate) continue;
            for (const [i, side] of edge.entries()) {
              const room = edge[1 - i].room;
              if (!frontier.includes(side.room) || seen.has(room)) continue;
              seen.add(room);
              next.push(room);
            }
          }
          if (next.includes(clue)) {
            expect(step).toBeGreaterThanOrEqual(min);
            expect(plan.rooms[clue].decorOnly).toBeFalsy();
            return;
          }
          frontier = next;
        }
        throw Error(`Unreachable clue ${clue} from ${station}`);
      };
      if (floor === 1) {
        check(plan.valvehouse?.source.room, plan.valvehouse?.supplyRoom, 2);
        check(plan.floatElevator?.room, view.floatElevator?.clueRoom);
        check(plan.shadowStencil?.room, view.shadowStencil?.plateRoom);
      } else if (floor === 2) {
        expect(view.dispatchRoom && view.speakingPipes && view.reliquary).toBeTruthy();
        check(plan.dispatchRoom?.source.room, plan.dispatchRoom?.replyRoom);
        check(plan.speakingPipes?.source.room, plan.speakingPipes?.receiverRoom);
        check(plan.reliquary?.source.room, plan.reliquary?.clueRoom, 2);
        check(
          plan.hiddenPassage?.source.room,
          serviceNoteRooms(plan, view.world.stairEntry?.room)[0],
        );
      } else {
        check(plan.prismAnnex?.source.room, view.prismAnnex?.clueRoom);
        check(plan.drumGallery?.gallery, view.drumGallery?.clueRoom);
        check(view.alchemy?.cauldronRoom, view.alchemy?.tabletRoom);
        check(view.alchemy?.cauldronRoom, view.formulaEvidence?.room);
        check(view.clock?.room, view.clock?.clueRoom);
        expect(
          new Set([
            view.alchemy?.tabletRoom,
            view.formulaEvidence?.room,
            view.clock?.clueRoom,
            view.prismAnnex?.clueRoom,
            view.drumGallery?.clueRoom,
          ]).size,
        ).toBe(5);
      }
    } finally {
      view.dispose();
    }
  },
);
