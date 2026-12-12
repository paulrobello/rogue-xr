// @vitest-environment node
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { FLOAT_ELEVATOR_VERSION } from '../src/combat/encounter-choice.ts';
import { operateFloatElevator, readFloatElevator } from '../src/rules/float-elevator.ts';
import { FLOAT_TRAVEL_SECONDS } from '../src/world/float-elevator.ts';
import { mountFloorView } from '../src/world/floor-view.ts';

it('keeps the reservoir pointer aligned with the key and shows one settled service state', () => {
  const seed = 'MAPTEST2';
  const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), seed, {
    floorNumber: 1,
    contentVersion: FLOAT_ELEVATOR_VERSION,
  });
  try {
    floor.dressFloatElevator(undefined, seed, false, null);
    const lift = floor.floatElevator;
    if (!lift) throw Error('Expected the reservoir fixture');
    const part = (name: string): THREE.Object3D => {
      const node = lift.object.getObjectByName(`reservoir-${name}`);
      if (!node) throw Error(`Missing ${name}`);
      return node;
    };
    const pointer = part('level-pointer');
    const key = part('brass-fitting');
    const dial = part('take-fitting');
    const display = (): string[] =>
      lift.object.children
        .filter((child) => child.visible && /^reservoir-(status-|fitting-ready)/.test(child.name))
        .map((child) => child.userData.labelText.trim());
    const y = (node: THREE.Object3D): number => node.getWorldPosition(new THREE.Vector3()).y;
    let state = readFloatElevator({});
    expect(display()).toEqual(['Reservoir']);
    for (const action of [
      ...Array.from({ length: lift.target }, () => 'fill' as const),
      'drain',
      'fill',
    ] as const) {
      state = operateFloatElevator(seed, state, action);
      lift.sync(state);
      lift.update(FLOAT_TRAVEL_SECONDS / 2);
      expect(display()).toEqual(['Reservoir']);
      expect(key.position.z).toBe(0);
      expect(y(pointer) - y(part('waterline'))).toBeCloseTo(0.166);
      lift.update(FLOAT_TRAVEL_SECONDS / 2);
      expect(display()).toEqual([
        ['Reservoir', 'Primed', 'Refill', 'Take key'][state.serviceStep ?? 0],
      ]);
    }
    expect(y(pointer)).toBeCloseTo(y(dial));
    expect(key.position.z).toBeGreaterThan(0);
    lift.sync(operateFloatElevator(seed, state, 'take'));
    expect(display()).toEqual(['Key taken']);
    expect(key.visible).toBe(false);
  } finally {
    floor.dispose();
  }
});
