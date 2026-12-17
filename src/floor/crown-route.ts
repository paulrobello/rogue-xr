import { normalizeSeed, Stream } from '../core/rng.ts';
import type { FloorPlan, PuzzleGate } from './generate.ts';
import { attachRoom } from './return-passages.ts';
import { placeStairEntry } from './stairs.ts';
import { withVerticalRoute } from './vertical-route.ts';

type Floor = 1 | 2 | 3;

export function guardianFloor(runSeed: string): Floor {
  return Stream.fromKey(`${normalizeSeed(runSeed)}:guardian`).pick([1, 2, 3] as const);
}

export function crownKeyFloor(runSeed: string): 2 | 3 {
  return guardianFloor(runSeed) === 3 ? 2 : 3;
}

/** Flood from the landing, opening only gates whose controls and clues have been reached.
 * A dependency on a later floor cannot help pay for the trip to that floor. */
export function reachableBeforeAscent(plan: FloorPlan, floor: Floor): Set<number> {
  const { dispatchRoom, speakingPipes, pressureWing, valvehouse, prismAnnex } = plan;
  const needs: Partial<Record<PuzzleGate, number[]>> = {};
  if (pressureWing) needs.pressure = [pressureWing.gallery, pressureWing.pumpRoom];
  if (valvehouse) needs.valvehouse = [valvehouse.source.room, valvehouse.supplyRoom];
  if (dispatchRoom) needs.dispatch = [dispatchRoom.source.room, dispatchRoom.replyRoom];
  if (speakingPipes) needs.cistern = [speakingPipes.source.room, speakingPipes.receiverRoom];
  if (prismAnnex) needs.prism = [prismAnnex.source.room, prismAnnex.clueRoom];
  // The clock, recipe and specimens for the first brew are in the five open halls.
  if (floor === 3) needs.thorn = [0, 1, 2, 3, 4];
  const start = floor === 2 ? placeStairEntry(plan)?.room : 0;
  const seen = new Set<number>(start === undefined ? [] : [start]);
  let prior: number;
  do {
    prior = seen.size;
    for (const edge of plan.connections) {
      if (edge.puzzleGate && !needs[edge.puzzleGate]?.every((r) => seen.has(r))) continue;
      const [a, b] = edge;
      if (seen.has(a.room)) seen.add(b.room);
      if (seen.has(b.room)) seen.add(a.room);
    }
  } while (seen.size > prior);
  return seen;
}

function vault(plan: FloorPlan, floor: Floor, boss: Floor): FloorPlan | null {
  const index = plan.guardianRoom;
  if (floor !== boss) {
    if (index < 0) return { ...plan };
    const rooms = [...plan.rooms];
    rooms[index] = {
      ...rooms[index],
      role: 'combat',
      encounter: { tier: 'elite', socketIds: ['guardian'] },
    };
    return { ...plan, guardianRoom: -1, rooms };
  }
  if (floor !== 3) {
    const connections = plan.connections.map((edge) =>
      edge.some((side) => side.room === index)
        ? Object.assign([edge[0], edge[1]] as const, { puzzleGate: 'guardian' as const })
        : edge,
    );
    return { ...plan, connections };
  }
  const reached = reachableBeforeAscent(plan, floor);
  const sites = Stream.fromKey(`${plan.seed}:vault-site`)
    .shuffle(plan.sealed.filter(({ room }) => reached.has(room) && !plan.rooms[room].decorOnly))
    .sort((a, b) => plan.rooms[b.room].depth - plan.rooms[a.room].depth);
  for (const site of sites) {
    for (const turn of [0, 1, 2, 3] as const) {
      const next = attachRoom(plan, site, turn, 'guardian', 'guardian', null, 'guardian-vault');
      if (!next) continue;
      const rooms = [...next.rooms];
      const guardianRoom = rooms.length - 1;
      rooms[guardianRoom] = {
        ...rooms[guardianRoom],
        encounter: { tier: 'guardian', socketIds: ['guardian'] },
        loot: [{ socketId: 'reward', kind: 'card' }],
      };
      return { ...next, guardianRoom, rooms };
    }
  }
  return null;
}

/** Reject a draft rather than moving a required pickup outside its puzzle. */
export function crownRoute(base: FloorPlan, floor: Floor, runSeed: string): FloorPlan | null {
  const keyHere = crownKeyFloor(runSeed) === floor;
  const draft = vault(base, floor, guardianFloor(runSeed));
  if (!draft) return null;
  const { dispatchRoom, speakingPipes, prismAnnex } = draft;
  const chain = Stream.fromKey(`${base.seed}:nested-clue`).int(0, 1) === 1;
  if (floor === 2 && dispatchRoom && speakingPipes && (chain || keyHere)) {
    draft.speakingPipes = { ...speakingPipes, receiverRoom: dispatchRoom.vaultRoom };
  }
  if (floor === 3 && prismAnnex && chain) {
    const thorn = draft.connections.find((edge) => edge.puzzleGate === 'thorn');
    if (thorn) draft.prismAnnex = { ...prismAnnex, clueRoom: thorn[1].room };
  }
  if (keyHere) {
    if (floor === 2 && !dispatchRoom) return null;
    const room = floor === 2 ? speakingPipes?.cisternRoom : prismAnnex?.annexRoom;
    if (room === undefined) return null;
    draft.crownKeyRoom = room;
  }
  const plan = withVerticalRoute(draft, floor);
  const reached = reachableBeforeAscent(plan, floor);
  const exit = floor === 1 ? placeStairEntry(plan)?.room : plan.liftRoom;
  if (exit === undefined || !reached.has(exit) || !reached.has(0)) return null;
  if (plan.crownKeyRoom !== undefined && !reached.has(plan.crownKeyRoom)) return null;
  if (plan.speakingPipes && !reached.has(plan.speakingPipes.cisternRoom)) return null;
  if (plan.prismAnnex && !reached.has(plan.prismAnnex.annexRoom)) return null;
  return plan;
}
