import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import { ORGAN_KEYS, type OrganNote, organSequence } from '../rules/salon-organ.ts';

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
  private readonly score?: CanvasLabel;
  private readonly numbers?: CanvasLabel;
  private readonly sequence: readonly OrganNote[];
  private progress = 0;
  private missed = false;

  constructor(
    readonly room: number,
    organ: THREE.Object3D,
    seed: string,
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
    this.score = new CanvasLabel(960, 452, 0.64, false);
    this.score.mesh.name = 'salon-organ-sheet-music';
    this.score.mesh.position.set(0, 1.255, 0.311);
    this.score.mesh.rotation.x = -0.1;
    this.numbers = new CanvasLabel(1540, 74, PITCH * 7, false);
    this.numbers.mesh.position.set(0, 0.963, 0.611);
    this.numbers.mesh.rotation.x = -0.24;
    this.numbers.draw((ctx, w, h) => {
      ctx.fillStyle = '#442417';
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.font = 'bold 56px Georgia, serif';
      ctx.fillStyle = '#ffdf90';
      for (const note of ORGAN_KEYS) ctx.fillText(String(note + 1), ((note + 0.5) * w) / 7, 55);
    });
    this.object.add(this.score.mesh, this.numbers.mesh);
    this.drawScore();
  }

  private drawScore(): void {
    this.score?.draw((ctx, w, h) => {
      const paper = ctx.createLinearGradient(0, 0, w, 0);
      for (const [x, color] of [
        [0, '#d4ad73'],
        [0.05, '#f6e4bc'],
        [0.46, '#f5deb1'],
        [0.5, '#b78a55'],
        [0.54, '#efd8a6'],
        [0.95, '#f9e6bc'],
        [1, '#d4ad73'],
      ] as const)
        paper.addColorStop(x, color);
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#845730';
      ctx.lineWidth = 3;
      const solved = this.progress === this.sequence.length;
      for (const x of [0, w / 2]) {
        ctx.strokeRect(x + 22, 22, w / 2 - 44, h - 44);
        ctx.fillStyle = '#64351c';
        ctx.font = 'bold 50px Georgia, serif';
        ctx.fillText(
          x === 0 ? 'Salon Air' : solved ? 'Bravo!' : this.missed ? 'Try again' : 'Play in order',
          x + w / 4,
          91,
        );
        for (let i = 0; i < 5; i++) ctx.fillRect(x + 54, 145 + i * 22, w / 2 - 108, 3);
      }
      for (const [i, note] of this.sequence.entries()) {
        const x = 149 + (i % 2) * 182 + (Math.floor(i / 2) * w) / 2;
        const y = 256 - note * 11;
        ctx.fillStyle = i < this.progress ? '#116453' : '#361e11';
        if (note === 0) ctx.fillRect(x - 42, y, 84, 3);
        ctx.beginPath();
        ctx.ellipse(x, y, 22, 14, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x + 17, y - 87, 5, 87);
        ctx.font = 'bold 88px Georgia, serif';
        ctx.fillText(String(note + 1), x, 371);
        if (i < this.progress) ctx.fillRect(x - 40, 389, 80, 8);
      }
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
    this.score?.dispose();
    this.numbers?.dispose();
    this.keyGeometry.dispose();
  }
}
