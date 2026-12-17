import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from '../palette.ts';
import {
  PENDULUM_PERIODS,
  type PendulumDetent,
  type PendulumGalleryState,
  pendulumAngle,
  pendulumTarget,
  pendulumTrialSeconds,
  pendulumWeightTarget,
  readPendulumGallery,
} from '../rules/pendulum-gallery.ts';
import { ClockInscription } from './clock-inscription.ts';
import { DOOR_HEIGHT, type FloorWorld } from './floor-world.ts';
import type { InteriorPlacement } from './interior-furnishings.ts';
import type { PbrSet } from './materials.ts';
import { findPuzzleMount } from './puzzle-placement.ts';

type Layout = NonNullable<FloorWorld['plan']['pendulumGallery']>;
type Action = 'adjust' | 'release' | 'weight-0' | 'weight-1' | 'weight-2';
export type PendulumPick = { readonly action: Action; readonly distance: number };
type TrialResult = 'ignored' | 'wrong' | 'wrong-weight' | 'matched' | 'opened';
type Feedback = 'ready' | 'running' | 'wrong' | 'wrong-weight' | 'matched' | 'latched' | 'opened';
interface Arm {
  readonly pivot: THREE.Object3D;
  readonly rod: THREE.Object3D;
  readonly bob: THREE.Object3D;
  readonly rodLength: number;
}

const FACING = { N: 0, E: -Math.PI / 2, S: Math.PI, W: Math.PI / 2 } as const;
const RELEASE_POS = [0.53, 0.66, 0.2] as const;
const ADJUST_POS = [-0.53, 0.66, 0.2] as const;
const DOOR_SECONDS = 1.12;
const CATCH_SECONDS = 0.13;
const BOB_SCALES = [0.76, 1, 1.24] as const;

function setLength(arm: Arm, detent: PendulumDetent): void {
  const length = [0.154, 0.184, 0.222][detent];
  arm.rod.position.y = -length / 2;
  arm.rod.scale.y = length / arm.rodLength;
  arm.bob.position.y = -length;
}

function crossings(detent: PendulumDetent, time: number): number {
  return Math.floor((time / PENDULUM_PERIODS[detent]) * 2 + 0.5);
}

