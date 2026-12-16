import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import type { Box } from '../content/rooms.ts';
import { rankClueRooms } from '../floor/clue-routes.ts';
import { PALETTE } from '../palette.ts';
import {
  FLOAT_SERVICE_READY,
  type FloatElevatorControl,
  type FloatElevatorLevel,
  type FloatElevatorState,
  floatElevatorTarget,
  readFloatElevator,
} from '../rules/float-elevator.ts';
import { ClockInscription } from './clock-inscription.ts';
import { dressFixture, fixtureBox, fixtureGeometry } from './fixture-geometry.ts';
import type { FloorWorld } from './floor-world.ts';
import type { InteriorPlacement } from './interior-furnishings.ts';
import type { Coffer } from './loot.ts';
import type { PbrSet } from './materials.ts';
import { findPuzzleMount } from './puzzle-placement.ts';

type Pick = { readonly action: FloatElevatorControl; readonly distance: number };

/** A small service slip that can be archived through the normal clue interaction. */
class FloatServiceNote {
  readonly object = new THREE.Group();
  private readonly parts: { dispose(): void }[] = [];
  private readonly label?: CanvasLabel;

  constructor(title: string, line1: string, line2: string) {
    const paper = new THREE.Mesh(
      new THREE.BoxGeometry(0.47, 0.29, 0.012),
      new THREE.MeshStandardMaterial({ color: 0xe4c78e, roughness: 0.88 }),
    );
    paper.name = 'reservoir-instructions';
    paper.userData.labelText = [title, line1, line2].join('\n');
    this.object.name = 'reservoir-service-note';
    this.object.add(paper);
    this.parts.push(paper.geometry, paper.material);
    const pin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.009, 0.012, 12),
      new THREE.MeshStandardMaterial({ color: 0xb18b45, roughness: 0.4, metalness: 0.55 }),
    );
    pin.rotation.x = Math.PI / 2;
    pin.position.set(0, 0.128, 0.015);
    this.object.add(pin);
    this.parts.push(pin.geometry, pin.material);
    if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d'))
      return;
    const label = new CanvasLabel(620, 380, 0.45, false);
    label.draw((ctx, w, h) => {
      const paperTone = ctx.createLinearGradient(0, 0, w, h);
      paperTone.addColorStop(0, '#eee0bf');
      paperTone.addColorStop(0.76, '#f2e2bc');
      paperTone.addColorStop(1, '#e4c895');
      ctx.fillStyle = paperTone;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#3d2c22';
      ctx.textBaseline = 'middle';
      ctx.font = 'italic bold 40px Georgia, serif';
      ctx.fillText(title, 36, 93, w - 72);
      ctx.strokeStyle = '#a47e55';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(36, 120);
      ctx.lineTo(w - 48, 122);
      ctx.stroke();
      ctx.font = 'bold 36px Georgia, serif';
      ctx.fillText(line1, 36, 174, w - 72);
      ctx.fillText(line2, 36, 227, w - 72);
      ctx.font = 'italic 26px Georgia, serif';
      ctx.fillText('Lower Works maintenance', 36, 310, w - 72);
    });
    label.mesh.position.z = 0.008;
    this.object.add(label.mesh);
    this.label = label;
  }

  dispose(): void {
    this.label?.dispose();
    for (const part of this.parts) part.dispose();
  }
}

export const FLOAT_TRAVEL_SECONDS = 0.66;
export const FLOAT_RELEASE_SECONDS = 0.2;
const TUBE_BOTTOM = 0.17;
const TUBE_TOP = 1.76;
const WATER_LOW = 0.223;
const LEVEL_STEP = 0.265;
const LOAD_RISE = 0.166;
const KEY_DEPTH = 0.032;
const PRESENTED_KEY_DEPTH = 0.359;
const HATCH_HALF_HEIGHT = 0.116;
const HATCH_ANGLE = 0.59;
const GAUGE_X = 0.397;
const GAUGE_WIDTH = 0.194;
const GAUGE_HEIGHT = 1.28;
const VALVE_Y = 1.076;
const waterHeight = (level: number): number => WATER_LOW + LEVEL_STEP * level;
const loadHeight = (level: number): number => waterHeight(level) + LOAD_RISE;

