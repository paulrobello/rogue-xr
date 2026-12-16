import * as THREE from 'three';
import { PALETTE } from '../palette.ts';
import type { HandMovement, TurnMode } from '../persist/db.ts';
import { DEFAULT_DEADZONE, type Vec2 } from './locomotion.ts';

type Side = 'left' | 'right';
const FULL_FORWARD_TILT = 2 * Math.sin(THREE.MathUtils.degToRad(15));
// With the existing roll and slide gains this is 11.5 degrees or 36 mm.
const HAND_SNAP_TRIGGER = 0.4;
const idle: Vec2 = [0, 0];
const axis = new THREE.Vector3(0, 0, 1);
const up = new THREE.Vector3(0, 1, 0);

export class TravelRing {
  readonly root = new THREE.Group();
  private readonly gem = new THREE.MeshBasicMaterial({ toneMapped: false });
  private readonly seal = new THREE.Group();
  private readonly center = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly thumb = new THREE.Vector3();
  private readonly inverse = new THREE.Quaternion();
  private armed = false;
  private snapped = false;
  active = false;

  constructor(private readonly side: Side) {
    this.root.name = `travel-ring-${side}`;
    this.root.visible = false;
    const brass = new THREE.MeshStandardMaterial({
      color: PALETTE.brass,
      metalness: 0.62,
      roughness: 0.28,
      emissive: PALETTE.brassDark,
      emissiveIntensity: 0.45,
    });
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0023, 8, 28), brass);
    const inlay = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0008, 6, 28), this.gem);
    const stone = new THREE.Mesh(new THREE.OctahedronGeometry(0.006), this.gem);
    stone.position.y = 0.014;
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.0055, 0.0013, 6, 8), brass);
    bezel.position.y = 0.014;
    bezel.rotation.x = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.001, 6, 32), this.gem);
    const glyph = new THREE.Mesh(new THREE.RingGeometry(0.006, 0.009, 4), this.gem);
    const ticks = new THREE.Mesh(new THREE.RingGeometry(0.016, 0.018, 8), brass);
    this.seal.add(rim, glyph, ticks);
    this.root.add(band, inlay, bezel, stone, this.seal);
  }

  reset(): void {
    this.active = this.armed = this.root.visible = false;
  }

  // Joint positions are rig-local so walking and turning never displace a held stick.
  sample(
    hand: THREE.XRHandSpace | null,
    mode: HandMovement,
    headYaw: number,
    offset: number,
    turnMode: TurnMode = 'snap',
  ): Vec2 {
    const j = hand?.joints;
    const thumb = j?.['thumb-tip'];
    const middle = j?.['middle-finger-tip'];
    const index = j?.['index-finger-tip'];
    const base = j?.['middle-finger-phalanx-proximal'];
    const next = j?.['middle-finger-phalanx-intermediate'];
    const wrist = j?.wrist;
    if (
      !thumb?.visible ||
      !middle?.visible ||
      !index?.visible ||
      !base?.visible ||
      !next?.visible ||
      !wrist?.visible
    ) {
      this.reset();
      return idle;
    }
    this.root.visible = true;
    this.root.position.lerpVectors(base.position, next.position, 0.4);
    this.root.position.x += offset;
    this.direction.subVectors(next.position, base.position).normalize();
    this.root.quaternion.setFromUnitVectors(axis, this.direction);
    this.normal.copy(up).applyQuaternion(wrist.quaternion);
    this.thumb.set(this.side === 'left' ? 1 : -1, 0, 0).applyQuaternion(wrist.quaternion);
    const local = this.direction
      .copy(this.normal)
      .applyQuaternion(this.inverse.copy(this.root.quaternion).invert());
    this.root.rotateZ(Math.atan2(-local.x, local.y));

    const gap = middle.position.distanceTo(thumb.position);
    const snap = this.side === 'right' && turnMode === 'snap';
    const indexGap = index.position.distanceTo(thumb.position);
    // A curled index can be close to the thumb during a middle-finger pinch.
    const indexPinch = snap ? indexGap < 0.022 && indexGap <= gap + 0.002 : indexGap < 0.029;
    const pinchDistance = snap ? Math.min(0.026, indexGap - 0.002) : 0.022;
    if (gap > 0.035) {
      this.active = false;
      this.armed = true;
    } else if (indexPinch) {
      this.active = this.armed = false;
    } else if (this.armed && gap < pinchDistance) {
      this.snapped = false;
      this.center.copy(wrist.position);
      this.armed = false;
      this.active = true;
    }
    this.gem.color.set(
      this.active
        ? this.side === 'left'
          ? '#63fff1'
          : '#ffce55'
        : this.side === 'left'
          ? '#197a80'
          : PALETTE.ruby,
    );
    this.seal.visible = this.active;
    if (!this.active) return idle;
    // The band disappears behind the knuckle when the middle finger curls.
    this.inverse.copy(this.root.quaternion).invert();
    this.seal.position.subVectors(base.position, this.root.position);
    this.seal.position.x += offset;
    this.seal.position.addScaledVector(up, 0.052).applyQuaternion(this.inverse);
    this.seal.quaternion.setFromAxisAngle(up, headYaw).premultiply(this.inverse);
    this.seal.rotateX(-Math.PI / 8);
    const v = this.direction;
    if (this.side === 'right' || mode === 'stick') {
      v.subVectors(wrist.position, this.center).multiplyScalar(1 / 0.09);
    } else if (mode === 'tilt') {
      if (this.thumb.y < 0.5) return idle;
      v.copy(this.thumb).multiplyScalar(2);
    } else return idle;
    v.applyAxisAngle(up, -headYaw);
    if (this.side === 'left') {
      const forward = -v.z;
      if (mode !== 'tilt' || forward <= DEFAULT_DEADZONE) return [v.x, forward];
      // Keep the same resting angle before scaling the smaller forward range.
      const amount = THREE.MathUtils.inverseLerp(DEFAULT_DEADZONE, FULL_FORWARD_TILT, forward);
      return [v.x, THREE.MathUtils.lerp(DEFAULT_DEADZONE, 1, Math.min(1, amount))];
    }
    if (this.snapped) return idle;
    let turn = v.x;
    if (this.thumb.y >= 0.5) {
      const roll = this.thumb.applyAxisAngle(up, -headYaw).x * 2;
      // A wrist roll can also shift the hand. Do not add the two turn signals.
      if (Math.abs(roll) > Math.max(DEFAULT_DEADZONE, Math.abs(turn))) turn = roll;
    }
    if (!snap) return [turn, 0];
    if (Math.abs(turn) < HAND_SNAP_TRIGGER) return idle;
    this.snapped = true;
    return [Math.sign(turn), 0];
  }
}
