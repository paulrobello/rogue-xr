import { FACINGS, templateById } from '../content/rooms.ts';
import { Stream } from '../core/rng.ts';
import { type DoorRef, type FloorPlan, guardedConnection, worldRoom } from './generate.ts';
import { attachRoom, joinDoors } from './return-passages.ts';
import type { StairEntry } from './stairs.ts';

type LayoutCheck = (candidate: FloorPlan) => boolean;
type DoorSite = ReturnType<typeof worldRoom>['doors'][number];

function site(plan: FloorPlan, ref: DoorRef): DoorSite {
  const room = plan.rooms[ref.room];
  const door = worldRoom(templateById(room.templateId), room.turns, room.position).doors.find(
    ({ id }) => id === ref.door,
  );
  if (!door) throw Error('Missing quiet passage doorway');
  return door;
}

function reachable(plan: FloorPlan, start: number, guarded: boolean): Set<number> {
  const reached = new Set([start]);
  const blocked = guarded ? guardedConnection(plan) : null;
  for (const room of reached) {
    for (const connection of plan.connections) {
      if (connection.puzzleGate || connection === blocked) continue;
      const [from, to] = connection;
      if (from.room === room) reached.add(to.room);
      else if (to.room === room) reached.add(from.room);
    }
  }
  return reached;
}

function spareSites(
  plan: FloorPlan,
  landing: StairEntry | null,
  stream = Stream.fromKey(`${plan.seed}:quiet-exploration`),
): DoorRef[] {
  return stream
    .shuffle(
      plan.sealed.filter(
        ({ room, door }) =>
          room !== plan.guardianRoom &&
          room !== plan.pressureWing?.pumpRoom &&
          room !== plan.pressureWing?.gallery &&
          !(landing?.room === room && landing.door === door),
      ),
    )
    .sort(
      (a, b) => Number(!!plan.rooms[a.room].encounter) - Number(!!plan.rooms[b.room].encounter),
    );
}

function markQuiet(before: FloorPlan, after: FloorPlan): FloorPlan {
  return {
    ...after,
    connections: [
      ...before.connections,
      ...after.connections
        .slice(before.connections.length)
        .map(([a, b]) => Object.assign([a, b] as const, { quietPassage: true as const })),
    ],
  };
}

export function attachQuietExploration(
  base: FloorPlan,
  landing: StairEntry | null,
  preservesLayout: LayoutCheck,
): FloorPlan {
  const turns = Stream.fromKey(`${base.seed}:quiet-exploration`);
  let plan = base;
  const used = new Set<number>();
  const reached = reachable(base, 0, false);
  const entrances = turns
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
  for (const entry of entrances) {
    if (used.has(entry.room)) continue;
    for (const rotation of turns.shuffle([0, 1, 2, 3] as const)) {
      const spur = attachRoom(plan, entry, rotation, 'corridor', undefined, landing, 'corridor');
      if (!spur || !preservesLayout(spur)) continue;
      plan = markQuiet(plan, spur);
      used.add(entry.room);
      break;
    }
    if (used.size === 2) break;
  }
  return plan;
}

function joins(from: DoorSite, to: DoorSite): boolean {
  return (
    FACINGS[(FACINGS.indexOf(from.facing) + 2) % 4] === to.facing &&
    from.world[0] === to.world[0] &&
    from.world[1] === to.world[1]
  );
}

function routeBetween(
  plan: FloorPlan,
  entry: DoorRef,
  targets: readonly { ref: DoorRef; door: DoorSite }[],
  landing: StairEntry | null,
  preservesLayout: LayoutCheck,
  left: number,
): FloorPlan | null {
  const from = site(plan, entry);
  // Hall doors span at most 12 metres of Manhattan distance through one module.
  const nearby = targets.filter(
    ({ door }) =>
      Math.abs(from.world[0] - door.world[0]) + Math.abs(from.world[1] - door.world[1]) <=
      12 * left,
  );
  if (nearby.length === 0) return null;
  if (left === 0) {
    const target = nearby.find(({ door }) => joins(from, door));
    if (!target) return null;
    const joined = joinDoors(plan, entry, target.ref);
    return preservesLayout(joined) ? joined : null;
  }
  for (const template of ['corridor', 'hall']) {
    for (const turns of templateById(template).rotations) {
      const next = attachRoom(plan, entry, turns, 'corridor', undefined, landing, template);
      if (!next) continue;
      const room = next.rooms.length - 1;
      for (const exit of next.sealed.filter((door) => door.room === room)) {
        const route = routeBetween(next, exit, nearby, landing, preservesLayout, left - 1);
        if (route) return route;
      }
    }
  }
  return null;
}

function sideLoop(
  plan: FloorPlan,
  entrances: readonly DoorRef[],
  landing: StairEntry | null,
  preservesLayout: LayoutCheck,
): FloorPlan | null {
  for (const entry of entrances) {
    for (const turns of [0, 1] as const) {
      const landingHall = attachRoom(plan, entry, turns, 'corridor', undefined, landing);
      if (!landingHall) continue;
      const doors = landingHall.sealed.filter(({ room }) => room === landingHall.rooms.length - 1);
      for (const exit of doors) {
        const targets = doors
          .filter((ref) => ref !== exit)
          .map((ref) => ({ ref, door: site(landingHall, ref) }));
        const route = routeBetween(landingHall, exit, targets, landing, preservesLayout, 3);
        if (route) return route;
      }
    }
  }
  return null;
}

