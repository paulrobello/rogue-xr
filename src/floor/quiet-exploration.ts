import { Stream } from '../core/rng.ts';
import type { FloorConnection, FloorPlan } from './generate.ts';
import { attachRoom } from './return-passages.ts';
import type { StairEntry } from './stairs.ts';

/** Add ungated, empty passages off the main route after puzzle placements are fixed. */
export function attachQuietExploration(
  base: FloorPlan,
  landing: StairEntry | null,
  preservesLayout: (candidate: FloorPlan) => boolean,
): FloorPlan {
  const reached = new Set([0]);
  for (const room of reached) {
    for (const connection of base.connections) {
      if (connection.puzzleGate) continue;
      const [from, to] = connection;
      if (from.room === room) reached.add(to.room);
      else if (to.room === room) reached.add(from.room);
    }
  }
  const stream = Stream.fromKey(`${base.seed}:quiet-exploration`);
  const entrances = stream
    .shuffle(
      base.sealed.filter(
        ({ room, door }) =>
          reached.has(room) &&
          room !== base.guardianRoom &&
          !(landing?.room === room && landing.door === door),
      ),
    )
    .sort(
      (a, b) => Number(!!base.rooms[a.room].encounter) - Number(!!base.rooms[b.room].encounter),
    );
  const usedRooms = new Set<number>();
  let plan = base;
  for (const entrance of entrances) {
    if (usedRooms.has(entrance.room)) continue;
    for (const turns of stream.shuffle([0, 1, 2, 3] as const)) {
      const candidate = attachRoom(
        plan,
        entrance,
        turns,
        'corridor',
        undefined,
        landing,
        'corridor',
      );
      if (!candidate || !preservesLayout(candidate)) continue;
      const edge = candidate.connections[candidate.connections.length - 1];
      const passage: FloorConnection = Object.assign([edge[0], edge[1]] as const, {
        quietPassage: true as const,
      });
      plan = { ...candidate, connections: [...candidate.connections.slice(0, -1), passage] };
      usedRooms.add(entrance.room);
      break;
    }
    if (usedRooms.size === 2) break;
  }
  return plan;
}
