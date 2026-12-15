import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Locomotion } from '../src/xr/locomotion.ts';
import { TravelRing } from '../src/xr/travel-ring.ts';

function fixture(side: 'left' | 'right' = 'left') {
  const ring = new TravelRing(side);
  const wrist = new THREE.Group();
  const thumb = new THREE.Group();
  const middle = new THREE.Group();
  const index = new THREE.Group();
  index.position.z = -0.1;
  middle.position.x = 0.08;
  const hand = {
    joints: {
      wrist,
      'thumb-tip': thumb,
      'middle-finger-tip': middle,
      'index-finger-tip': index,
      'middle-finger-phalanx-proximal': new THREE.Group(),
      'middle-finger-phalanx-intermediate': new THREE.Group(),
      'index-finger-phalanx-proximal': new THREE.Group(),
    },
  } as unknown as THREE.XRHandSpace;
  ring.sample(hand, 'stick', 0, 0);
  middle.position.x = 0.018;
  return { hand, ring, wrist, index, middle };
}
it('uses a fresh pinch origin, holds through jitter and disarms on release or pose loss', () => {
  const { hand, ring, wrist, middle } = fixture();
  expect(ring.sample(hand, 'stick', 0, 0)[1]).toBeCloseTo(0);
  wrist.position.z = -0.09;
  middle.position.x = 0.027;
  expect(ring.sample(hand, 'stick', 0, 0)[1]).toBeCloseTo(1);
  middle.visible = false;
  expect(ring.sample(hand, 'stick', 0, 0)).toEqual([0, 0]);
  expect(ring.root.visible).toBe(false);
  middle.visible = true;
  middle.position.x = 0.015;
  ring.sample(hand, 'stick', 0, 0);
  expect(ring.active).toBe(false);
  middle.position.x = 0.05;
  ring.sample(hand, 'stick', 0, 0);
  middle.position.x = 0.01;
  ring.sample(hand, 'stick', 0, 0);
  expect(ring.active).toBe(true);
  middle.position.x = 0.05;
  ring.sample(hand, 'stick', 0, 0);
  expect(ring.active).toBe(false);
});
it('keeps index pinches out of travel and requires release after menus', () => {
  const { hand, ring, index } = fixture();
  index.position.z = -0.015;
  ring.sample(hand, 'point', 0, 0);
  expect(ring.active).toBe(false);
  index.position.z = -0.1;
  expect(ring.sample(hand, 'point', 0, 0)).toEqual([0, 0]);
  ring.reset();
  expect(ring.sample(hand, 'point', 0, 0)).toEqual([0, 0]);
});
it('moves along the pointed finger and the tilt of a downward facing palm', () => {
  const { hand, ring, wrist } = fixture();
  expect(ring.sample(hand, 'point', 0, 0)[1]).toBeCloseTo(1);
  expect(ring.sample(hand, 'point', -Math.PI / 2, 0)[0]).toBeCloseTo(-1);
  wrist.rotation.x = -Math.PI / 6;
  expect(ring.sample(hand, 'tilt', 0, 0)[1]).toBeCloseTo(1);
  wrist.rotation.x = Math.PI;
  expect(ring.sample(hand, 'tilt', 0, 0)).toEqual([0, 0]);
  expect(ring.sample(hand, 'miniature', 0, 0)).toEqual([0, 0]);
});
it('turns in both directions from right palm roll alone, with no forward input', () => {
  const { hand, ring, wrist } = fixture('right');
  expect(ring.sample(hand, 'tilt', 0, 0)).toEqual([0, 0]);
  for (const sign of [-1, 1]) {
    wrist.rotation.z = (-sign * Math.PI) / 6;
    const [turn, forward] = ring.sample(hand, 'tilt', 0, 0);
    expect(turn).toBeCloseTo(sign);
    expect(forward).toBe(0);
  }
  wrist.rotation.set(-Math.PI / 6, 0, 0);
  expect(ring.sample(hand, 'tilt', 0, 0)).toEqual([0, 0]);
  wrist.position.x = 0.09;
  expect(ring.sample(hand, 'tilt', 0, 0)[0]).toBeCloseTo(1);
});
it('always sends horizontal turn only on the right, even with a forward push', () => {
  const { hand, ring, wrist } = fixture('right');
  ring.sample(hand, 'point', 0, 0);
  wrist.position.set(0.09, 0, -0.1);
  const [turn, forward] = ring.sample(hand, 'point', 0, 0);
  expect(turn).toBeCloseTo(1);
  expect(forward).toBe(0);
});
it('rejects miniature travel through walls, beyond range or off floor and lands on steps', () => {
  const rig = new THREE.Group();
  const loco = new Locomotion(rig, new THREE.Group());
  const eye = new THREE.Vector3(0.2, 1.6, 0);
  loco.setWorld(
    [{ min: [-1, 0, -1], max: [1, 3, -0.9] }],
    [{ min: [-12, -4], max: [12, 4] }],
    0,
    (x) => (x > 2 ? 0.3 : null),
  );
  for (const [x, z] of [
    [0, -2],
    [11, 0],
    [1, 5],
    [0, -1],
  ] as const) {
    loco.jumpFromMiniature(eye, [x, z]);
    expect(rig.position.toArray()).toEqual([0, 0, 0]);
  }
  loco.jumpFromMiniature(eye, [3, 0]);
  expect(rig.position.toArray()).toEqual([2.8, 0.3, 0]);
  expect(loco.vignetteStrength).toBeGreaterThan(0);
});
