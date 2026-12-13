import * as THREE from 'three';
import type { Box, Rect } from '../content/rooms.ts';
import { PALETTE } from '../palette.ts';
import { DEFAULT_TELEPORT, type Vec2 } from './locomotion.ts';

const RANGE = DEFAULT_TELEPORT.maxRange;
const SCALE = 0.12 / RANGE;
const unit = new THREE.BoxGeometry();
const normals = unit.getAttribute('normal');
const shades = new THREE.BufferAttribute(new Float32Array(normals.count * 3), 3);
for (let i = 0; i < normals.count; i++) {
  const shade = normals.getY(i) > 0 ? 1 : Math.abs(normals.getX(i)) > 0 ? 0.42 : 0.65;
  shades.setXYZ(i, shade, shade, shade);
}
unit.setAttribute('color', shades);
const ink = (color: string) => new THREE.MeshBasicMaterial({ color, toneMapped: false });

/** World-aligned miniature centered on the player, clipped to a palm-sized square. */
export class PalmRoom {
  readonly root = new THREE.Group();
  private readonly marker = new THREE.Mesh(
    new THREE.ConeGeometry(0.005, 0.014, 5),
    ink(PALETTE.candle),
  );
  private readonly cursor = new THREE.Mesh(
    new THREE.TorusGeometry(0.007, 0.0015, 6, 20),
    ink(PALETTE.parchment),
  );
  private readonly tip = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private tiles = new THREE.InstancedMesh(
    unit,
    new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    64,
  );
  private armed = false;

  constructor() {
    this.root.name = 'palm-room';
    this.marker.name = 'palm-room-player-marker';
    this.marker.position.y = 0.01;
    this.cursor.rotation.x = -Math.PI / 2;
    this.root.add(this.marker, this.cursor, this.tiles);
    this.hide();
  }
  hide(): void {
    this.root.visible = false;
    this.armed = false;
  }
  update(
    anchor: THREE.Vector3,
    eye: THREE.Vector3,
    yaw: number,
    tip: THREE.Vector3 | null,
    walkable: readonly Rect[],
    boxes: readonly Box[],
    valid: (x: number, z: number) => boolean,
  ): Vec2 | null {
    this.root.position.copy(anchor);
    this.root.position.y += 0.055;
    this.root.visible = true;
    this.marker.rotation.set(-Math.PI / 2, -THREE.MathUtils.degToRad(yaw), 0, 'YXZ');
    this.paint(eye, walkable, boxes);
    this.cursor.visible = false;
    if (!tip) {
      this.armed = false;
      return null;
    }
    const { x, y, z } = this.tip.subVectors(tip, this.root.position);
    if (y > 0.025) this.armed = true;
    const point: Vec2 = [eye.x + x / SCALE, eye.z + z / SCALE];
    const hovering = Math.abs(x) <= 0.12 && Math.abs(z) <= 0.12 && y < 0.11 && y > -0.02;
    const allowed = hovering && valid(...point);
    if (hovering) {
      this.cursor.visible = true;
      this.cursor.position.set(x, 0.006, z);
      this.cursor.material.color.set(allowed ? '#71fff0' : '#ff6050');
    }
    if (!this.armed || y > 0.009) return null;
    this.armed = false;
    return allowed ? point : null;
  }
  private paint(eye: THREE.Vector3, walkable: readonly Rect[], boxes: readonly Box[]): void {
    const capacity = walkable.length + boxes.length;
    if (capacity > this.tiles.instanceMatrix.count) {
      this.root.remove(this.tiles);
      this.tiles.dispose();
      this.tiles = new THREE.InstancedMesh(unit, this.tiles.material, capacity * 2);
      this.root.add(this.tiles);
    }
    const tiles = this.tiles;
    tiles.frustumCulled = false;
    tiles.count = 0;
    const add = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      height: number,
      color: THREE.Color,
    ) => {
      const left = Math.max(x0 - eye.x, -RANGE),
        right = Math.min(x1 - eye.x, RANGE);
      const top = Math.max(z0 - eye.z, -RANGE),
        bottom = Math.min(z1 - eye.z, RANGE);
      if (left >= right || top >= bottom) return;
      this.matrix.makeScale((right - left) * SCALE, height, (bottom - top) * SCALE);
      this.matrix.setPosition(
        ((left + right) * SCALE) / 2,
        height / 2 - 0.003,
        ((top + bottom) * SCALE) / 2,
      );
      tiles.setMatrixAt(tiles.count, this.matrix);
      tiles.setColorAt(tiles.count++, color);
    };
    for (const { min, max } of walkable) add(min[0], min[1], max[0], max[1], 0.003, floor);
    for (const { min, max } of boxes) {
      if (min[1] > 2.1 || max[1] <= 0) continue;
      add(
        min[0],
        min[2],
        max[0],
        max[2],
        Math.min(0.021, 0.003 + max[1] * SCALE),
        max[1] > 1.6 ? wall : fixture,
      );
    }
    tiles.instanceMatrix.needsUpdate = true;
    if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
  }
}
const floor = new THREE.Color('#17625e');
const wall = new THREE.Color(PALETTE.brass);
const fixture = new THREE.Color(PALETTE.brassDark);
