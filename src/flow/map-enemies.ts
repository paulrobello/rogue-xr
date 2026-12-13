import * as THREE from 'three';
import type { FloorPlan, WorldRoom } from '../floor/generate.ts';
import type { MapPoint } from './logbook-map.ts';

export interface EnemyMapMarker {
  readonly id: string;
  readonly room: number;
  readonly position: MapPoint;
}

/** Away from the active floor only the encounter sockets and clear records are available. */
export function archivedEnemyMarkers(input: {
  readonly plan: FloorPlan;
  readonly rooms: readonly WorldRoom[];
  readonly reachedRooms: readonly number[];
  readonly clearedEncounters: readonly string[];
  readonly armoryAwakened: boolean;
}): readonly EnemyMapMarker[] {
  const reached = new Set(input.reachedRooms);
  const cleared = new Set(input.clearedEncounters);
  return input.plan.rooms.flatMap((placed) => {
    if (!reached.has(placed.index) || cleared.has(String(placed.index))) return [];
    if (input.plan.armoryAlcove?.room === placed.index && !input.armoryAwakened) return [];
    const room = input.rooms[placed.index];
    return (placed.encounter?.socketIds ?? []).flatMap((socketId) => {
      const socket = room?.template.enemySockets.find(({ id }) => id === socketId);
      if (!socket) return [];
      return [
        {
          id: `enemy:${placed.index}/${socketId}`,
          room: placed.index,
          position: [
            socket.position[0] + placed.position[0],
            socket.position[2] + placed.position[1],
          ],
        },
      ];
    });
  });
}

export function activeEnemyMarkers(input: {
  readonly enemies: ReadonlyMap<number, readonly THREE.Object3D[]>;
  readonly reachedRooms: readonly number[];
  readonly clearedEncounters: readonly string[];
  readonly armoryRoom?: number;
  readonly armoryAwakened: boolean;
  readonly patrol?: THREE.Object3D | null;
  readonly patrolDefeated: boolean;
  readonly defeatedIds?: ReadonlySet<string>;
}): readonly EnemyMapMarker[] {
  const reached = new Set(input.reachedRooms);
  const cleared = new Set(input.clearedEncounters);
  const markers: EnemyMapMarker[] = [];
  const position = new THREE.Vector3();
  const add = (body: THREE.Object3D, room: number) => {
    if (!reached.has(room) || !body.parent || input.defeatedIds?.has(body.uuid)) return;
    body.getWorldPosition(position);
    markers.push({ id: body.uuid, room, position: [position.x, position.z] });
  };
  for (const [room, bodies] of input.enemies) {
    if (cleared.has(String(room))) continue;
    if (room === input.armoryRoom && !input.armoryAwakened) continue;
    for (const body of bodies) add(body, room);
  }
  const patrolRoom = input.patrol?.userData?.room;
  if (input.patrol && !input.patrolDefeated && input.patrol.parent && patrolRoom !== undefined)
    add(input.patrol, patrolRoom);
  return markers;
}
