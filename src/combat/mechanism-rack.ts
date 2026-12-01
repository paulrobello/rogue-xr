import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import { getCard, type SliceCard } from '../content/cards.ts';
import type { CombatCard } from '../rules/types.ts';

const WIDTH = 0.216;
const SLOT_X = [-0.238, 0, 0.238] as const;
const PULSE_SECONDS = 0.42;

type Slot = {
  readonly root: THREE.Group;
  readonly lamp: THREE.MeshStandardMaterial;
  readonly label: CanvasLabel | null;
  uid: number | null;
  model: THREE.Object3D | null;
  muzzle: THREE.Object3D | undefined;
  windingKey: THREE.Object3D | undefined;
  pulse: number;
};

function caption(card: SliceCard): string {
  const phase = card.mechanism?.timing === 'end-turn' ? 'Turn end' : 'Turn start';
  const effect = card.mechanism?.effects[0];
  if (effect?.type === 'block') return `${phase} · ${effect.amount} Block`;
  if (effect?.type === 'damage') return `${phase} · ${effect.amount} damage`;
  if (effect?.type === 'apply-status')
    return `${phase} · ${effect.stacks} ${effect.status === 'charge' ? 'Charge' : 'Overheat'}`;
  return phase;
}

export class MechanismRack {
  readonly root = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  private readonly molds = new Map<string, THREE.Group>();
  private readonly slots: Slot[] = [];
  private readonly brass: THREE.MeshStandardMaterial;
  private readonly iron: THREE.MeshStandardMaterial;
  private readonly walnut: THREE.MeshStandardMaterial;
  private readonly jade: THREE.MeshStandardMaterial;
  private readonly blueEnamel: THREE.MeshStandardMaterial;
  private readonly ivory: THREE.MeshStandardMaterial;
  private readonly copper: THREE.MeshStandardMaterial;
  private readonly ember: THREE.MeshStandardMaterial;
  private readonly at = new THREE.Vector3();

  constructor(
    private readonly reduced: boolean,
    environment: THREE.Texture | null,
    labels: boolean,
  ) {
    this.root.name = 'mechanism-rack';
    this.root.visible = false;
    const alloy = (color: number, metalness: number, roughness: number) =>
      this.keep(
        new THREE.MeshStandardMaterial({
          color,
          metalness,
          roughness,
          envMap: environment,
          envMapIntensity: 0.55,
        }),
      );
    this.brass = alloy(0xc49555, 0.68, 0.36);
    this.iron = alloy(0x293039, 0.58, 0.47);
    this.walnut = alloy(0x392519, 0.1, 0.66);
    this.jade = alloy(0x186c65, 0.34, 0.31);
    this.blueEnamel = alloy(0x153d69, 0.4, 0.31);
    this.copper = alloy(0xaf5033, 0.64, 0.45);
    this.ivory = alloy(0xe6d4a4, 0.1, 0.57);
    this.ember = this.keep(
      new THREE.MeshStandardMaterial({
        color: 0xe04a21,
        emissive: 0xcf3710,
        emissiveIntensity: 0.45,
      }),
    );
    this.box(this.root, [0.728, 0.026, 0.108], [0, 0.013, 0], this.walnut);
    this.box(this.root, [0.728, 0.008, 0.014], [0, 0.026, -0.048], this.brass);
    const cradle = this.keep(new THREE.CylinderGeometry(0.067, 0.076, 0.019, 16));
    for (const [index, x] of SLOT_X.entries()) {
      const root = new THREE.Group();
      root.name = `mechanism-slot-${index}`;
      root.position.x = x;
      this.root.add(root);
      const base = new THREE.Mesh(cradle, this.brass);
      base.scale.z = 0.61;
      base.position.y = 0.03;
      root.add(base);
      const lamp = this.keep(
        new THREE.MeshStandardMaterial({
          color: 0x644324,
          emissive: 0xf5b85d,
          emissiveIntensity: 0.05,
        }),
      );
      this.mesh(root, new THREE.SphereGeometry(0.011, 10, 6), [0.087, 0.034, 0.033], lamp);
      let label: CanvasLabel | null = null;
      if (labels && typeof document !== 'undefined') {
        try {
          label = this.keep(new CanvasLabel(540, 200, WIDTH, false));
          label.mesh.name = 'mechanism-nameplate';
          label.mesh.position.set(0, 0.065, 0.075);
          label.mesh.rotation.x = -0.53;
          label.mesh.visible = false;
          root.add(label.mesh);
        } catch {
          // Geometry still identifies each device without a canvas in the renderer.
        }
      }
      this.slots.push({
        root,
        lamp,
        label,
        uid: null,
        model: null,
        muzzle: undefined,
        windingKey: undefined,
        pulse: 0,
      });
    }
  }

