import * as THREE from 'three';
import { expect, it } from 'vitest';
import { generateFloor, worldRooms } from '../src/floor/generate.ts';
import { activeEnemyMarkers, archivedEnemyMarkers } from '../src/flow/map-enemies.ts';

it('tracks each live enemy only after room entry, including during its death animation', () => {
  const root = new THREE.Group();
  root.position.set(10, 0, -1);
  const a = new THREE.Group(),
    b = new THREE.Group(),
    armor = new THREE.Group(),
    patrol = new THREE.Group();
  root.add(a, b, armor, patrol);
  b.position.set(1, 0, 4);
  patrol.userData.room = 1;
  const input = {
    enemies: new Map([
      [1, [a, b]],
      [2, [armor]],
    ]),
    reachedRooms: [1],
    clearedEncounters: [],
    armoryRoom: 2,
    armoryAwakened: false,
    patrolDefeated: false,
  };
  expect(activeEnemyMarkers({ ...input, reachedRooms: [0], patrol })).toEqual([]);
  expect(activeEnemyMarkers(input)).toHaveLength(2);
  expect(activeEnemyMarkers({ ...input, defeatedIds: new Set([a.uuid]) })).toEqual([
    { id: b.uuid, room: 1, position: [11, 3] },
  ]);
  a.removeFromParent();
  expect(activeEnemyMarkers(input)).toHaveLength(1);
  const cleared = { ...input, clearedEncounters: ['1'], reachedRooms: [1, 2], patrol };
  expect(activeEnemyMarkers(cleared).map((m) => m.id)).toEqual([patrol.uuid]);
  expect(
    activeEnemyMarkers({ ...cleared, patrolDefeated: true, armoryAwakened: true }).map((m) => m.id),
  ).toEqual([armor.uuid]);
});

it('keeps reached uncleared encounters on archived maps at rotated socket positions', () => {
  const plan = generateFloor('DNGS80EC');
  const rooms = worldRooms(plan);
  const room = 2;
  expect(plan.rooms[room].turns).toBe(2);
  const input = { plan, rooms, reachedRooms: [room], clearedEncounters: [], armoryAwakened: false };
  const markers = archivedEnemyMarkers(input);
  expect(markers.map((m) => m.position)).toEqual([
    [2, -7.5],
    [0, -8],
  ]);
  expect(archivedEnemyMarkers({ ...input, clearedEncounters: [String(room)] })).toEqual([]);
});
