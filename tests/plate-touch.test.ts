// @vitest-environment node
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SIGIL_TEMPLATES, type SigilId } from '../src/sigil/index.ts';
import { makePlatePose, type PlatePose, SigilPlate } from '../src/sigil-plate/index.ts';

const pose = makePlatePose({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, 0.22);
const worldPoint = (plate: PlatePose, x: number, y: number, depth = 0): THREE.Vector3 =>
  new THREE.Vector3(
    plate.center.x + plate.right.x * x + plate.up.x * y + plate.normal.x * depth,
    plate.center.y + plate.right.y * x + plate.up.y * y + plate.normal.y * depth,
    plate.center.z + plate.right.z * x + plate.up.z * y + plate.normal.z * depth,
  );

function traceTemplate(plate: SigilPlate, id: SigilId): void {
  for (const stroke of SIGIL_TEMPLATES[id].strokes) {
    for (const point of stroke) {
      const x = (point.x - 0.5) * 0.22 * 2 * 0.8;
      const y = (point.y - 0.5) * 0.22 * 2 * 0.8;
      expect(plate.touchTrace(worldPoint(pose, x, y))).toBe(true);
    }
    expect(plate.touchTrace(null)).toBe(false);
  }
}

describe('SigilPlate fingertip touch tracing', () => {
  it('starts and ends strokes on contact and tolerates a tight depth/edge hysteresis', () => {
    const plate = new SigilPlate();
    plate.show('bolt', pose);

    expect(plate.touchTrace(worldPoint(pose, 0, 0))).toBe(true);
    expect(plate.phase).toBe('drawing');
    // Beyond the enter depth, but within the leave depth, remains the same contact.
    expect(plate.touchTrace(worldPoint(pose, 0.04, 0, 0.02))).toBe(true);
    expect(plate.phase).toBe('drawing');
    expect(plate.touchTrace(worldPoint(pose, 0.04, 0, 0.04))).toBe(false);
    expect(plate.phase).toBe('ready');
    expect(plate.strokes).toHaveLength(1);

    expect(plate.touchTrace(worldPoint(pose, 0.08, 0))).toBe(true);
    expect(plate.strokes).toHaveLength(2);
    plate.hide();
    plate.dispose();
  });

  it('does not bridge a lift and permits explicit finish after the fingertip lifts', () => {
    const plate = new SigilPlate();
    plate.show('bolt', pose);
    traceTemplate(plate, 'bolt');

    expect(plate.phase).toBe('ready');
    expect(plate.finish()).not.toBeNull();
    expect(plate.phase).toBe('done');
    expect(plate.touchTrace(worldPoint(pose, 0, 0))).toBe(false);
    plate.dispose();
  });

  it('resets contact when the visible plate is hidden', () => {
    const plate = new SigilPlate();
    plate.show('anchor', pose);
    expect(plate.touchTrace(worldPoint(pose, 0, 0))).toBe(true);
    plate.hide();
    plate.show('anchor', pose);
    expect(plate.touchTrace(null)).toBe(false);
    expect(plate.phase).toBe('ready');
    expect(plate.strokes).toHaveLength(0);
    plate.dispose();
  });
});