  private keep<T extends { dispose(): void }>(resource: T): T {
    this.owned.push(resource);
    return resource;
  }

  private mesh(
    parent: THREE.Group,
    geometry: THREE.BufferGeometry,
    position: readonly [number, number, number],
    material: THREE.Material,
  ): THREE.Mesh {
    const part = new THREE.Mesh(this.keep(geometry), material);
    part.position.fromArray(position);
    parent.add(part);
    return part;
  }

  private box(
    parent: THREE.Group,
    dimensions: readonly [number, number, number],
    position: readonly [number, number, number],
    material: THREE.Material,
  ): THREE.Mesh {
    return this.mesh(parent, new THREE.BoxGeometry(...dimensions), position, material);
  }

  private build(id: string): THREE.Group {
    const root = new THREE.Group();
    root.name = `installed-${id}`;
    const ring = (
      radius: number,
      width: number,
      point: readonly [number, number, number],
      material: THREE.Material,
    ) => this.mesh(root, new THREE.TorusGeometry(radius, width, 8, 20), point, material);
    const drum = (
      radius: number,
      height: number,
      point: readonly [number, number, number],
      material: THREE.Material,
    ) => this.mesh(root, new THREE.CylinderGeometry(radius, radius, height, 18), point, material);
    switch (id) {
      case 'gyro-stabilizer': {
        drum(0.034, 0.033, [0, 0.011, 0], this.iron);
        ring(0.071, 0.006, [0, 0.087, 0], this.brass);
        ring(0.053, 0.005, [0, 0.087, 0], this.copper).rotation.set(0.69, -0.55, 0);
        this.mesh(root, new THREE.SphereGeometry(0.038, 16, 10), [0, 0.087, 0], this.jade);
        break;
      }
      case 'pressure-gauge': {
        this.box(root, [0.101, 0.058, 0.075], [0, 0.022, 0], this.iron);
        drum(0.063, 0.04, [0, 0.077, 0], this.brass).rotation.x = Math.PI / 2;
        drum(0.05, 0.007, [0, 0.077, 0.024], this.ivory).rotation.x = Math.PI / 2;
        ring(0.051, 0.004, [0, 0.077, 0.028], this.brass);
        this.box(root, [0.009, 0.066, 0.006], [0.007, 0.086, 0.031], this.copper).rotation.z =
          -0.83;
        drum(0.017, 0.028, [0.048, 0.139, -0.004], this.copper);
        break;
      }
      case 'clockwork-turret':
        this.buildTurret(root);
        break;
      case 'furnace-heart': {
        for (const side of [-1, 1]) {
          const vessel = this.mesh(
            root,
            new THREE.SphereGeometry(0.052, 16, 10),
            [side * 0.027, 0.068, 0],
            this.copper,
          );
          vessel.scale.set(0.9, 1.2, 0.65);
          ring(0.039, 0.011, [side * 0.044, 0.122, -0.013], this.iron).rotation.y = side * 0.55;
        }
        drum(0.047, 0.029, [0, 0.009, 0], this.iron);
        for (const x of [-0.033, 0, 0.033])
          this.box(root, [0.013, 0.055, 0.009], [x, 0.069, 0.035], this.ember);
        break;
      }
    }
    return root;
  }

