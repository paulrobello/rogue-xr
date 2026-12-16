import { Stream } from '../core/rng.ts';
import type { FloorPlan } from './generate.ts';

/** The extra passages are available for wall clues, while full decorative rooms stay passive. */
export function conservatoryClueRooms(plan: FloorPlan, bays: readonly number[]): number[] {
  const candidates = new Set(bays);
  for (const edge of plan.connections) {
    const room = plan.rooms[edge[1].room];
    if (
      edge.quietPassage &&
      room.role === 'corridor' &&
      !room.decorOnly &&
      room.index !== plan.drumGallery?.gallery &&
      room.index !== plan.borrowedLight?.opticsRoom
    )
      candidates.add(room.index);
  }
  return [...candidates];
}

function distances(plan: FloorPlan, start: number): Map<number, number> {
  const hops = new Map([[start, 0]]);
  for (const [room, depth] of hops) {
    for (const edge of plan.connections) {
      if (edge.puzzleGate) continue;
      const [a, b] = edge;
      const next = a.room === room ? b.room : b.room === room ? a.room : undefined;
      if (next !== undefined && !hops.has(next)) hops.set(next, depth + 1);
    }
  }
  return hops;
}

/** Prefer a short expedition (three to five doors) over both an adjacent clue and a floor-long return trip.
 * Equal scores keep the caller's seeded order. Never require another puzzle to access a clue. */
export function rankClueRooms(
  plan: FloorPlan,
  station: number,
  rooms: readonly number[],
  reserved: readonly number[] = [],
): number[] {
  const reachable = distances(plan, 0);
  const fromStation = distances(plan, station);
  const others = reserved.map((room) => distances(plan, room));
  const score = (room: number): number => {
    const hops = fromStation.get(room) ?? 0;
    const separation = Math.min(2, ...others.map((map) => map.get(room) ?? 2));
    return (
      Math.min(3, hops) * 10 -
      Math.max(0, hops - 5) * 2 +
      separation * 2 +
      Number(!plan.rooms[room].encounter) -
      (separation === 0 ? 12 : 0)
    );
  };
  return rooms
    .filter(
      (room) =>
        room !== station &&
        room !== plan.guardianRoom &&
        !plan.rooms[room].decorOnly &&
        reachable.has(room) &&
        fromStation.has(room),
    )
    .sort((a, b) => score(b) - score(a));
}

/** Wait for the final corridors before measuring routes. Keep the original branches, controls and rewards. */
export function spreadFloorClues(plan: FloorPlan): FloorPlan {
  const { dispatchRoom, speakingPipes, reliquary, valvehouse, prismAnnex } = plan;
  const reserved: number[] = [];
  const occupied = new Set([
    dispatchRoom?.source.room,
    speakingPipes?.source.room,
    reliquary?.source.room,
    plan.hiddenPassage?.source.room,
    plan.armoryAlcove?.room,
    plan.springTension?.workshop,
    plan.darkCircuit?.switchboard,
    plan.pressureWing?.pumpRoom,
    plan.pressureWing?.gallery,
    plan.floatElevator?.room,
    plan.shadowStencil?.room,
    plan.borrowedLight?.opticsRoom,
    plan.drumGallery?.gallery,
  ]);
  function site(key: string, station: number, original: number): number {
    const eligible = plan.rooms
      .filter((r) => !r.encounter && !occupied.has(r.index) && !reserved.includes(r.index))
      .map((r) => r.index);
    if (!eligible.includes(original) && !reserved.includes(original)) eligible.push(original);
    const shuffled = Stream.fromKey(`${plan.seed}:clue-route:${key}`).shuffle(eligible);
    const selected = rankClueRooms(plan, station, shuffled, reserved)[0] ?? original;
    reserved.push(selected);
    return selected;
  }
  const result: FloorPlan = { ...plan, spreadClues: true };
  if (dispatchRoom)
    result.dispatchRoom = {
      ...dispatchRoom,
      replyRoom: site('dispatch', dispatchRoom.source.room, dispatchRoom.replyRoom),
    };
  if (speakingPipes)
    result.speakingPipes = {
      ...speakingPipes,
      receiverRoom: site('pipes', speakingPipes.source.room, speakingPipes.receiverRoom),
    };
  if (reliquary)
    result.reliquary = {
      ...reliquary,
      clueRoom: site('rubbing', reliquary.source.room, reliquary.clueRoom),
    };
  if (valvehouse)
    result.valvehouse = {
      ...valvehouse,
      supplyRoom: site('valvehouse', valvehouse.source.room, valvehouse.supplyRoom),
    };
  if (prismAnnex)
    result.prismAnnex = {
      ...prismAnnex,
      clueRoom: site('prism', prismAnnex.source.room, prismAnnex.clueRoom),
    };
  return result;
}