function glass(
  radius: number,
  height: number,
  start = 0,
  length = Math.PI * 2,
): THREE.CylinderGeometry {
  return new THREE.CylinderGeometry(radius, radius, height, 32, 1, true, start, length);
}

export class FloatElevator {
  readonly object = new THREE.Group();
  readonly room: number;
  readonly target: Exclude<FloatElevatorLevel, 0>;

  private readonly resources: { dispose(): void }[] = [];
  private readonly releases: (() => void)[] = [];
  private readonly iron = new THREE.MeshStandardMaterial({
    color: 0x73665c,
    metalness: 0.52,
    roughness: 0.52,
  });
  private readonly stone = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setRGB(0.37, 0.34, 0.28),
    roughness: 0.9,
  });
  private readonly brass = new THREE.MeshStandardMaterial({
    color: 0xf6d790,
    metalness: 0.59,
    roughness: 0.41,
  });
  private readonly copper = new THREE.MeshStandardMaterial({
    color: 0xe0875b,
    metalness: 0.58,
    roughness: 0.48,
  });
  private readonly walnut = new THREE.MeshStandardMaterial({ color: 0xc3a48d, roughness: 0.74 });
  private readonly key = new THREE.MeshStandardMaterial({
    color: 0xffdb79,
    metalness: 0.58,
    roughness: 0.31,
    emissive: PALETTE.candle,
  });
  private readonly index = new THREE.MeshBasicMaterial({
    color: PALETTE.candle,
    toneMapped: false,
  });
  private readonly water: THREE.Group = new THREE.Group();
  private readonly float = new THREE.Group();
  private readonly fitting = new THREE.Group();
  private readonly valves: readonly [THREE.Group, THREE.Group];
  private readonly valveTargets: readonly [THREE.Mesh, THREE.Mesh];
  private readonly fill: THREE.Mesh;
  private readonly drain: THREE.Mesh;
  private readonly take: THREE.Mesh;
  private readonly readyLabel: THREE.Mesh;
  private readonly status: THREE.Mesh[];
  private readonly clue?: FloatServiceNote;
  readonly clueRoom?: number;

  get clueObject(): THREE.Object3D | undefined {
    return this.clue?.object;
  }
  private readonly hit = new THREE.Raycaster();
  private readonly obstacle = new THREE.Box3();
  private readonly at = new THREE.Vector3();
  private readonly crossing = new THREE.Vector3();
  private state: FloatElevatorState = readFloatElevator({});
  private age = FLOAT_TRAVEL_SECONDS;
  private from = 0;
  private level = 0;
  private releaseAge = 0;

  static mount(
    world: FloorWorld,
    seed: string,
    reduced: boolean,
    art?: THREE.Object3D,
    environment?: THREE.Texture | null,
    furnishings: readonly InteriorPlacement[] = [],
  ): FloatElevator | null {
    const room = world.plan.floatElevator?.room;
    if (room === undefined) return null;
    const coffer = world.coffers.find((entry) => entry.room === room);
    return coffer
      ? new FloatElevator(world, room, coffer, seed, reduced, art, environment, furnishings)
      : null;
  }

  private constructor(
    private readonly world: FloorWorld,
    room: number,
    private readonly coffer: Coffer,
    seed: string,
    private readonly reduced: boolean,
    art: THREE.Object3D | undefined,
    environment: THREE.Texture | null | undefined,
    furnishings: readonly InteriorPlacement[],
  ) {
    this.room = room;
    this.target = floatElevatorTarget(seed);
    this.object.name = 'reservoir-station';
    this.float.name = 'reservoir-float';
    this.fitting.name = 'reservoir-brass-fitting';
    this.water.name = 'reservoir-water';
    this.brass.envMap = environment ?? null;
    this.brass.envMapIntensity = 0.48;
    this.key.envMap = environment ?? null;
    this.resources.push(
      this.iron,
      this.stone,
      this.brass,
      this.copper,
      this.walnut,
      this.key,
      this.index,
    );

    const parent = world.roomGroups[room];
    const site = findPuzzleMount(world, [room], furnishings, 'reservoir', 1.14, 1.04, 2.1);
    if (site) {
      this.object.position.copy(site.wallSurface).setY(0);
      this.object.rotation.y = site.yaw;
      this.object.translateZ(0.51);
    }
    parent.add(this.object);
    this.buildCase();
    this.buildTube(art);
    this.valves = [this.valve(-0.7, art), this.valve(0.86, art)];
    this.fill = this.sign('reservoir-fill-control', 0.45, 'Fill  +1');
    this.fill.position.set(-0.7, 0.75, 0.365);
    this.drain = this.sign('reservoir-drain-control', 0.45, 'Drain  −1');
    this.drain.position.set(0.86, 0.75, 0.365);
    const reachable = new Set<number>([0]);
    for (const reachableRoom of reachable)
      for (const edge of world.plan.connections) {
        if (edge.puzzleGate) continue;
        if (edge[0].room === reachableRoom) reachable.add(edge[1].room);
        if (edge[1].room === reachableRoom) reachable.add(edge[0].room);
      }
    const clueRooms = [...reachable].filter(
      (id) => id !== room && world.plan.rooms[id].role !== 'guardian',
    );
    const quietRooms = clueRooms.filter((id) => !world.plan.rooms[id].encounter);
    const candidates = world.plan.spreadClues
      ? rankClueRooms(
          world.plan,
          room,
          clueRooms,
          world.plan.valvehouse ? [world.plan.valvehouse.supplyRoom] : [],
        )
      : quietRooms;
    const clueMount =
      findPuzzleMount(
        world,
        candidates,
        furnishings,
        'reservoir-clue',
        0.47,
        0.38,
        undefined,
        [],
        undefined,
        world.plan.spreadClues,
      ) ?? findPuzzleMount(world, clueRooms, furnishings, 'reservoir-clue', 0.47, 0.38);
    if (clueMount) {
      this.clueRoom = clueMount.room;
      this.clue = new FloatServiceNote(
        'Float Elevator Service',
        `Fill to hatch ${this.target} to prime the catch.`,
        'Drain one mark, then refill for the key.',
      );
      this.clue.object.position.copy(clueMount.wallSurface).setY(1.49);
      this.clue.object.rotation.set(0, clueMount.yaw, -0.035);
      this.clue.object.translateZ(0.055);
      world.roomGroups[clueMount.room].add(this.clue.object);
      this.resources.push(this.clue);
    }
    this.readyLabel = this.sign('reservoir-fitting-ready', 0.49, 'Take key');
    this.status = ['Reservoir', 'Primed', 'Refill', 'Key taken'].map((title, i) =>
      this.sign(`reservoir-status-${i}`, 0.49, title),
    );
    for (const plate of [...this.status, this.readyLabel]) plate.position.set(0, 1.795, 0.307);
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    this.resources.push(hidden);
    this.valveTargets = [
      this.box(
        'reservoir-fill-wheel-hit',
        this.valves[0],
        [0.255, 0.255, 0.08],
        [0, 0, 0.051],
        hidden,
      ),
      this.box(
        'reservoir-drain-wheel-hit',
        this.valves[1],
        [0.255, 0.255, 0.08],
        [0, 0, 0.051],
        hidden,
      ),
    ];
    this.take = this.box(
      'reservoir-take-fitting',
      this.object,
      [0.31, 0.225, 0.09],
      [0, loadHeight(this.target), PRESENTED_KEY_DEPTH],
      hidden,
    );
    this.releases.push(
      this.collider(this.object, { min: [-0.36, 0, -0.36], max: [0.36, TUBE_TOP, 0.315] }),
    );
    this.drawLevel();
  }

  private mesh(
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    name: string,
  ): THREE.Mesh {
    this.resources.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  }

  private box(
    name: string,
    parent: THREE.Object3D,
    size: readonly [number, number, number],
    position: readonly [number, number, number],
    material: THREE.Material,
  ): THREE.Mesh {
    const mesh = this.mesh(parent, new THREE.BoxGeometry(...size), material, name);
    mesh.position.fromArray(position);
    return mesh;
  }

  dress(set: PbrSet, environment: THREE.Texture | null): void {
    dressFixture(set, environment, [
      [this.walnut, 'walnut'],
      [this.iron, 'brass-aged'],
      [this.copper, 'brass-polished'],
      [this.brass, 'brass-polished'],
      [this.key, 'brass-polished'],
    ]);
  }

  private sign(name: string, width: number, title: string): THREE.Mesh {
    const sign = new ClockInscription(name, width, title, '', '', 'instrument');
    this.resources.push(sign);
    this.object.add(sign.object);
    return sign.object;
  }

  private collider(parent: THREE.Object3D, box: Box): () => void {
    parent.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3(
      new THREE.Vector3(...box.min),
      new THREE.Vector3(...box.max),
    ).applyMatrix4(parent.matrixWorld);
    return this.world.addFixtureCollider(this.room, {
      min: bounds.min.toArray(),
      max: bounds.max.toArray(),
    });
  }

  private buildCase(): void {
    const drum = (radius: number, height: number, y: number, bottom = radius) =>
      new THREE.CylinderGeometry(radius, bottom, height, 32).translate(0, y, 0);
    const bead = (radius: number, width: number, y: number) =>
      new THREE.TorusGeometry(radius, width, 6, 32).rotateX(-Math.PI / 2).translate(0, y, 0);
    const center = loadHeight(2);
    const hatch = loadHeight(this.target);
    this.mesh(this.object, drum(0.323, 0.099, 0.0495, 0.356), this.stone, 'reservoir-plinth');
    const iron: THREE.BufferGeometry[] = [
      drum(0.353, 0.032, 0.022),
      drum(0.286, 0.082, 0.136, 0.329),
      drum(0.309, 0.105, 1.786),
      drum(0.146, 0.047, 1.88, 0.216),
      fixtureBox(0.515, 0.154, 0.104, 0, 1.795, 0.253, 0.013),
      fixtureBox(1.86, 0.123, 0.098, 0.08, 0.964, -0.278, 0.009),
      fixtureBox(0.216, GAUGE_HEIGHT + 0.04, 0.072, GAUGE_X, center, 0.092, 0.014),
    ];
    const wood = [fixtureBox(0.453, 1.58, 0.084, 0, 0.97, -0.27, 0.012)];
    const copper: THREE.BufferGeometry[] = [
      drum(0.203, 0.066, 1.858, 0.303),
      drum(0.272, 0.031, 0.169),
    ];
    const trim: THREE.BufferGeometry[] = [
      fixtureBox(1.842, 0.013, 0.024, 0.08, 0.996, -0.226),
      bead(0.322, 0.012, 0.098),
      bead(0.277, 0.012, 0.174),
      bead(0.282, 0.016, 1.731),
      bead(0.306, 0.009, 1.83),
      bead(0.153, 0.011, 1.896),
      fixtureBox(GAUGE_WIDTH + 0.012, GAUGE_HEIGHT + 0.015, 0.014, GAUGE_X, center, 0.132, 0.005),
    ];
    for (const side of [-1, 1]) {
      const x = side * 0.222;
      trim.push(
        new THREE.CylinderGeometry(0.015, 0.015, 1.54, 10).translate(x, 0.965, 0.111),
        fixtureBox(0.026, HATCH_HALF_HEIGHT * 2, 0.045, side * 0.145, hatch, 0.209, 0.006),
      );
      for (const y of [0.252, 1.677]) {
        iron.push(new THREE.CylinderGeometry(0.027, 0.027, 0.103, 10).translate(x, y, 0.111));
        trim.push(new THREE.CylinderGeometry(0.031, 0.031, 0.018, 10).translate(x, y, 0.111));
      }
      const edge = new THREE.TorusGeometry(0.252, 0.013, 6, 18, 1.32);
      trim.push(
        edge
          .rotateZ(-Math.PI / 2 - 0.66)
          .rotateX(-Math.PI / 2)
          .translate(0, hatch + side * HATCH_HALF_HEIGHT, 0),
      );
    }
    for (const y of [0.283, 1.555]) {
      iron.push(fixtureBox(0.276, 0.068, 0.062, 0.317, y, 0.045, 0.007));
      trim.push(fixtureBox(0.217, 0.017, 0.084, GAUGE_X, y, 0.091));
    }
    for (const x of [-0.7, 0.86]) {
      const side = Math.sign(x);
      const y = side < 0 ? 1.785 : 0.149;
      const elbow = new THREE.CurvePath<THREE.Vector3>();
      const point = (a: number, b: number) => new THREE.Vector3(a, b, 0);
      elbow.add(new THREE.LineCurve3(point(side * 0.27, y), point(x - side * 0.12, y)));
      elbow.add(
        new THREE.QuadraticBezierCurve3(
          point(x - side * 0.12, y),
          point(x, y),
          point(x, y + side * 0.12),
        ),
      );
      elbow.add(new THREE.LineCurve3(point(x, y + side * 0.12), point(x, VALVE_Y)));
      copper.push(
        new THREE.TubeGeometry(elbow, 28, 0.042, 10),
        new THREE.CylinderGeometry(0.063, 0.063, 0.33, 16)
          .rotateX(Math.PI / 2)
          .translate(x, VALVE_Y, 0.14),
      );
      for (const offset of [0.365, Math.abs(x) - 0.168]) {
        trim.push(
          new THREE.CylinderGeometry(0.057, 0.057, 0.035, 12)
            .rotateZ(Math.PI / 2)
            .translate(side * offset, y, 0),
        );
      }
      for (const level of [y + side * 0.186, VALVE_Y - side * 0.168])
        trim.push(new THREE.CylinderGeometry(0.056, 0.056, 0.032, 12).translate(x, level, 0));
      iron.push(
        new THREE.CylinderGeometry(0.08, 0.08, 0.156, 12).translate(x, VALVE_Y, 0),
        new THREE.CylinderGeometry(0.161, 0.17, 0.079, 24)
          .rotateX(Math.PI / 2)
          .translate(x, VALVE_Y, 0.219),
        fixtureBox(0.462, 0.137, 0.089, x, 0.75, 0.309, 0.012),
      );
      wood.push(fixtureBox(0.383, 0.518, 0.08, x, 0.942, 0.163, 0.022));
      trim.push(new THREE.TorusGeometry(0.151, 0.009, 6, 24).translate(x, VALVE_Y, 0.258));
      for (const dx of [-0.115, 0.115]) {
        iron.push(
          fixtureBox(0.058, 0.094, 0.41, x + dx, 0.964, -0.057, 0.006),
          fixtureBox(0.068, 0.274, 0.034, x + dx, 0.927, 0.121, 0.004),
        );
        trim.push(
          fixtureBox(0.025, 0.143, 0.084, x + dx, 0.816, 0.235, 0.004),
          new THREE.CylinderGeometry(0.016, 0.016, 0.015, 6)
            .rotateX(Math.PI / 2)
            .translate(x + dx, 0.865, 0.278),
        );
      }
    }
    this.mesh(this.object, fixtureGeometry(wood), this.walnut, 'reservoir-walnut-case');
    this.mesh(this.object, fixtureGeometry(iron), this.iron, 'reservoir-iron-frame');
    this.mesh(this.object, fixtureGeometry(copper), this.copper, 'reservoir-copper-mains');
    this.mesh(this.object, fixtureGeometry(trim), this.brass, 'reservoir-brass-trim');
  }

  private buildTube(art: THREE.Object3D | undefined): void {
    const transparent = new THREE.MeshStandardMaterial({
      color: 0xfff5db,
      transparent: true,
      opacity: 0.095,
      depthWrite: false,
      roughness: 0.16,
      envMap: this.brass.envMap,
      envMapIntensity: 0.7,
      side: THREE.DoubleSide,
    });
    transparent.forceSinglePass = true;
    this.resources.push(transparent);
    const hatch = loadHeight(this.target);
    const low = hatch - HATCH_HALF_HEIGHT,
      high = hatch + HATCH_HALF_HEIGHT;
    const panes = [
      glass(0.241, low - TUBE_BOTTOM).translate(0, (TUBE_BOTTOM + low) / 2, 0),
      glass(0.241, high - low, HATCH_ANGLE, Math.PI * 2 - 2 * HATCH_ANGLE).translate(0, hatch, 0),
      glass(0.241, TUBE_TOP - high).translate(0, (high + TUBE_TOP) / 2, 0),
    ];
    this.mesh(
      this.object,
      fixtureGeometry(panes),
      transparent,
      'reservoir-sight-glass',
    ).renderOrder = 5;
    this.gauge();

    const liquid = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    });
    const surface = new THREE.MeshBasicMaterial({
      color: 0x97cfec,
      transparent: true,
      opacity: 0.83,
      depthWrite: false,
    });
    this.resources.push(liquid, surface);
    const body = this.mesh(this.water, glass(0.226, 1), liquid, 'reservoir-water-body');
    const vertices = body.geometry.getAttribute('position');
    const waterColors = new THREE.BufferAttribute(new Float32Array(vertices.count * 3), 3);
    const deep = new THREE.Color(0x204379);
    const shallow = new THREE.Color(0x548fc8);
    for (let i = 0; i < vertices.count; i++) {
      const tint = vertices.getY(i) > 0 ? shallow : deep;
      waterColors.setXYZ(i, tint.r, tint.g, tint.b);
    }
    body.geometry.setAttribute('color', waterColors);
    body.position.y = 0.5;
    body.renderOrder = 3;
    const top = this.mesh(
      this.water,
      new THREE.CircleGeometry(0.226, 32),
      surface,
      'reservoir-water-surface',
    );
    top.rotation.x = -Math.PI / 2;
    top.position.y = 1;
    top.renderOrder = 4;
    this.object.add(this.water);
    this.water.position.y = TUBE_BOTTOM;

    const source = art?.getObjectByName('float_chamber')?.getObjectByName('float')?.clone(true);
    if (source) {
      source.name = 'reservoir-authored-float';
      source.position.set(0, 0.037, 0);
      source.scale.setScalar(2.14);
      this.float.add(source);
    } else {
      this.mesh(
        this.float,
        new THREE.CylinderGeometry(0.161, 0.157, 0.105, 24),
        this.copper,
        'reservoir-float-drum',
      ).position.y = 0.037;
    }
    this.mesh(
      this.float,
      fixtureGeometry([
        new THREE.TorusGeometry(0.171, 0.014, 6, 32).rotateX(-Math.PI / 2).translate(0, 0.083, 0),
        new THREE.CylinderGeometry(0.167, 0.167, 0.02, 24).translate(0, 0.085, 0),
      ]),
      this.brass,
      'reservoir-float-tray',
    );
    this.mesh(
      this.float,
      new THREE.TorusGeometry(0.224, 0.006, 5, 32).rotateX(-Math.PI / 2),
      surface,
      'reservoir-waterline',
    ).renderOrder = 4;
    this.float.add(this.fitting);
    this.mesh(
      this.fitting,
      fixtureBox(0.151, 0.014, 0.258, 0, 0.102, -0.061, 0.005),
      this.iron,
      'reservoir-key-slide',
    );
    this.mesh(
      this.fitting,
      fixtureGeometry([
        new THREE.TorusGeometry(0.05, 0.015, 8, 20).translate(-0.055, 0.172, KEY_DEPTH),
        fixtureBox(0.121, 0.025, 0.032, 0.047, 0.172, KEY_DEPTH, 0.005),
        fixtureBox(0.022, 0.051, 0.032, 0.095, 0.148, KEY_DEPTH),
        fixtureBox(0.018, 0.037, 0.032, 0.057, 0.153, KEY_DEPTH),
        new THREE.CylinderGeometry(0.023, 0.023, 0.012, 12)
          .rotateZ(Math.PI / 2)
          .translate(0.026, 0.172, KEY_DEPTH),
      ]),
      this.key,
      'reservoir-fitting-ring',
    );
    this.object.add(this.float);
  }

  private gauge(): void {
    const arrow = new THREE.Shape();
    arrow.moveTo(0, -0.033);
    arrow.lineTo(0.065, 0);
    arrow.lineTo(0, 0.033);
    arrow.closePath();
    const pointer = this.mesh(
      this.float,
      new THREE.ExtrudeGeometry(arrow, {
        depth: 0.015,
        bevelEnabled: false,
      }),
      this.index,
      'reservoir-level-pointer',
    );
    pointer.position.set(0.263, LOAD_RISE, 0.148);
    this.mesh(
      this.object,
      fixtureGeometry([
        new THREE.CylinderGeometry(0.011, 0.011, GAUGE_HEIGHT, 10).translate(
          0.273,
          loadHeight(2),
          0.152,
        ),
        ...[0.283, 1.555].map((y) => fixtureBox(0.066, 0.035, 0.116, 0.291, y, 0.109, 0.006)),
      ]),
      this.brass,
      'reservoir-counterweight-rail',
    );
    if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d'))
      return;
    const scale = new CanvasLabel(194, 1280, GAUGE_WIDTH, false);
    scale.draw((ctx, w, h) => {
      const enamel = ctx.createLinearGradient(0, 0, w, 0);
      enamel.addColorStop(0, '#171210');
      enamel.addColorStop(0.47, '#41332b');
      enamel.addColorStop(1, '#211915');
      ctx.fillStyle = enamel;
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 86px Georgia, serif';
      for (let tick = 0; tick <= 16; tick++) {
        const y = h / 2 - ((tick / 4 - 2) * LEVEL_STEP * h) / GAUGE_HEIGHT;
        const major = tick % 4 === 0;
        ctx.fillStyle = major ? PALETTE.parchment : '#ba9356';
        ctx.fillRect(8, y - (major ? 4 : 2), major ? 49 : tick % 2 ? 21 : 32, major ? 8 : 4);
        if (!major) continue;
        const target = tick / 4 === this.target;
        if (target) {
          ctx.fillStyle = PALETTE.candle;
          ctx.beginPath();
          ctx.arc(122, y, 56, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = PALETTE.warmBlack;
        }
        ctx.fillText(String(tick / 4), 122, y + 3);
      }
    });
    scale.mesh.name = 'reservoir-level-gauge';
    scale.mesh.position.set(GAUGE_X, loadHeight(2), 0.141);
    this.object.add(scale.mesh);
    this.resources.push(scale);
  }

  private valve(x: number, art: THREE.Object3D | undefined): THREE.Group {
    const wheel = new THREE.Group();
    wheel.name = x < 0 ? 'reservoir-fill-valve' : 'reservoir-drain-valve';
    wheel.position.set(x, VALVE_Y, 0.303);
    const wheelParts: THREE.BufferGeometry[] = [
      new THREE.TorusGeometry(0.113, 0.019, 8, 32).translate(0, 0, 0.049),
      new THREE.CylinderGeometry(0.041, 0.047, 0.071, 12)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 0.035),
    ];
    for (let i = 0; i < 3; i++)
      wheelParts.push(
        fixtureBox(0.206, 0.019, 0.022, 0, 0, 0.048, 0.004).rotateZ((i * Math.PI) / 3),
      );
    this.mesh(wheel, fixtureGeometry(wheelParts), this.brass, 'reservoir-valve-rim');
    this.mesh(
      wheel,
      fixtureGeometry([
        new THREE.CylinderGeometry(0.027, 0.029, 0.018, 6)
          .rotateX(Math.PI / 2)
          .translate(0, 0, 0.075),
        new THREE.CylinderGeometry(0.023, 0.023, 0.048, 10)
          .rotateX(Math.PI / 2)
          .translate(0, 0.113, 0.061),
      ]),
      this.copper,
      'reservoir-valve-cap',
    );
    const source = art?.getObjectByName('valve_body')?.clone(true);
    if (source) {
      source.position.set(0, 0, -0.015);
      source.rotation.x = Math.PI / 2;
      source.scale.setScalar(0.71);
      wheel.add(source);
    }
    this.object.add(wheel);
    return wheel;
  }

  get fittingReachable(): boolean {
    return (
      !this.state.collected &&
      this.age >= FLOAT_TRAVEL_SECONDS &&
      this.state.level === this.target &&
      this.state.serviceStep === FLOAT_SERVICE_READY
    );
  }

  get opening(): boolean {
    return this.state.collected && !this.released;
  }

  get released(): boolean {
    return this.state.collected && this.releaseAge >= FLOAT_RELEASE_SECONDS;
  }

  sync(state: FloatElevatorState, immediate = false): void {
    const delta = state.level - this.state.level;
    if (delta) this.valves[delta > 0 ? 0 : 1].rotation.z += (Math.sign(delta) * Math.PI) / 3;
    this.state = state;
    if (delta) {
      this.from = this.level;
      this.age = immediate || this.reduced ? FLOAT_TRAVEL_SECONDS : 0;
    }
    if (immediate || this.reduced) {
      this.age = FLOAT_TRAVEL_SECONDS;
      if (state.collected) this.releaseAge = FLOAT_RELEASE_SECONDS;
    }
    this.coffer.syncKeyLock(state.keyUsed === true, immediate || this.reduced);
    this.drawLevel();
  }

  update(dt: number): void {
    if (this.age < FLOAT_TRAVEL_SECONDS) {
      this.age = Math.min(FLOAT_TRAVEL_SECONDS, this.age + dt);
      this.drawLevel();
    }
    if (this.state.collected && !this.released) {
      this.releaseAge = Math.min(FLOAT_RELEASE_SECONDS, this.releaseAge + dt);
    }
  }

  private drawLevel(): void {
    const t = THREE.MathUtils.smoothstep(this.age, 0, FLOAT_TRAVEL_SECONDS);
    this.level = THREE.MathUtils.lerp(this.from, this.state.level, t);
    const height = waterHeight(this.level);
    this.water.scale.y = height - TUBE_BOTTOM;
    this.float.position.y = height;
    this.fitting.visible = !this.state.collected;
    this.fitting.position.z = this.fittingReachable ? PRESENTED_KEY_DEPTH - KEY_DEPTH : 0;
    this.readyLabel.visible = this.fittingReachable;
    this.key.emissiveIntensity = this.fittingReachable ? 0.83 : 0.19;
    const step = this.age < FLOAT_TRAVEL_SECONDS ? 0 : (this.state.serviceStep ?? 0);
    const status = this.state.collected ? 3 : step;
    for (const [i, plate] of this.status.entries())
      plate.visible = !this.readyLabel.visible && i === status;
  }

  pick(origin: THREE.Vector3, direction: THREE.Vector3): Pick | null {
    if (this.world.current !== this.room) return null;
    this.object.updateWorldMatrix(true, true);
    this.hit.set(origin, direction);
    this.hit.far = 3.8;
    const hit = this.hit.intersectObjects(this.targets(), false)[0];
    if (!hit || this.object.worldToLocal(this.at.copy(origin)).z < 0.32) return null;
    const blocked = this.world.colliders[this.room].some(({ min, max }) => {
      this.obstacle.min.fromArray(min);
      this.obstacle.max.fromArray(max);
      return (
        this.hit.ray.intersectBox(this.obstacle, this.crossing) !== null &&
        this.crossing.distanceTo(origin) < hit.distance - 0.025
      );
    });
    return blocked ? null : { action: this.actionFor(hit.object), distance: hit.distance };
  }

  near(position: THREE.Vector3, reach: number): Pick | null {
    if (
      this.world.current !== this.room ||
      this.object.worldToLocal(this.at.copy(position)).z < 0.23
    )
      return null;
    let picked: Pick | null = null;
    for (const node of this.targets()) {
      const distance = node.getWorldPosition(this.at).distanceTo(position);
      if (distance <= reach && (!picked || distance < picked.distance))
        picked = { action: this.actionFor(node), distance };
    }
    return picked;
  }

  private targets(): THREE.Mesh[] {
    const targets = [...this.valveTargets, this.fill, this.drain];
    if (this.fittingReachable) targets.push(this.take, this.readyLabel);
    return targets;
  }

  private actionFor(node: THREE.Object3D): FloatElevatorControl {
    if (node === this.take || node === this.readyLabel) return 'take';
    return node === this.fill || node === this.valveTargets[0] ? 'fill' : 'drain';
  }

  soundPosition(action: FloatElevatorControl, out: THREE.Vector3): THREE.Vector3 {
    if (action === 'take') return this.coffer.object.localToWorld(out.set(0, 0.27, -0.28));
    return this.valves[action === 'fill' ? 0 : 1].getWorldPosition(out);
  }

  dispose(): void {
    this.object.removeFromParent();
    this.clue?.object.removeFromParent();
    for (const remove of this.releases) remove();
    for (const entry of this.resources) entry.dispose();
  }
}