  private buildTurret(root: THREE.Group): void {
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    type Point = readonly [number, number, number];
    const add = (material: THREE.Material, geometry: THREE.BufferGeometry, [x, y, z]: Point) => {
      const batch = parts.get(material) ?? [];
      batch.push(geometry.translate(x, y, z));
      parts.set(material, batch);
    };
    const drum = (
      material: THREE.Material,
      top: number,
      bottom: number,
      height: number,
      at: Point,
      axis: 'x' | 'y' | 'z' = 'y',
    ) => {
      const geometry = new THREE.CylinderGeometry(top, bottom, height, 16);
      if (axis === 'x') geometry.rotateZ(-Math.PI / 2);
      if (axis === 'z') geometry.rotateX(-Math.PI / 2);
      add(material, geometry, at);
    };
    const band = (
      material: THREE.Material,
      radius: number,
      tube: number,
      at: Point,
      side = false,
    ) => {
      const geometry = new THREE.TorusGeometry(radius, tube, 6, 20);
      if (side) geometry.rotateY(Math.PI / 2);
      add(material, geometry, at);
    };

    // A shallow mounting plate supports the feet where they overhang the round rack socket.
    add(
      this.iron,
      new THREE.CylinderGeometry(0.083, 0.088, 0.011, 20).scale(1, 1, 0.7),
      [0, 0.005, 0],
    );
    // Each leg overlaps both its foot and the swivel hub.
    for (const [x, z] of [
      [-0.057, 0.036],
      [0.057, 0.036],
      [0, -0.041],
    ]) {
      drum(this.brass, 0.014, 0.018, 0.012, [x, 0.006, z]);
      const foot = new THREE.Vector3(x, 0.009, z);
      const hinge = new THREE.Vector3(x * 0.43, 0.061, z * 0.43);
      const axis = hinge.clone().sub(foot);
      const rotation = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        axis.clone().normalize(),
      );
      const mid = foot.lerp(hinge, 0.5).toArray();
      const leg = new THREE.CylinderGeometry(0.013, 0.012, axis.length() + 0.005, 8);
      add(this.brass, leg.applyQuaternion(rotation), mid);
      const insert = new THREE.BoxGeometry(0.011, axis.length() * 0.65, 0.006);
      const offset = new THREE.Vector3(x, 0, z).normalize().multiplyScalar(0.011);
      add(
        this.blueEnamel,
        insert.applyQuaternion(rotation),
        offset.add(new THREE.Vector3(...mid)).toArray(),
      );
      add(this.brass, new THREE.SphereGeometry(0.015, 12, 8), hinge.toArray());
    }
    drum(this.iron, 0.028, 0.031, 0.027, [0, 0.064, 0]);
    drum(this.brass, 0.034, 0.034, 0.013, [0, 0.08, 0]);
    drum(this.iron, 0.042, 0.042, 0.078, [0, 0.114, 0], 'x');
    for (const side of [-1, 1]) {
      const plate: Point = [side * 0.041, 0.114, 0];
      drum(this.blueEnamel, 0.036, 0.036, 0.007, plate, 'x');
      band(this.brass, 0.035, 0.0035, [side * 0.044, 0.114, 0], true);
      drum(this.brass, 0.018, 0.018, 0.011, [side * 0.049, 0.114, 0], 'x');
      for (let tooth = 0; tooth < 10; tooth++) {
        const angle = (tooth * Math.PI) / 5;
        add(this.brass, new THREE.BoxGeometry(0.007, 0.009, 0.008).rotateX(angle), [
          side * 0.052,
          0.114 + 0.019 * Math.cos(angle),
          0.019 * Math.sin(angle),
        ]);
      }
      drum(this.iron, 0.008, 0.008, 0.005, [side * 0.056, 0.114, 0], 'x');
    }

    // The curved, hollow emitter repeats the card silhouette and anchors to the front collar.
    drum(this.iron, 0.024, 0.024, 0.037, [0, 0.121, -0.04], 'z');
    band(this.brass, 0.024, 0.004, [0, 0.121, -0.051]);
    const bell = new THREE.LatheGeometry(
      [
        [0.019, 0],
        [0.024, 0],
        [0.025, 0.022],
        [0.037, 0.057],
        [0.039, 0.072],
        [0.032, 0.072],
        [0.03, 0.057],
        [0.018, 0.015],
        [0.019, 0],
      ].map(([radius, length]) => new THREE.Vector2(radius, length)),
      20,
    ).rotateX(-Math.PI / 2);
    add(this.brass, bell, [0, 0.121, -0.051]);
    band(this.copper, 0.027, 0.003, [0, 0.121, -0.081]);
    band(this.brass, 0.037, 0.0035, [0, 0.121, -0.123]);
    drum(this.iron, 0.018, 0.018, 0.006, [0, 0.121, -0.073], 'z');
    const muzzle = new THREE.Object3D();
    muzzle.name = 'turret-muzzle';
    muzzle.position.set(0, 0.121, -0.127);
    root.add(muzzle);

