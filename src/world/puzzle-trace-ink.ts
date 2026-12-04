import * as THREE from 'three';
import type { Point } from '../sigil/types.ts';
import { MAX_TRACE_POINTS, TraceBuilder } from '../sigil-plate/projection.ts';

export function writeSegment(
  attr: THREE.BufferAttribute,
  at: number,
  a: Point,
  b: Point,
  halfWidth: number,
): void {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const scale = halfWidth / Math.hypot(dx, dy);
  const x = -dy * scale,
    y = dx * scale;
  attr.setXYZ(at, a.x + x, a.y + y, 0);
  attr.setXYZ(at + 1, a.x - x, a.y - y, 0);
  attr.setXYZ(at + 2, b.x + x, b.y + y, 0);
  attr.setXYZ(at + 3, b.x + x, b.y + y, 0);
  attr.setXYZ(at + 4, a.x - x, a.y - y, 0);
  attr.setXYZ(at + 5, b.x - x, b.y - y, 0);
}

export function ribbon(capacity: number): THREE.BufferGeometry {
  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 18), 3));
  mesh.setDrawRange(0, 0);
  return mesh;
}

export class PuzzleTraceInk {
  private readonly geometry = ribbon(MAX_TRACE_POINTS);
  private readonly material = new THREE.MeshBasicMaterial({ color: 0xffcf75, toneMapped: false });
  readonly mesh = new THREE.Mesh(this.geometry, this.material);
  private readonly capture = new TraceBuilder();
  private last: Point | null = null;
  private segments = 0;

  constructor() {
    this.mesh.frustumCulled = false;
  }

  get drawing(): boolean {
    return this.capture.isDrawing;
  }

  begin(): void {
    this.cancel();
    this.material.color.setHex(0xffcf75);
    this.capture.beginStroke();
  }

  sample(point: Point | null): void {
    if (!this.capture.add(point)) {
      if (!point) this.last = null;
      return;
    }
    if (point && this.last) {
      const attr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
      writeSegment(attr, this.segments++ * 6, this.last, point, 0.007);
      attr.needsUpdate = true;
      this.geometry.setDrawRange(0, this.segments * 6);
    }
    this.last = point;
  }

  finish(): readonly Point[] {
    this.capture.endStroke();
    return this.capture.strokes.length === 1 ? this.capture.strokes[0] : [];
  }

  cancel(): void {
    this.capture.clear();
    this.last = null;
    this.segments = 0;
    this.geometry.setDrawRange(0, 0);
  }

  color(hex: number): void {
    this.material.color.setHex(hex);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
