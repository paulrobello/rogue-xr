import * as THREE from 'three';
import { expect, it } from 'vitest';
import { PalmRoom } from '../src/xr/palm-room.ts';

const WALKABLE = [{ min: [-1, -1] as const, max: [1, 1] as const }];

it('renders a stable palm-mounted miniature and selects once on a deliberate approach', () => {
  const room = new PalmRoom();
  const anchor = new THREE.Vector3(0, 0.2, 0);
  const eye = new THREE.Vector3(0, 0.8, 0);
  const far = new THREE.Vector3(0, 0.2 + 0.055 + 0.059, 0);
  const near = new THREE.Vector3(0, 0.2 + 0.055 + 0.004, 0);
  const before = room.root.children.length;
  const valid = () => true;

  expect(room.update(anchor, eye, 0, far, WALKABLE, [], valid)).toBeNull();
  expect(room.root.visible).toBe(true);
  expect(room.update(anchor, eye, 0, near, WALKABLE, [], valid)).toEqual([0, 0]);
  expect(room.update(anchor, eye, 0, near, WALKABLE, [], valid)).toBeNull();
  expect(room.root.children.length).toBe(before);
});

it('requires a fresh approach and rejects invalid landings', () => {
  const room = new PalmRoom();
  const anchor = new THREE.Vector3();
  const eye = new THREE.Vector3(0, 1, -1);
  const far = new THREE.Vector3(0, 0.085, 0);
  const near = new THREE.Vector3(0, 0.059, 0);

  expect(room.update(anchor, eye, 0, near, WALKABLE, [], () => true)).toBeNull();
  expect(room.update(anchor, eye, 0, far, WALKABLE, [], () => true)).toBeNull();
  expect(room.update(anchor, eye, 0, near, WALKABLE, [], () => false)).toBeNull();
  room.hide();
  expect(room.root.visible).toBe(false);
  expect(room.update(anchor, eye, 0, near, WALKABLE, [], () => true)).toBeNull();
});