    drum(this.brass, 0.01, 0.01, 0.039, [0, 0.114, 0.052], 'z');
    const windingKey = new THREE.Group();
    windingKey.name = 'turret-winding-key';
    windingKey.position.set(0, 0.114, 0.071);
    for (const height of [-0.011, 0.011])
      this.mesh(
        windingKey,
        new THREE.TorusGeometry(0.01, 0.003, 6, 20),
        [0, height, 0],
        this.brass,
      );
    root.add(windingKey);
    add(
      this.brass,
      new THREE.TorusGeometry(0.023, 0.004, 6, 16, Math.PI).rotateY(Math.PI / 2),
      [0, 0.154, 0],
    );
    for (const z of [-0.023, 0.023])
      add(this.brass, new THREE.BoxGeometry(0.014, 0.01, 0.015), [0, 0.153, z]);

    for (const [material, geometries] of parts) {
      const merged = mergeGeometries(geometries);
      for (const geometry of geometries) geometry.dispose();
      this.mesh(root, merged, [0, 0, 0], material);
    }
  }

  sync(cards: readonly CombatCard[], available: boolean): void {
    this.root.visible = available || cards.length > 0;
    this.slots.forEach((slot, index) => {
      const entry = cards[index];
      if (slot.uid === (entry?.uid ?? null)) return;
      slot.model?.removeFromParent();
      slot.model = null;
      slot.muzzle = undefined;
      slot.windingKey = undefined;
      slot.uid = entry?.uid ?? null;
      slot.root.userData.cardId = entry?.def.id;
      slot.pulse = 0;
      slot.lamp.emissiveIntensity = entry ? 0.34 : 0.05;
      if (slot.label) slot.label.mesh.visible = Boolean(entry);
      if (!entry) return;
      const id = entry.def.id.replace(/\+$/, '');
      let mold = this.molds.get(id);
      if (!mold) {
        mold = this.build(id);
        this.molds.set(id, mold);
      }
      slot.model = mold.clone(true);
      slot.muzzle = slot.model.getObjectByName('turret-muzzle');
      slot.windingKey = slot.model.getObjectByName('turret-winding-key');
      slot.model.position.y = 0.04;
      slot.root.add(slot.model);
      const card = getCard(entry.def.id);
      slot.label?.draw((ctx, width, height) => {
        ctx.fillStyle = '#182425';
        ctx.fillRect(0, 0, width, height);
        ctx.strokeStyle = '#ab8649';
        ctx.lineWidth = 8;
        ctx.strokeRect(4, 4, width - 8, height - 8);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffead0';
        ctx.font = 'bold 52px Georgia';
        ctx.fillText(card.name, width / 2, 83, width - 26);
        ctx.fillStyle = '#e8d2aa';
        ctx.font = '42px system-ui';
        ctx.fillText(caption(card), width / 2, 151, width - 24);
      });
    });
  }

  fire(uid: number): THREE.Vector3 | null {
    const slot = this.slots.find((entry) => entry.uid === uid);
    if (!slot) return null;
    slot.pulse = PULSE_SECONDS;
    slot.lamp.emissiveIntensity = 2.6;
    return (
      slot.muzzle?.getWorldPosition(this.at) ?? slot.root.localToWorld(this.at.set(0, 0.13, 0))
    );
  }

  update(dt: number): void {
    for (const slot of this.slots) {
      if (slot.pulse <= 0) continue;
      slot.pulse = Math.max(0, slot.pulse - dt);
      const power = slot.pulse / PULSE_SECONDS;
      slot.lamp.emissiveIntensity = 0.34 + 2.26 * power;
      if (this.reduced) continue;
      if (slot.windingKey) slot.windingKey.rotation.z = (1 - power * power) * Math.PI * 2;
      else if (slot.model) slot.model.rotation.z = 0.065 * Math.sin(power * 15) * power;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const item of this.owned) item.dispose();
  }
}
