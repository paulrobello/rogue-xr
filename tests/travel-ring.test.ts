import * as THREE from 'three';
import { expect, it } from 'vitest';
import { applyDeadzone, Locomotion } from '../src/xr/locomotion.ts';
import { TravelRing } from '../src/xr/travel-ring.ts';

function fixture(side: 'left' | 'right' = 'left') {
  const ring = new TravelRing(side);
  const wrist = new THREE.Group();
  // IWER's thumb axis is wrist local +X on the left and -X on the right.
  wrist.rotation.z = side === 'left' ? Math.PI / 2 : -Math.PI / 2;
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
  const { hand, ring, index, wrist } = fixture();
  index.position.z = -0.015;
  ring.sample(hand, 'stick', 0, 0);
  expect(ring.active).toBe(false);
  index.position.z = -0.1;
  wrist.position.z = -0.09;
  expect(ring.sample(hand, 'stick', 0, 0)).toEqual([0, 0]);
  ring.reset();
  ring.sample(hand, 'stick', 0, 0);
  expect(ring.active).toBe(false);
});
it('reaches full forward speed at 15 degrees without changing neutral, reverse or strafe', () => {
  const { hand, ring, wrist } = fixture();
  const move = (degrees: number) => {
    wrist.rotation.set(-THREE.MathUtils.degToRad(degrees), 0, Math.PI / 2);
    return applyDeadzone(...ring.sample(hand, 'tilt', 0, 0))[1];
  };
  expect(move(4)).toBe(0);
  expect(move(10)).toBeGreaterThan(0.5);
  expect(move(15)).toBeCloseTo(1);
  expect(move(30)).toBeCloseTo(1);
  expect(move(-15)).toBeCloseTo(applyDeadzone(0, -2 * Math.sin(Math.PI / 12))[1]);
  wrist.rotation.set(0, 0, Math.PI / 2 - Math.PI / 12);
  expect(ring.sample(hand, 'tilt', 0, 0)[0]).toBeCloseTo(2 * Math.sin(Math.PI / 12));
  wrist.rotation.set(Math.PI, 0, 0);
  expect(ring.sample(hand, 'tilt', 0, 0)).toEqual([0, 0]);
  expect(ring.sample(hand, 'miniature', 0, 0)).toEqual([0, 0]);
});
it.each(['tilt', 'stick', 'miniature'] as const)(
  'turns in both directions by rolling the thumb-up right hand in %s',
  (mode) => {
    const { hand, ring, wrist } = fixture('right');
    expect(ring.sample(hand, mode, 0, 0, 'smooth')).toEqual([0, 0]);
    for (const sign of [-1, 1]) {
      wrist.rotation.z = -Math.PI / 2 - (sign * Math.PI) / 6;
      const [turn, forward] = ring.sample(hand, mode, 0, 0, 'smooth');
      expect(turn).toBeCloseTo(sign);
      expect(forward).toBe(0);
    }
    wrist.rotation.set(-Math.PI / 6, 0, 0);
    expect(ring.sample(hand, mode, 0, 0, 'smooth')).toEqual([0, 0]);
    wrist.position.x = 0.09;
    expect(ring.sample(hand, mode, 0, 0, 'smooth')[0]).toBeCloseTo(1);
  },
);
it.each(['stick', 'tilt', 'miniature'] as const)(
  'allows only one snap per right pinch in %s',
  (mode) => {
    const { hand, ring, wrist, middle } = fixture('right');
    const turn = (x: number) => {
      wrist.position.x = x;
      return ring.sample(hand, mode, 0, 0, 'snap')[0];
    };
    expect(turn(0)).toBe(0);
    expect(turn(0.02)).toBeLessThan(0.7);
    expect(turn(0.04)).toBeCloseTo(1);
    expect(turn(0.09)).toBe(0);
    expect(turn(0)).toBe(0);
    expect(turn(-0.09)).toBe(0);
    middle.position.x = 0.06;
    expect(turn(0)).toBe(0);
    middle.position.x = 0.015;
    expect(turn(0)).toBe(0);
    expect(turn(-0.04)).toBeCloseTo(-1);
  },
);
it.each([-1, 1])('snaps on a small right wrist roll with relaxed fingers (%i)', (sign) => {
  const { ring, hand, index, middle, wrist } = fixture('right');
  index.position.z = -0.027;
  middle.position.x = 0.031;
  ring.sample(hand, 'miniature', 0, 0);
  expect(ring.active).toBe(false);
  middle.position.x = 0.024;
  const roll = (angle: number) => {
    wrist.rotation.z = -Math.PI / 2 - sign * THREE.MathUtils.degToRad(angle);
    return ring.sample(hand, 'miniature', 0, 0)[0];
  };
  expect(roll(0)).toBe(0);
  expect(ring.active).toBe(true);
  expect(Math.abs(roll(8))).toBeLessThan(0.7);
  expect(roll(12)).toBe(sign);
  expect(roll(0)).toBe(0);
  expect(roll(-15)).toBe(0);
});
it('keeps a closer index pinch from activating a right snap', () => {
  const { ring, hand, index, wrist } = fixture('right');
  index.position.z = -0.014;
  wrist.rotation.z = -Math.PI / 2 - 0.35;
  expect(ring.sample(hand, 'stick', 0, 0)).toEqual([0, 0]);
  expect(ring.active).toBe(false);
});
it('always sends horizontal turn only on the right, even with a forward push', () => {
  const { hand, ring, wrist } = fixture('right');
  ring.sample(hand, 'miniature', 0, 0);
  wrist.position.set(0.09, 0, -0.1);
  const [turn, forward] = ring.sample(hand, 'miniature', 0, 0);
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
