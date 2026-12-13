import type * as THREE from 'three';

const MOVEMENT_THRESHOLD = 6;
type Point = readonly [number, number];

/** Tracks a hand's map gesture, keeping small pinch jitter available as a tap. */
export function createHandMapDrag() {
  let activeSource: THREE.Object3D | null = null;
  let lastPoint: Point | null = null;
  let hasMoved = false;

  return {
    start(source: THREE.Object3D, point: Point): void {
      activeSource = source;
      lastPoint = point;
      hasMoved = false;
    },
    get source(): THREE.Object3D | null {
      return activeSource;
    },
    move(point: Point): Point | null {
      if (!activeSource || !lastPoint) return null;
      const delta: Point = [point[0] - lastPoint[0], point[1] - lastPoint[1]];
      if (!hasMoved && Math.hypot(delta[0], delta[1]) < MOVEMENT_THRESHOLD) return null;
      hasMoved = true;
      lastPoint = point;
      return delta;
    },
    get moved(): boolean {
      return hasMoved;
    },
    reset(): void {
      activeSource = null;
      lastPoint = null;
      hasMoved = false;
    },
  };
}
