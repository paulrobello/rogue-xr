import { Stream } from '../core/rng.ts';
import { type FloorPlan, isShowcaseFloor } from './generate.ts';
import { placeStairEntry } from './stairs.ts';

/** The downward landings are always open. Only the onward route can cost a puzzle. */
export function withVerticalRoute(plan: FloorPlan, floor: 1 | 2 | 3): FloorPlan {
  if (floor === 3) return { ...plan, liftRoom: 0 };
  if (isShowcaseFloor(plan.seed, floor)) return plan;
  const random = Stream.fromKey(`${plan.seed}:vertical-route`);
  const landing = placeStairEntry(plan);
  if (!landing) return plan;
  const routeStair = { room: landing.room, door: landing.door };
  if (floor === 1) {
    // A counterweight grille is opened upstairs. It must never guard the way up.
    const supply = plan.connections.find((c) => c.puzzleGate === 'pressure')?.[1].room;
    const free = plan.sealed.filter(
      ({ room }) =>
        room === supply ||
        (room === plan.valvehouse?.valvehouseRoom && plan.rooms[room].templateId === 'hall'),
    );
    if (random.next() < 0.5) {
      for (const { room, door } of random.shuffle(free)) {
        const candidate = { ...plan, routeStair: { room, door } };
        if (placeStairEntry(candidate)) return candidate;
      }
    }
    return { ...plan, routeStair };
  }

  const gates = [plan.dispatchRoom?.vaultRoom, plan.speakingPipes?.cisternRoom].filter(
    (room): room is number =>
      room !== undefined && room !== plan.crownKeyRoom && room !== plan.speakingPipes?.receiverRoom,
  );
  const halls = plan.rooms
    .filter(
      (room) =>
        room.index !== landing.room &&
        !room.decorOnly &&
        !room.encounter &&
        room.templateId === 'hall' &&
        !plan.connections.some((c) => c.puzzleGate && c[1].room === room.index) &&
        room.index !== plan.springTension?.workshop &&
        room.index !== plan.darkCircuit?.switchboard,
    )
    .map((room) => room.index);
  const sites = gates.length && (!halls.length || random.next() < 0.45) ? gates : halls;
  return { ...plan, routeStair, liftRoom: sites.length ? random.pick(sites) : landing.room };
}
