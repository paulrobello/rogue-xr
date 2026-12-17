// @vitest-environment node
import { expect, it } from 'vitest';
import { CROWN_ROUTES_VERSION } from '../src/combat/encounter-choice.ts';
import { crownKeyFloor, guardianFloor, reachableBeforeAscent } from '../src/floor/crown-route.ts';
import type { FloorPlan } from '../src/floor/generate.ts';
import { placeStairEntry } from '../src/floor/stairs.ts';
import { floorSeedFor } from '../src/rules/run.ts';
import { playableFloorPlan } from '../src/world/floor-view.ts';

function floorFor(seed: string, floor: 1 | 2 | 3, version = CROWN_ROUTES_VERSION) {
  return playableFloorPlan(floorSeedFor(seed, floor), version, floor, seed);
}

function openRooms(plan: FloorPlan): Set<number> {
  const seen = new Set([0]);
  for (const room of seen) {
    for (const edge of plan.connections) {
      if (edge.puzzleGate) continue;
      const [a, b] = edge;
      if (a.room === room) seen.add(b.room);
      if (b.room === room) seen.add(a.room);
    }
  }
  return seen;
}

it('finds one locked boss and one puzzle-protected key across the three floors of each run', () => {
  const bosses = new Set<number>();
  const keys = new Set<number>();
  let split = 0,
    lockedStairs = 0,
    lockedLift = 0;
  for (const seed of [
    'SP1RE001',
    'SP1RE002',
    'PAT00007',
    'DNGS80EC',
    ...Array.from({ length: 12 }, (_, i) => `CRWN${String(i).padStart(4, '0')}`),
  ]) {
    const floors = ([1, 2, 3] as const).map((f) => floorFor(seed, f));
    expect(
      floors.flatMap((p) => p.rooms).filter((r) => r.encounter?.tier === 'guardian'),
    ).toHaveLength(1);
    expect(floors.filter((p) => p.crownKeyRoom !== undefined)).toHaveLength(1);
    for (const f of [1, 2, 3] as const) {
      const p = floors[f - 1];
      const open = openRooms(p);
      const reached = reachableBeforeAscent(p, f);
      const exit = f === 1 ? placeStairEntry(p)?.room : p.liftRoom;
      if (exit === undefined) throw Error(`Missing transport ${seed}`);
      expect(reached.has(exit), seed).toBe(true);
      if (f === 1 && !open.has(exit)) lockedStairs++;
      if (f === 2) {
        const landing = placeStairEntry(p)?.room;
        if (landing === undefined) throw Error('Missing downward stairs');
        expect(open.has(landing)).toBe(true);
        if (exit !== landing) split++;
        if (!open.has(exit)) lockedLift++;
      }
      if (p.guardianRoom >= 0) {
        bosses.add(f);
        expect(f).toBe(guardianFloor(seed));
        const edges = p.connections.filter((e) => e.some((d) => d.room === p.guardianRoom));
        expect(edges).toHaveLength(1);
        expect(edges[0].puzzleGate).toBe('guardian');
        expect(reached.has(edges[0][0].room)).toBe(true);
        expect(reached.has(p.guardianRoom)).toBe(false);
      }
      if (p.crownKeyRoom !== undefined) {
        keys.add(f);
        expect(f).toBe(crownKeyFloor(seed));
        expect(open.has(p.crownKeyRoom)).toBe(false);
        expect(reached.has(p.crownKeyRoom)).toBe(true);
        if (f === 2) expect(p.speakingPipes?.receiverRoom).toBe(p.dispatchRoom?.vaultRoom);
      }
    }
  }
  expect(bosses.size).toBe(3);
  expect(keys.size).toBe(2);
  expect(split).toBeGreaterThan(0);
  expect(lockedStairs).toBeGreaterThan(0);
  expect(lockedLift).toBeGreaterThan(0);
}, 60000);

it('detects a two-puzzle cycle even when the clue rooms are physically connected', () => {
  const p = floorFor('PAT00007', 2);
  const { dispatchRoom: dispatch, speakingPipes: pipes } = p;
  if (!dispatch || !pipes) throw Error('Missing linked puzzles');
  expect(pipes.receiverRoom).toBe(dispatch.vaultRoom);
  const cycle = { ...p, dispatchRoom: { ...dispatch, replyRoom: pipes.cisternRoom } };
  const reached = reachableBeforeAscent(cycle, 2);
  expect(reached.has(dispatch.vaultRoom)).toBe(false);
  expect(reached.has(pipes.cisternRoom)).toBe(false);
});

it('preserves old routes and keeps the tour free of guardian locks', () => {
  for (const n of [1, 2, 3] as const) {
    for (const p of [floorFor('SP1RE001', n, 45), floorFor('MAPTEST2', n)]) {
      expect(p.routeStair).toBeUndefined();
      expect(p.liftRoom).toBeUndefined();
      expect(p.crownKeyRoom).toBeUndefined();
      expect(p.connections.some((c) => c.puzzleGate === 'guardian')).toBe(false);
    }
  }
});
