import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import type { LogbookEntry } from '../rules/logbook.ts';
import { organSequence, SALON_MUSIC_BOOK_LOGBOOK_CLUE } from '../rules/salon-organ.ts';

type Finish = THREE.Material | THREE.Material[];

export class SalonMusicBook {
  readonly object = new THREE.Group();
  readonly entry: LogbookEntry;
  private readonly book = new THREE.Group();
  private readonly ray = new THREE.Raycaster();
  private readonly pages?: CanvasLabel;
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(stage: THREE.Object3D, seed: string, wood: Finish, brass: Finish, ivory: Finish) {
    const phrase = organSequence(seed);
    this.entry = {
      id: SALON_MUSIC_BOOK_LOGBOOK_CLUE,
      title: 'Salon Air',
      body: `Play the keys in this order. ${phrase.map((n) => n + 1).join(' · ')}`,
      origin: 'Lower Works · Music Salon · score by the harp',
    };
    this.object.name = 'salon-music-book';
    this.object.position.set(-1.38, 0, -0.64);
    this.object.rotation.y = 0.33;
    stage.add(this.object);
    const part = (parent: THREE.Group, geo: THREE.BufferGeometry, finish: Finish, y: number) => {
      const mesh = new THREE.Mesh(geo, finish);
      this.geometries.push(geo);
      mesh.position.y = y;
      parent.add(mesh);
      return mesh;
    };
    part(this.object, new THREE.CylinderGeometry(0.225, 0.265, 0.07, 12), wood, 0.035);
    part(this.object, new THREE.CylinderGeometry(0.211, 0.23, 0.035, 12), brass, 0.087);
    part(this.object, new THREE.CylinderGeometry(0.055, 0.087, 0.86, 12), wood, 0.53);
    for (const y of [0.15, 0.83, 0.89])
      part(this.object, new THREE.CylinderGeometry(0.095, 0.095, 0.031, 12), brass, y);
    part(this.object, new THREE.CylinderGeometry(0.092, 0.066, 0.11, 12), wood, 0.916);
    const rest = part(this.object, new THREE.BoxGeometry(0.49, 0.09, 0.22), wood, 0.997);
    rest.rotation.x = 0.69;
    this.book.position.y = 1.05;
    this.book.rotation.x = 0.69;
    this.object.add(this.book);
    const cover = part(this.book, new THREE.BoxGeometry(0.691, 0.039, 0.413), wood, 0);
    cover.name = 'salon-music-book-cover';
    const ledge = part(this.book, new THREE.BoxGeometry(0.7, 0.067, 0.022), brass, 0.018);
    ledge.position.z = 0.21;
    for (const side of [-1, 1]) {
      const leaf = part(this.book, new THREE.BoxGeometry(0.312, 0.033, 0.373), ivory, 0.037);
      leaf.position.x = side * 0.161;
    }
    part(this.book, new THREE.BoxGeometry(0.013, 0.037, 0.38), brass, 0.035);
    if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d'))
      return;
    const pages = new CanvasLabel(1080, 620, 0.63, false);
    this.pages = pages;
    pages.mesh.name = 'salon-music-book-pages';
    pages.mesh.position.y = 0.056;
    pages.mesh.rotation.x = -Math.PI / 2;
    this.book.add(pages.mesh);
    pages.draw((ctx, w, h) => {
      const paper = ctx.createLinearGradient(0, 0, w, 0);
      for (const [at, color] of [
        [0, '#ddba7d'],
        [0.05, '#faeac5'],
        [0.46, '#f3dfb6'],
        [0.5, '#986738'],
        [0.54, '#f3dfb6'],
        [0.95, '#faeac5'],
        [1, '#ddba7d'],
      ] as const)
        paper.addColorStop(at, color);
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      for (const x of [0, w / 2]) {
        ctx.strokeStyle = '#916135';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 25, 23, w / 2 - 50, h - 46);
        ctx.fillStyle = '#642b1d';
        ctx.font = 'italic bold 61px Georgia, serif';
        ctx.fillText(x ? 'For the organ' : 'Salon Air', x + w / 4, 123, w / 2 - 100);
        ctx.fillStyle = '#5e4531';
        for (let l = 0; l < 5; l++) ctx.fillRect(x + 57, 220 + l * 28, w / 2 - 114, 3);
        ctx.font = 'italic 32px Georgia, serif';
        ctx.fillText(x ? 'II' : 'I', x + w / 4, 555);
      }
      for (const [i, n] of phrase.entries()) {
        const x = 167 + (i % 2) * 206 + (Math.floor(i / 2) * w) / 2,
          y = 360 - n * 14;
        ctx.fillStyle = '#332014';
        if (!n) ctx.fillRect(x - 40, y, 80, 3);
        ctx.beginPath();
        ctx.ellipse(x, y, 23, 15, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x + 17, y - 93, 6, 93);
        ctx.font = 'bold 88px Georgia, serif';
        ctx.fillText(String(n + 1), x, 482);
      }
    });
  }

  pick(origin: THREE.Vector3, direction: THREE.Vector3): number | null {
    this.ray.set(origin, direction);
    this.ray.far = 4;
    return this.ray.intersectObject(this.book, true)[0]?.distance ?? null;
  }

  near(point: THREE.Vector3, reach: number): boolean {
    const p = this.book.worldToLocal(point.clone());
    return (
      Math.hypot(Math.max(0, Math.abs(p.x) - 0.34), p.y - 0.04, Math.max(0, Math.abs(p.z) - 0.2)) <=
      reach
    );
  }

  dispose(): void {
    this.object.removeFromParent();
    this.pages?.dispose();
    for (const geo of this.geometries) geo.dispose();
  }
}