export class PendulumGallery {
  readonly station = new THREE.Group();
  readonly gate = new THREE.Group();
  readonly reference: THREE.Object3D;
  readonly adjustable: THREE.Object3D;

  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly labels: ClockInscription[] = [];
  private readonly walnut = new THREE.MeshStandardMaterial({ color: 0x5c3f31, roughness: 0.68 });
  private readonly brass = new THREE.MeshStandardMaterial({
    color: 0xb68f4e,
    metalness: 0.64,
    roughness: 0.48,
  });
  private readonly steel = new THREE.MeshStandardMaterial({
    color: 0x444d50,
    metalness: 0.55,
    roughness: 0.62,
  });
  private readonly glass = new THREE.MeshStandardMaterial({
    color: 0x66938f,
    transparent: true,
    opacity: 0.24,
    roughness: 0.22,
    metalness: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  private readonly controlDark = new THREE.MeshStandardMaterial({
    color: 0x293733,
    roughness: 0.62,
  });
  private readonly gears: THREE.Object3D[] = [];
  private readonly dial = new THREE.Group();
  private readonly weights = new THREE.Group();
  private readonly weightRims: THREE.Mesh[] = [];
  private readonly selectedBrass = new THREE.MeshBasicMaterial({
    color: PALETTE.candle,
    toneMapped: false,
  });
  private readonly dialNeedle = new THREE.Group();
  private readonly lengthIndicator = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd166, toneMapped: false }),
  );
  private readonly phaseIndicator = new THREE.Mesh(
    new THREE.TorusGeometry(0.126, 0.012, 6, 24),
    new THREE.MeshBasicMaterial({ color: 0x5be0c2, transparent: true, opacity: 0.95 }),
  );
  private readonly release = new THREE.Group();
  private readonly doorLeft = new THREE.Group();
  private readonly doorRight = new THREE.Group();
  private readonly latch = new THREE.Group();
  private readonly a: Arm;
  private readonly b: Arm;
  private readonly signs: Record<Feedback, THREE.Object3D>;
  private readonly ray = new THREE.Ray();
  private readonly box = new THREE.Box3();
  private readonly hit = new THREE.Vector3();
  private readonly blocker = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly target: PendulumDetent;
  private readonly weightTarget: 0 | 1 | 2;
  private state: PendulumGalleryState;
  private removeCollider: (() => void) | undefined;
  private trial: number | null = null;
  private doorTime = 0;

  static mount(
    world: FloorWorld,
    art: THREE.Object3D | undefined,
    seed: string,
    reducedMotion: boolean,
    result: () => TrialResult,
    tick: (at: THREE.Vector3) => void,
    props: readonly InteriorPlacement[] = [],
  ): PendulumGallery | null {
    const layout = world.plan.pendulumGallery;
    if (!layout) return null;
    const site = findPuzzleMount(
      world,
      [layout.source.room],
      props,
      'pendulum-gallery-station',
      0.79,
      0.74,
      1.92,
    );
    const door = world.rooms[layout.source.room]?.doors.find((d) => d.id === layout.source.door);
    if (!site || !door) return null;
    const puzzle = new PendulumGallery(world, layout, art, seed, reducedMotion, result, tick);
    puzzle.station.position.copy(site.wallSurface).setY(0);
    puzzle.station.rotation.y = site.yaw;
    puzzle.station.translateZ(0.11);
    world.roomGroups[layout.source.room].add(puzzle.station);
    const bounds = puzzle.box.setFromObject(puzzle.station);
    puzzle.removeCollider = world.addFixtureCollider(layout.source.room, {
      min: bounds.min.toArray(),
      max: bounds.max.toArray(),
    });
    puzzle.buildGate(door);
    puzzle.sync(puzzle.state, true);
    return puzzle;
  }

  private constructor(
    private readonly world: FloorWorld,
    private readonly layout: Layout,
    art: THREE.Object3D | undefined,
    seed: string,
    private readonly reducedMotion: boolean,
    private readonly finishTrial: () => TrialResult,
    private readonly tick: (at: THREE.Vector3) => void,
  ) {
    this.target = pendulumTarget(seed);
    this.weightTarget = pendulumWeightTarget(seed);
    this.state = readPendulumGallery({ seed });
    this.station.name = 'pendulum-gallery-station';
    this.gate.name = 'pendulum-gallery-gate';
    this.release.name = 'pendulum-test-release';
    this.dial.name = 'pendulum-adjustment';
    this.dialNeedle.name = 'pendulum-setting-needle';
    this.lengthIndicator.name = 'pendulum-length-detent-indicator';
    this.phaseIndicator.name = 'pendulum-phase-indicator';
    this.doorLeft.name = 'pendulum-leaf-left';
    this.doorRight.name = 'pendulum-leaf-right';
    this.latch.name = 'pendulum-rendezvous-latch';

    const pair = art?.getObjectByName('dual_pendulum')?.clone(true);
    const left = pair?.getObjectByName('pendulum_left_pivot');
    const right = pair?.getObjectByName('pendulum_right_pivot');
    this.a = this.buildArm(left, -0.105, 0.22);
    this.b = this.buildArm(right, 0.105, 0.15);
    this.a.bob.scale.setScalar(BOB_SCALES[this.weightTarget]);
    this.b.bob.visible = false;
    this.reference = this.a.pivot;
    this.reference.name = 'pendulum-reference';
    this.adjustable = this.b.pivot;
    this.adjustable.name = 'pendulum-adjustable';
    const bearings = new THREE.Group();
    bearings.name = 'pendulum-bearings';
    bearings.position.set(0, 0.77, 0.19);
    bearings.scale.setScalar(2.52);
    bearings.add(this.reference, this.adjustable);
    const rail = pair?.getObjectByName('rail');
    if (rail) bearings.add(rail);
    else this.boxPart(bearings, [0.32, 0.035, 0.035], [0, 0.31, 0], this.brass);
    this.station.add(bearings);
    this.buildCase(art);
    this.engrave('pendulum-reference-label', 'Reference', 0.35, [-0.265, 1.638, 0.229]);
    this.engrave('pendulum-adjustable-label', 'Adjustable', 0.35, [0.265, 1.638, 0.229]);
    this.buildControls(art);
    this.signs = {
      ready: this.sign(
        this.station,
        1.35,
        1.87,
        'Pendulum Rendezvous',
        'Fit a weight to match the reference.',
        'Set the length, then pull Test.',
      ),
      running: this.sign(
        this.station,
        1.35,
        1.87,
        'Pendulum Rendezvous',
        'Watch the two centre crossings.',
        '',
      ),
      wrong: this.sign(
        this.station,
        1.35,
        1.87,
        'The crossings drifted',
        'Change the dial and test again.',
        '',
      ),
      'wrong-weight': this.sign(
        this.station,
        1.35,
        1.87,
        'The bob weight is wrong',
        'Choose another size, then test again.',
        '',
      ),
      opened: this.sign(
        this.station,
        1.35,
        1.87,
        'Crossings aligned',
        'The gallery doors are released.',
        '',
      ),
      matched: this.sign(
        this.station,
        1.35,
        1.87,
        'Length matched',
        'Turn the glowing dial to latch the phase.',
        '',
      ),
      latched: this.sign(
        this.station,
        1.35,
        1.87,
        'Phase latched',
        'Pull Test to open the doors.',
        '',
      ),
    };
    for (const [state, sign] of Object.entries(this.signs)) sign.name = `pendulum-caption-${state}`;
  }

  private mesh(
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    at: readonly [number, number, number],
  ): THREE.Mesh {
    this.geometries.add(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.fromArray(at);
    parent.add(mesh);
    return mesh;
  }

  private boxPart(
    parent: THREE.Object3D,
    size: readonly [number, number, number],
    at: readonly [number, number, number],
    material: THREE.Material = this.brass,
  ): THREE.Mesh {
    return this.mesh(parent, new THREE.BoxGeometry(...size), material, at);
  }

  private disk(
    parent: THREE.Object3D,
    radius: number,
    depth: number,
    at: readonly [number, number, number],
    material: THREE.Material = this.brass,
  ): void {
    this.mesh(
      parent,
      new THREE.CylinderGeometry(radius, radius, depth, 22).rotateX(Math.PI / 2),
      material,
      at,
    );
  }

  private sign(
    parent: THREE.Object3D,
    width: number,
    y: number,
    title: string,
    first: string,
    second: string,
  ): THREE.Object3D {
    const sign = new ClockInscription(
      'pendulum-caption',
      width,
      title,
      first,
      second,
      'instrument',
    );
    sign.object.position.set(0, y, 0.22);
    parent.add(sign.object);
    this.labels.push(sign);
    return sign.object;
  }

  private engrave(
    name: string,
    title: string,
    width: number,
    at: readonly [number, number, number],
  ): void {
    const plate = new ClockInscription(name, width, title, '', '', 'instrument');
    plate.object.position.fromArray(at);
    this.station.add(plate.object);
    this.labels.push(plate);
  }

  private buildArm(authored: THREE.Object3D | undefined, x: number, length: number): Arm {
    const rod = authored?.children.find((n) => n.name.startsWith('rod'));
    const bob = authored?.children.find((n) => n.name.startsWith('bob'));
    if (authored && rod && bob) return { pivot: authored, rod, bob, rodLength: length };
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.3, 0);
    const newRod = this.boxPart(pivot, [0.012, length, 0.016], [0, -length / 2, 0], this.steel);
    const newBob = new THREE.Group();
    newBob.position.y = -length;
    this.disk(newBob, 0.043, 0.036, [0, 0, 0]);
    pivot.add(newBob);
    return { pivot, rod: newRod, bob: newBob, rodLength: length };
  }

  private buildControls(art: THREE.Object3D | undefined): void {
    this.dial.position.fromArray(ADJUST_POS);
    this.disk(this.dial, 0.108, 0.086, [0, 0, -0.009], this.brass);
    this.disk(this.dial, 0.096, 0.012, [0, 0, 0.04], this.controlDark);
    for (const angle of [-0.9, 0, 0.9])
      this.disk(
        this.dial,
        0.01,
        0.006,
        [0.083 * Math.sin(angle), 0.083 * Math.cos(angle), 0.048],
        this.selectedBrass,
      );
    const selector = art?.getObjectByName('pipe_selector');
    const bezel = selector?.getObjectByName('dial_rim')?.clone();
    if (bezel) {
      bezel.rotation.x = Math.PI / 2;
      bezel.position.set(0, 0, 0.043);
      this.dial.add(bezel);
    }
    const pointer = selector?.getObjectByName('pointer')?.clone();
    if (pointer) {
      pointer.rotation.set(Math.PI / 2, 0, Math.PI / 2, 'ZXY');
      pointer.scale.setScalar(0.82);
      pointer.position.set(0, 0, 0.06);
      this.dialNeedle.add(pointer);
    } else {
      this.boxPart(this.dialNeedle, [0.014, 0.071, 0.012], [0, 0.027, 0.063], this.selectedBrass);
    }
    this.disk(this.dialNeedle, 0.013, 0.012, [0, 0, 0.071]);
    this.dial.add(this.dialNeedle);
    this.phaseIndicator.position.z = 0.062;
    this.phaseIndicator.visible = false;
    this.dial.add(this.phaseIndicator);
    this.lengthIndicator.position.set(0, 0.083, 0.066);
    this.dial.add(this.lengthIndicator);
    this.station.add(this.dial);
    this.release.position.fromArray(RELEASE_POS);
    this.disk(this.release, 0.073, 0.069, [0, 0, 0], this.steel);
    this.boxPart(this.release, [0.032, 0.137, 0.032], [0, 0.049, 0.059], this.steel);
    this.mesh(
      this.release,
      new THREE.CylinderGeometry(0.032, 0.032, 0.124, 16).rotateZ(Math.PI / 2),
      this.brass,
      [0, 0.112, 0.069],
    );
    this.disk(this.release, 0.034, 0.023, [0, 0, 0.071], this.brass);
    this.station.add(this.release);
    this.engrave('pendulum-length-label', 'Length / Phase', 0.324, [-0.478, 0.829, 0.098]);
    this.engrave('pendulum-test-label', 'Test', 0.285, [0.496, 0.845, 0.098]);
    this.weights.position.set(0, 0.31, 0.19);
    for (const [i, scale] of BOB_SCALES.entries()) {
      const size = 0.067 * scale;
      const bob = this.a.bob.clone();
      bob.position.set((i - 1) * 0.23, 0, 0);
      if (bob instanceof THREE.Mesh) bob.scale.set(size / 0.045, 0.0235 / 0.017, size / 0.045);
      else bob.scale.setScalar(size / 0.043);
      this.weights.add(bob);
      bob.name = `pendulum-weight-${i}`;
    }
    for (const [i, scale] of BOB_SCALES.entries()) {
      const radius = 0.067 * scale;
      const rim = this.mesh(
        this.weights,
        new THREE.RingGeometry(radius + 0.006, radius + 0.016, 24),
        this.selectedBrass,
        [-0.23 + i * 0.23, 0, 0.029],
      );
      rim.name = `pendulum-weight-fitted-${i}`;
      rim.visible = this.state.weight === i;
      this.weightRims.push(rim);
    }
    this.station.add(this.weights);
  }

  private buildCase(art: THREE.Object3D | undefined): void {
    const trim = new THREE.Group();
    this.boxPart(trim, [1.45, 1.12, 0.2], [0, 1.084, -0.012], this.walnut);
    this.boxPart(trim, [1.35, 0.37, 0.32], [0, 1.87, 0.049], this.walnut);
    this.boxPart(trim, [1.33, 0.42, 0.21], [0, 0.341, -0.005], this.walnut);
    for (const y of [0.526, 1.63]) {
      this.boxPart(trim, [1.51, 0.076, 0.24], [0, y, 0.012], this.steel);
      this.boxPart(trim, [1.55, 0.02, 0.256], [0, y, 0.013], this.brass);
    }
    this.boxPart(trim, [1.38, 0.043, 0.24], [0, 0.142, 0.01], this.brass);
    this.boxPart(trim, [1.42, 0.05, 0.267], [0, 1.671, 0.064], this.brass);
    this.boxPart(trim, [0.92, 0.089, 0.1], [0, 1.642, 0.169], this.steel);
    this.boxPart(trim, [0.76, 0.235, 0.068], [0, 0.31, 0.13], this.controlDark);
    this.boxPart(trim, [0.8, 0.018, 0.074], [0, 0.438, 0.13], this.brass);
    this.boxPart(trim, [0.8, 0.018, 0.074], [0, 0.182, 0.13], this.brass);
    const rack = new THREE.Group();
    rack.name = 'pendulum-timing-rack';
    this.station.add(rack);
    for (const side of [-1, 1]) {
      const x = side * 0.69;
      this.boxPart(trim, [0.068, 1, 0.063], [x, 1.08, 0.113], this.steel);
      this.boxPart(trim, [0.021, 1.04, 0.07], [x, 1.08, 0.119], this.brass);
      for (const y of [0.595, 1.56]) this.disk(trim, 0.034, 0.025, [x, y, 0.16]);
      this.disk(trim, 0.115, 0.083, [side * 0.53, 0.66, 0.128], this.steel);
      this.disk(trim, 0.12, 0.034, [side * 0.53, 0.31, 0.116], this.controlDark);
      const gear = art?.getObjectByName('gear_small')?.clone(true) ?? new THREE.Group();
      gear.name = 'pendulum-timing-gear';
      gear.position.set(side * 0.53, 0.31, 0.134);
      if (gear.children.length) {
        gear.rotation.set(Math.PI / 2, 0, 0, 'ZXY');
        gear.scale.setScalar(0.57);
      } else {
        this.mesh(gear, new THREE.TorusGeometry(0.09, 0.014, 6, 16), this.brass, [0, 0, 0]);
        for (const angle of [0, Math.PI / 3, -Math.PI / 3])
          this.boxPart(gear, [0.019, 0.18, 0.016], [0, 0, 0]).rotation.z = angle;
      }
      rack.add(gear);
      this.gears.push(gear);
      this.disk(trim, 0.023, 0.074, [side * 0.53, 0.31, 0.163]);
    }
    for (const arm of [this.a, this.b]) {
      const x = arm.pivot.position.x * 2.52;
      const y = 0.77 + arm.pivot.position.y * 2.52;
      this.disk(trim, 0.065, 0.15, [x, y, 0.159], this.steel);
      this.disk(trim, 0.049, 0.018, [x, y, 0.241]);
      this.disk(trim, 0.021, 0.014, [x, y, 0.255], this.controlDark);
      this.boxPart(trim, [0.011, 0.64, 0.01], [x, y - 0.332, 0.092]);
      const radius = 0.615;
      const arc = new THREE.RingGeometry(
        radius - 0.007,
        radius + 0.007,
        24,
        1,
        -Math.PI / 2 - 0.385,
        0.77,
      );
      this.mesh(this.station, arc, this.brass, [x, y, 0.098]).name = 'pendulum-sweep-scale';
      for (let i = -6; i <= 6; i++) {
        const angle = (i / 6) * 0.34;
        const r = radius + (i % 3 === 0 ? 0.026 : 0.014);
        this.boxPart(
          trim,
          [i === 0 ? 0.018 : 0.009, (r - radius) * 2, 0.008],
          [x + Math.sin(angle) * r, y - Math.cos(angle) * r, 0.1],
          i % 3 === 0 ? this.selectedBrass : this.brass,
        ).rotation.z = angle;
      }
    }
    // Only the fixed case can share draws. Controls retain their own pick bounds.
    for (const material of [
      this.walnut,
      this.brass,
      this.steel,
      this.controlDark,
      this.selectedBrass,
    ]) {
      const parts: THREE.BufferGeometry[] = [];
      for (const mesh of trim.children) {
        if (!(mesh instanceof THREE.Mesh) || mesh.material !== material) continue;
        mesh.updateMatrix();
        parts.push(mesh.geometry.applyMatrix4(mesh.matrix));
        this.geometries.delete(mesh.geometry);
      }
      this.mesh(this.station, mergeGeometries(parts), material, [0, 0, 0]).name =
        'pendulum-case-trim';
    }
  }

  private buildGate(door: FloorWorld['rooms'][number]['doors'][number]): void {
    this.gate.position.set(door.world[0], 0, door.world[1]);
    this.gate.rotation.y = FACING[door.facing];
    const half = door.width / 2 - 0.035;
    for (const [side, hinge] of [
      [-1, this.doorLeft],
      [1, this.doorRight],
    ] as const) {
      hinge.position.x = side * half;
      const leaf = new THREE.Group();
      leaf.position.x = (-side * half) / 2;
      const frameWidth = half - 0.025;
      this.mesh(leaf, new THREE.PlaneGeometry(frameWidth, DOOR_HEIGHT - 0.18), this.glass, [
        0,
        DOOR_HEIGHT / 2,
        0,
      ]);
      for (const x of [-frameWidth / 2, frameWidth / 2])
        this.boxPart(leaf, [0.052, DOOR_HEIGHT - 0.04, 0.052], [x, DOOR_HEIGHT / 2, 0], this.steel);
      for (const y of [0.065, 0.89, DOOR_HEIGHT - 0.065])
        this.boxPart(leaf, [frameWidth, 0.065, 0.058], [0, y, 0], this.steel);
      this.boxPart(leaf, [0.22, 0.144, 0.073], [0, 1.2, 0]);
      for (const diag of [-1, 1]) {
        const bar = this.boxPart(leaf, [0.39, 0.025, 0.02], [0, 1.62 + diag * 0.09, 0.019]);
        bar.rotation.z = (diag * Math.PI) / 3;
      }
      hinge.add(leaf);
      this.gate.add(hinge);
    }
    this.latch.position.set(0, 1.21, 0.062);
    this.boxPart(this.latch, [0.36, 0.073, 0.066], [0, 0, 0], this.brass);
    this.gate.add(this.latch);
    const plaque = this.sign(
      this.gate,
      0.92,
      DOOR_HEIGHT + 0.18,
      'Rendezvous Gallery',
      'Match the pendulum swings.',
      '',
    );
    plaque.name = 'pendulum-gallery-plaque';
    this.world.roomGroups[this.layout.source.room].attach(this.gate);
  }

  dress(set: PbrSet, environment: THREE.Texture | null): void {
    for (const [material, slot] of [
      [this.walnut, 'walnut'],
      [this.brass, 'brass-polished'],
      [this.steel, 'brass-aged'],
    ] as const) {
      const source = set.materials.get(slot);
      if (!source) continue;
      material.color.setHex(material === this.steel ? 0x8996a2 : 0xffffff);
      material.normalMap = source.normalMap;
      material.normalScale.setScalar(0.38);
      material.roughness = 0.95;
      material.roughnessMap = source.roughnessMap;
      material.map = source.map;
      material.envMap = environment;
      material.envMapIntensity = 0.72;
      material.needsUpdate = true;
    }
  }

  private controls(): readonly (readonly [Action, THREE.Object3D])[] {
    return this.state.open || this.trial !== null || this.world.current !== this.layout.source.room
      ? []
      : [
          ['adjust', this.dial],
          ['weight-0', this.weights.children[0]],
          ['weight-1', this.weights.children[1]],
          ['weight-2', this.weights.children[2]],
          ['release', this.release],
        ];
  }

  pick(origin: THREE.Vector3, direction: THREE.Vector3): PendulumPick | null {
    const controls = this.controls();
    if (!controls.length || this.station.worldToLocal(this.hit.copy(origin)).z <= 0) return null;
    let nearest: PendulumPick | null = null;
    this.ray.set(origin, direction);
    for (const [action, node] of controls) {
      if (!this.ray.intersectBox(this.box.setFromObject(node), this.hit)) continue;
      const distance = this.hit.distanceTo(origin);
      if (distance > 4 || (nearest && nearest.distance <= distance)) continue;
      const blocked = this.world.colliders[this.layout.source.room].some((obstacle) => {
        this.box.min.fromArray(obstacle.min);
        this.box.max.fromArray(obstacle.max);
        return (
          !this.box.containsPoint(this.hit) &&
          this.ray.intersectBox(this.box, this.blocker) &&
          this.blocker.distanceTo(origin) < distance - 0.035
        );
      });
      if (!blocked) nearest = { action, distance };
    }
    return nearest;
  }

  near(point: THREE.Vector3, reach: number): PendulumPick | null {
    const controls = this.controls();
    if (!controls.length || this.station.worldToLocal(this.hit.copy(point)).z <= 0) return null;
    let nearest: PendulumPick | null = null;
    for (const [action, node] of controls) {
      const distance = this.box.setFromObject(node).distanceToPoint(point);
      if (distance <= reach && (!nearest || nearest.distance > distance))
        nearest = { action, distance };
    }
    return nearest;
  }

  private show(status: Feedback): void {
    for (const [key, sign] of Object.entries(this.signs)) sign.visible = key === status;
  }

  private showIdle(): void {
    const { phaseSet, phaseReady } = this.state;
    this.show(phaseSet ? 'latched' : phaseReady ? 'matched' : 'ready');
  }

  private poseArms(elapsed: number | null): void {
    this.reference.rotation.z = elapsed === null ? 0 : pendulumAngle(this.target, elapsed);
    this.adjustable.rotation.z = elapsed === null ? 0 : pendulumAngle(this.state.detent, elapsed);
    if (!this.reducedMotion) {
      this.gears[0].rotation.z = this.reference.rotation.z;
      this.gears[1].rotation.z = this.adjustable.rotation.z;
    }
  }

  sync(state: PendulumGalleryState, immediate = false): void {
    if (this.state.detent !== state.detent || immediate) {
      setLength(this.a, this.target);
      setLength(this.b, state.detent);
      this.poseArms(null);
    }
    this.state = state;
    this.lengthIndicator.position.set(
      -0.083 * Math.sin(0.9 * (1 - state.detent)),
      0.083 * Math.cos(0.9 * (1 - state.detent)),
      0.066,
    );
    this.phaseIndicator.visible =
      !state.open && (state.phaseReady === true || state.phaseSet === true);
    this.phaseIndicator.material.color.setHex(state.phaseSet ? 0x7dff9b : 0x5be0c2);
    // The phase latch advances without changing the matched rod length.
    this.dialNeedle.rotation.z = state.phaseSet ? Math.PI : 0.9 * (1 - state.detent);
    this.lengthIndicator.visible = !state.phaseSet;
    const fittedWeight = state.weight ?? (state.open ? this.weightTarget : undefined);
    this.b.bob.visible = fittedWeight !== undefined;
    this.b.bob.scale.setScalar(BOB_SCALES[fittedWeight ?? this.weightTarget]);
    for (const [i, rim] of this.weightRims.entries()) rim.visible = fittedWeight === i;
    if (!state.open) {
      this.showIdle();
      return;
    }
    this.trial = null;
    this.show('opened');
    if (immediate || this.reducedMotion) this.moveGate(DOOR_SECONDS);
  }

  controlPosition(action: Action, out: THREE.Vector3): THREE.Vector3 {
    const node = this.controls().find(([id]) => id === action)?.[1] ?? this.station;
    return node.getWorldPosition(out);
  }

  start(): boolean {
    if (this.controls().length === 0) return false;
    this.trial = 0;
    this.show('running');
    this.poseArms(0);
    this.release.rotation.z = -0.34;
    return true;
  }

  openingPosition(target: THREE.Vector3): THREE.Vector3 {
    return this.gate.localToWorld(target.set(0, 1.21, 0));
  }

  private moveGate(seconds: number): void {
    this.doorTime = seconds;
    const progress = THREE.MathUtils.clamp(
      (seconds - CATCH_SECONDS) / (DOOR_SECONDS - CATCH_SECONDS),
      0,
      1,
    );
    const open = (progress * progress * (3 - 2 * progress) * Math.PI) / 2;
    this.latch.position.y = 1.21 + Math.min(1, seconds / CATCH_SECONDS) * 0.23;
    this.latch.visible = seconds < CATCH_SECONDS + 0.04;
    this.doorLeft.rotation.y = open;
    this.doorRight.rotation.y = -open;
    if (progress === 1) this.world.setPuzzleGateOpen('pendulum', true);
  }

  update(dt: number, suspended: boolean): void {
    if (suspended) return;
    if (this.state.open && this.doorTime < DOOR_SECONDS) this.moveGate(this.doorTime + dt);
    const before = this.trial;
    if (before === null) return;
    if (this.world.current !== this.layout.source.room) {
      this.trial = null;
      this.release.rotation.z = 0;
      this.poseArms(null);
      this.showIdle();
      return;
    }
    const end = pendulumTrialSeconds(this.target, this.state.detent);
    const now = Math.min(end, before + dt);
    this.trial = now;
    this.poseArms(now);
    if (now < end || this.target !== this.state.detent) {
      if (crossings(this.target, now) !== crossings(this.target, before))
        this.tick(this.a.bob.getWorldPosition(this.at));
      if (crossings(this.state.detent, now) !== crossings(this.state.detent, before))
        this.tick(this.b.bob.getWorldPosition(this.at));
    }
    if (now < end) return;
    this.trial = null;
    this.release.rotation.z = 0;
    const result = this.finishTrial();
    if (result === 'wrong') this.show('wrong');
    else if (result === 'wrong-weight') this.show('wrong-weight');
    else if (result === 'ignored') this.showIdle();
  }

  dispose(): void {
    this.removeCollider?.();
    for (const label of this.labels) label.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    this.phaseIndicator.geometry.dispose();
    this.phaseIndicator.material.dispose();
    this.lengthIndicator.geometry.dispose();
    this.lengthIndicator.material.dispose();
    this.selectedBrass.dispose();
    for (const material of [this.walnut, this.brass, this.steel, this.glass, this.controlDark])
      material.dispose();
    this.station.removeFromParent();
    this.gate.removeFromParent();
  }
}
