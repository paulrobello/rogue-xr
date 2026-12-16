import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import { PALETTE } from '../palette.ts';

/** A note or instrument plate with the writing on its outward (+Z) face. */
export class ClockInscription {
  readonly object: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private readonly label?: CanvasLabel;
  private readonly extras: { dispose(): void }[] = [];
  private readonly face = new THREE.Group();

  constructor(
    name: string,
    width: number,
    title: string,
    line1: string,
    line2: string,
    finish: 'enamel' | 'instrument' | 'paper' = 'enamel',
  ) {
    const paper = finish === 'paper';
    const height = paper ? Math.min(0.32, width / 3.7 + 0.035) : width / 3.7;
    if (paper) width = Math.min(0.53, width);
    const depth = paper ? 0.006 : 0.024;
    this.object = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshStandardMaterial(
        paper
          ? { color: 0xe0c38d, roughness: 0.92 }
          : { color: 0x765938, metalness: 0.52, roughness: 0.52 },
      ),
    );
    this.object.name = name;
    this.face.position.z = depth / 2;
    this.object.add(this.face);
    this.object.userData.labelText = [title, line1, line2].join('\n');
    if (paper) {
      const pin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.009, 0.014, 12),
        new THREE.MeshStandardMaterial({ color: 0xb0833f, metalness: 0.48, roughness: 0.36 }),
      );
      pin.name = 'clue-pin';
      pin.position.set(0, height / 2 - 0.017, 0.006);
      pin.rotation.x = Math.PI / 2;
      this.face.add(pin);
      this.extras.push(pin.geometry, pin.material);
      const fold = new THREE.Mesh(
        new THREE.ShapeGeometry(
          new THREE.Shape().setFromPoints([
            new THREE.Vector2(-width / 2, -height / 2),
            new THREE.Vector2(-width / 2 + 0.043, -height / 2),
            new THREE.Vector2(-width / 2, -height / 2 + 0.043),
          ]),
        ),
        new THREE.MeshStandardMaterial({ color: 0xb38b56, roughness: 0.96 }),
      );
      fold.name = 'clue-folded-corner';
      fold.position.z = 0.003;
      this.face.add(fold);
      this.extras.push(fold.geometry, fold.material);
    }
    if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d'))
      return;
    const label = new CanvasLabel(962, Math.round((962 * height) / width), width, false);
    label.draw((ctx, w, h) => {
      const instrument = finish === 'instrument';
      if (paper) {
        const grain = ctx.createLinearGradient(0, 0, w, h);
        grain.addColorStop(0, '#dec18a');
        grain.addColorStop(0.47, '#fbebc8');
        grain.addColorStop(0.51, '#e6cca0');
        grain.addColorStop(0.54, '#f7e7c5');
        grain.addColorStop(1, '#d8b474');
        ctx.fillStyle = grain;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#722e1b';
        ctx.font = 'italic bold 66px Georgia, serif';
        ctx.fillText(title, 65, h * 0.31, w - 130);
        ctx.fillRect(65, h * 0.38, w - 130, 3);
        ctx.fillStyle = '#342319';
        ctx.font = 'bold 53px Georgia, serif';
        ctx.fillText(line1, 64, h * 0.61, w - 128);
        ctx.font = '50px Georgia, serif';
        ctx.fillText(line2, 64, h * 0.82, w - 128);
        return;
      }
      ctx.fillStyle = instrument ? PALETTE.brassDark : '#ad8955';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = instrument ? PALETTE.warmBlack : '#213530';
      ctx.fillRect(6, 6, w - 12, h - 12);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (instrument) {
        ctx.strokeStyle = PALETTE.brass;
        ctx.lineWidth = 3;
        ctx.strokeRect(16, 16, w - 32, h - 32);
        ctx.fillStyle = PALETTE.brass;
        for (const x of [33, w - 33]) {
          ctx.beginPath();
          ctx.arc(x, h / 2, 8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.fillStyle = instrument ? PALETTE.brass : '#eed6a3';
      if (instrument && !line1 && !line2) {
        ctx.font = 'bold 105px Georgia, serif';
        ctx.fillText(title, w / 2, h / 2, w - 112);
        return;
      }
      ctx.font = 'bold 60px Georgia, serif';
      ctx.fillText(title, w / 2, instrument && !line2 ? 76 : 53, w - 50);
      ctx.fillStyle = instrument ? PALETTE.parchment : '#faf3dc';
      ctx.font = '54px system-ui, sans-serif';
      ctx.fillText(line1, w / 2, instrument && !line2 ? 169 : 134, instrument ? w - 84 : w - 44);
      ctx.fillText(line2, w / 2, 202, w - 44);
    });
    label.mesh.position.z = 0.001;
    this.face.add(label.mesh);
    this.label = label;
  }

  /** Wall relief changes only the backing, never the pin, fold or ink clearance. */
  setBackingDepth(depth: number): void {
    this.object.scale.z = depth / this.object.geometry.parameters.depth;
    this.face.scale.z = 1 / this.object.scale.z;
  }

  dispose(): void {
    this.label?.dispose();
    for (const extra of this.extras) extra.dispose();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