/** Reconnect quiet halls to the existing route without bypassing a locked or guarded door. */
export function attachQuietRoutes(
  base: FloorPlan,
  landing: StairEntry | null,
  preservesLayout: LayoutCheck,
): FloorPlan {
  let plan = base;
  for (let count = 0; count < 2; count++) {
    const entrances = spareSites(plan, landing).filter(({ room }) => room < base.rooms.length);
    const components = new Map<number, Set<number>>();
    for (const { room } of entrances) {
      if (components.has(room)) continue;
      const reached = reachable(base, room, true);
      for (const member of reached) components.set(member, reached);
    }
    const sites = entrances.map((ref) => ({ ref, door: site(plan, ref) }));
    let route: FloorPlan | null = null;
    for (let length = 1; !route && length <= 4; length++) {
      for (const entry of entrances) {
        route = routeBetween(
          plan,
          entry,
          sites.filter(
            ({ ref }) => ref.room !== entry.room && components.get(entry.room)?.has(ref.room),
          ),
          landing,
          preservesLayout,
          length,
        );
        if (route) break;
      }
    }
    route ??= sideLoop(plan, entrances, landing, preservesLayout);
    if (!route) break;
    plan = markQuiet(plan, route);
  }

  // A single lookout can terminate a branch when there is an open wall to dress.
  for (const entry of spareSites(plan, landing)) {
    if (entry.room < base.rooms.length) continue;
    for (const turns of [0, 1] as const) {
      const lookout = attachRoom(plan, entry, turns, 'corridor', undefined, landing, 'corridor');
      if (lookout && preservesLayout(lookout)) return markQuiet(plan, lookout);
    }
  }
  return plan;
}

/**
 * Adds three reachable, full-size decoration rooms after the v40 quiet topology. These rooms are
 * deliberately corridor-role and empty of encounters/loot so furnishing can dress them without
 * making them puzzle or combat locations.
 */
export function attachQuietRooms(
  base: FloorPlan,
  landing: StairEntry | null,
  preservesLayout: LayoutCheck,
  salonFloor?: 1 | 2 | 3,
): FloorPlan | null {
  const stream = Stream.fromKey(`${base.seed}:quiet-decoration-rooms`);
  const templates = stream.shuffle(['hall', 'study'] as const);
  let plan = base;
  const decorationRooms: number[] = [];
  const terminalCorridors = new Set(
    base.rooms
      .filter(
        ({ index, templateId }) =>
          templateId === 'corridor' &&
          base.connections.filter((edge) => edge.some(({ room }) => room === index)).length === 1,
      )
      .map(({ index }) => index),
  );

  function findFullRoom(source: FloorPlan, entry: DoorRef, hops: number): FloorPlan | null {
    for (const template of templates) {
      for (const turns of stream.shuffle(templateById(template).rotations)) {
        const candidate = attachRoom(
          source,
          entry,
          turns,
          'corridor',
          undefined,
          landing,
          template,
        );
        if (candidate && preservesLayout(candidate)) return candidate;
      }
    }
    if (hops === 0) return null;
    const corridor = templateById('corridor');
    for (const turns of stream.shuffle(corridor.rotations)) {
      const connector = attachRoom(
        source,
        entry,
        turns,
        'corridor',
        undefined,
        landing,
        corridor.id,
      );
      if (!connector) continue;
      const room = connector.rooms.length - 1;
      for (const exit of connector.sealed.filter((door) => door.room === room)) {
        const candidate = findFullRoom(connector, exit, hops - 1);
        if (candidate) return candidate;
      }
    }
    return null;
  }

  for (let count = 0; count < 3; count++) {
    let next: FloorPlan | null = null;
    for (const entry of spareSites(plan, landing, stream)) {
      if (terminalCorridors.has(entry.room)) continue;
      next = findFullRoom(plan, entry, 3);
      if (next) break;
    }
    if (!next) return null;
    const room = next.rooms.length - 1;
    const decorated = {
      ...next,
      rooms: [...next.rooms.slice(0, room), { ...next.rooms[room], decorOnly: true as const }],
    };
    plan = markQuiet(plan, decorated);
    decorationRooms.push(room);
  }
  if (salonFloor) {
    // The last addition always has just one entrance. A previous addition can become a through-route.
    const ends = decorationRooms.filter(
      (index) => plan.connections.filter((edge) => edge.some((d) => d.room === index)).length === 1,
    );
    const index = Stream.fromKey(`${base.seed}:salon-site`).pick(ends);
    const room = plan.rooms[index];
    const entry = plan.connections.find((edge) => edge[1].room === index)?.[1];
    const entrance = templateById(room.templateId).doors.find((d) => d.id === entry?.door)?.facing;
    if (!entrance) throw Error('Missing salon entrance');
    const theme = ({ 1: 'music', 2: 'observatory', 3: 'glasshouse' } as const)[salonFloor];
    plan = {
      ...plan,
      rooms: plan.rooms.map((r) => (r === room ? { ...r, salon: { theme, entrance } } : r)),
    };
  }
  return { ...plan, decorationRooms };
}
