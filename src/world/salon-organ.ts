import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import { ORGAN_KEYS, type OrganNote, organSequence } from '../rules/salon-organ.ts';
import type { SalonMusicBook } from './salon-music-book.ts';

type OrganPick = { readonly note: OrganNote; readonly distance: number };
const PITCH = 0.145;
const KEY_SECONDS = 0.19;

export class SalonOrgan {
  readonly object = new THREE.Group();
  private readonly keys: THREE.Mesh[] = [];
  private readonly keyGeometry = new THREE.BoxGeometry(PITCH - 0.006, 0.048, 0.2);
  private readonly travel = new Float32Array(ORGAN_KEYS.length);
  private readonly ray = new THREE.Raycaster();
  private readonly local = new THREE.Vector3();
  private readonly numbers?: CanvasLabel;
  private readonly sequence: readonly OrganNote[];
  private progress = 0;
  private missed = false;

  constructor(
    readonly room: number,
    organ: THREE.Object3D,
    seed: string,
    readonly musicBook: SalonMusicBook,
    private readonly ivory: THREE.Material | THREE.Material[],
    private readonly pressed: THREE.Material | THREE.Material[],
  ) {
    this.sequence = organSequence(seed);
    this.object.name = 'salon-organ-puzzle';
    organ.add(this.object);
    for (const note of ORGAN_KEYS) {
      const key = new THREE.Mesh(this.keyGeometry, this.ivory);
      key.position.set((note - 3) * PITCH, 0.983, 0.508);
      key.name = `salon-organ-key-${note}`;
      this.object.add(key);
      this.keys.push(key);
    }
    if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d'))
      return;
    this.numbers = new CanvasLabel(1540, 148, PITCH * 7, false);
    this.numbers.mesh.name = 'salon-key-numbers';
    this.numbers.mesh.position.set(0, 0.9, 0.641);
    this.numbers.mesh.rotation.x = -0.28;
    this.object.add(this.numbers.mesh);
    this.drawScore();
  }

  private drawScore(): void {
    this.numbers?.draw((ctx, w, h) => {
      ctx.fillStyle = '#301b12';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fada8c';
      ctx.fillRect(0, 0, w, 4);
      ctx.fillRect(0, h - 4, w, 4);
      ctx.textAlign = 'center';
      ctx.font = 'bold 66px Georgia, serif';
      for (const note of ORGAN_KEYS) ctx.fillText(String(note + 1), ((note + 0.5) * w) / 7, 68);
      ctx.font = 'bold 42px Georgia, serif';
      ctx.fillStyle = '#fae7bf';
      const status =
        this.progress === this.sequence.length
          ? 'Bravo!  ·  Free play'
          : this.missed
            ? 'Try again  ·  See the music book by the harp'
            : this.progress
              ? `Salon Air  ·  ${this.progress} of ${this.sequence.length} notes`
              : 'Salon Air  ·  Find the music book by the harp';
      ctx.fillText(status, w / 2, 123, w - 56);
    });
  }

  sync(progress: number, missed = false): void {
    if (this.progress === progress && this.missed === missed) return;
    this.progress = progress;
    this.missed = missed;
    this.drawScore();
  }

  press(note: OrganNote): THREE.Vector3 {
    const key = this.keys[note];
    this.travel[note] = KEY_SECONDS;
    key.material = this.pressed;
    return key.getWorldPosition(new THREE.Vector3());
  }

  update(dt: number): void {
    for (const note of ORGAN_KEYS) {
      if (this.travel[note] <= 0) continue;
      const remaining = Math.max(0, this.travel[note] - dt);
      this.travel[note] = remaining;
      const key = this.keys[note];
      key.position.y = 0.983 - 0.015 * Math.min(1, remaining / 0.09);
      if (!remaining) key.material = this.ivory;
    }
  }

  pick(origin: THREE.Vector3, direction: THREE.Vector3): OrganPick | null {
    this.ray.set(origin, direction);
    this.ray.far = 3.8;
    const hit = this.ray.intersectObjects(this.keys, false)[0];
    if (!hit) return null;
    const note = ORGAN_KEYS.find((n) => this.keys[n] === hit.object);
    return note === undefined ? null : { note, distance: hit.distance };
  }

  near(point: THREE.Vector3, reach: number): OrganPick | null {
    const p = this.object.worldToLocal(this.local.copy(point));
    const note = ORGAN_KEYS[Math.round(p.x / PITCH) + 3];
    if (note === undefined) return null;
    const key = this.keys[note].position;
    const distance = Math.hypot(p.y - key.y, Math.max(0, Math.abs(p.z - key.z) - 0.1));
    return distance <= reach ? { note, distance } : null;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.numbers?.dispose();
    this.musicBook.dispose();
    this.keyGeometry.dispose();
  }
}
