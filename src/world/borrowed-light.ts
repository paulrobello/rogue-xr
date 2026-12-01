import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import {
  BORROWED_MIRRORS,
  BORROWED_RECEIVER,
  BORROWED_REFLECTOR,
  BORROWED_SCREEN,
  type BorrowedLightControl,
  type BorrowedLightState,
  type BorrowedLightTrace,
  borrowedLightAlignmentTarget,
  borrowedLightRelayReady,
  readBorrowedLight,
  traceBorrowedLight,
  traceBorrowedLightNormals,
} from '../rules/borrowed-light.ts';
import { ClockInscription } from './clock-inscription.ts';
import { DOOR_HEIGHT, type FloorWorld } from './floor-world.ts';
import type { PbrSet } from './materials.ts';
import { findPuzzleMount } from './puzzle-placement.ts';

type Layout = NonNullable<FloorWorld['plan']['borrowedLight']>;
type Pick = { readonly action: BorrowedLightControl; readonly distance: number };
type Resource = { dispose(): void };
type Mirror = {
  readonly glass: THREE.Group;
  readonly label: THREE.Object3D;
  readonly from: THREE.Quaternion;
  readonly to: THREE.Quaternion;
  readonly index: THREE.Mesh;
};

const FORWARD = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const FACING = { N: 0, E: -Math.PI / 2, S: Math.PI, W: Math.PI / 2 } as const;
const TURN_SECONDS = 0.23;
const SLIDE_SECONDS = 1.05;

function floorStencil(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.save();
  ctx.translate(384, 256);
  ctx.scale(1, 0.69);
  const spill = ctx.createRadialGradient(0, 0, 61, 0, 0, 368);
  spill.addColorStop(0, 'rgba(119,208,227,0.72)');
  spill.addColorStop(0.75, 'rgba(77,176,207,0.50)');
  spill.addColorStop(1, 'rgba(51,132,172,0)');
  ctx.fillStyle = spill;
  ctx.fillRect(-384, -370, 768, 740);
  ctx.strokeStyle = '#bbf1ed';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(0, 0, 295, 225, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#f6ffe7';
  ctx.strokeStyle = '#193845';
  ctx.lineWidth = 4;
  ctx.font = '700 47px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.strokeText('THE WAY IS OPEN', 384, 207);
  ctx.fillText('THE WAY IS OPEN', 384, 207);
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#d5fff7';
  ctx.beginPath();
  ctx.arc(345, 312, 25, 0, Math.PI * 2);
  ctx.moveTo(370, 312);
  ctx.lineTo(452, 312);
  ctx.lineTo(452, 335);
  ctx.moveTo(425, 312);
  ctx.lineTo(425, 328);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export class BorrowedLight {
  readonly object = new THREE.Group();
  readonly gate = new THREE.Group();
  private readonly leaf = new THREE.Group();
  private readonly resources: Resource[] = [];
  private readonly remove: (() => void)[] = [];
  private readonly controls = new Map<THREE.Mesh, { action: BorrowedLightControl; room: number }>();
  private relayStatus?: CanvasLabel;
  private readonly remoteParts = new Map<'relay' | 'key', THREE.Object3D>();
  private readonly brass = new THREE.MeshStandardMaterial({
    color: 0xb68b48,
    metalness: 0.64,
    roughness: 0.39,
  });
  private readonly dark = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setRGB(0.16, 0.14, 0.12),
    metalness: 0.34,
    roughness: 0.64,
  });
  private readonly stone = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setRGB(0.46, 0.42, 0.35),
    roughness: 0.88,
  });
  private readonly silver = new THREE.MeshStandardMaterial({
    color: 0x8ab9bd,
    metalness: 0.85,
    roughness: 0.19,
    side: THREE.DoubleSide,
  });
  private readonly ray = new THREE.Raycaster();
  private readonly plane = new THREE.Box3();
  private readonly crossing = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly low = new THREE.Vector3();
  private readonly high = new THREE.Vector3();
  private readonly delta = new THREE.Vector3();
  private readonly normals = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ] as const;
  private readonly mirrors: readonly [Mirror, Mirror, Mirror];
  private readonly looseReflector: THREE.Mesh;
  private readonly installLabel: THREE.Mesh;
  private readonly beams: THREE.Mesh[];
  private readonly tipLight: THREE.Mesh;
  private readonly projected: THREE.Mesh;
  private state: BorrowedLightState;
  private slide = 0;
  private aimAge = TURN_SECONDS;

  constructor(
    private readonly world: FloorWorld,
    readonly layout: Layout,
    private readonly seed: string,
    private readonly reducedMotion: boolean,
    art?: THREE.Object3D,
    environment?: THREE.Texture | null,
  ) {
    this.state = readBorrowedLight(
      { seed },
      layout.relayRoom !== undefined && layout.keyRoom !== undefined,
    );
    this.object.name = 'borrowed-light-station';
    this.gate.name = 'borrowed-light-gate';
    this.leaf.name = 'borrowed-light-stone-leaf';
    this.resources.push(this.brass, this.dark, this.stone, this.silver);
    this.silver.envMap = environment ?? null;
    this.silver.envMapIntensity = 0.75;
    this.brass.envMap = environment ?? null;
    this.brass.envMapIntensity = 0.36;
    world.roomGroups[layout.opticsRoom].add(this.object);
    this.buildScreen();
    this.mirrors = [this.buildMirror(0, art), this.buildMirror(1, art), this.buildMirror(2, art)];
    this.mirrors[2].glass.visible = false;
    this.mirrors[2].label.visible = false;
    const pedestal = this.inscription(
      'borrowed-light-reflector-pedestal',
      0.62,
      'Loose Reflector',
      'Take the silver disk',
      'Then fit it to the socket',
    );
    const spareX = BORROWED_REFLECTOR[0] + 0.78;
    const spareZ = BORROWED_REFLECTOR[2] + 0.08;
    pedestal.position.set(spareX, 0.7, spareZ + 0.21);
    const disk = new THREE.CylinderGeometry(0.14, 0.14, 0.045, 24);
    this.resources.push(disk);
    this.looseReflector = new THREE.Mesh(disk, this.silver);
    this.looseReflector.name = 'borrowed-light-loose-disk';
    this.looseReflector.position.set(spareX, 0.81, spareZ);
    this.looseReflector.rotation.x = Math.PI / 5;
    this.object.add(this.looseReflector);
    this.box(
      'borrowed-light-reflector-shelf',
      this.object,
      [0.43, 0.72, 0.4],
      [spareX, 0.36, spareZ],
      this.dark,
    );
    this.control(pedestal, 'take-reflector');
    this.control(this.looseReflector, 'take-reflector');
    this.installLabel = this.inscription(
      'borrowed-light-install',
      0.55,
      'Reflector socket',
      'Select to install',
      'Then aim I, II, III',
    );
    this.installLabel.position.set(
      BORROWED_REFLECTOR[0],
      BORROWED_REFLECTOR[1] - 0.48,
      BORROWED_REFLECTOR[2] + 0.288,
    );
    this.control(this.installLabel, 'install');
    if (this.state.alignment !== undefined) this.buildRelay();
    this.buildReceiver();
    const reset = this.inscription(
      'borrowed-light-reset',
      0.75,
      'Borrowed Light',
      'Aim I and II at the fitted reflector',
      'Select here to reset',
    );
    reset.position.set(0.68, 0.9, 2.455);
    this.box(
      'borrowed-light-instruction-stand',
      this.object,
      [0.27, 0.81, 0.22],
      [0.68, 0.405, 2.31],
      this.dark,
    );
    this.control(reset, 'reset');
    this.collider({ min: [0.52, 0, 2.2], max: [0.84, 0.81, 2.44] });

    const light = new THREE.MeshBasicMaterial({
      color: 0x9ee9f8,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
    const tip = new THREE.SphereGeometry(0.035, 8, 5);
    this.resources.push(light, beam, tip);
    this.beams = [0, 1, 2, 3].map((index) => {
      const mesh = new THREE.Mesh(beam, light);
      mesh.name = `borrowed-light-beam-${index}`;
      this.object.add(mesh);
      return mesh;
    });
    this.tipLight = new THREE.Mesh(tip, light);
    this.tipLight.name = 'borrowed-light-ray-end';
    this.object.add(this.tipLight);
    const map = floorStencil();
    const projectedGeometry = new THREE.PlaneGeometry(1.47, 1.03);
    const projectedMaterial = new THREE.MeshBasicMaterial({
      map,
      color: map ? 0xffffff : 0x99e2e8,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.resources.push(projectedGeometry, projectedMaterial);
    if (map) this.resources.push(map);
    this.projected = new THREE.Mesh(projectedGeometry, projectedMaterial);
    this.projected.name = 'borrowed-light-floor-message';
    this.projected.position.fromArray(BORROWED_RECEIVER).addScaledVector(UP, 0.009);
    this.projected.rotation.x = -Math.PI / 2;
    this.object.add(this.projected);
    this.buildGate();
    this.sync(this.state, true);
  }

  private box(
    name: string,
    parent: THREE.Object3D,
    size: readonly [number, number, number],
    at: readonly [number, number, number],
    material: THREE.Material,
  ): THREE.Mesh {
    const geometry = new THREE.BoxGeometry(...size);
    this.resources.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.fromArray(at);
    parent.add(mesh);
    return mesh;
  }

  private collider(box: {
    min: readonly [number, number, number];
    max: readonly [number, number, number];
  }): void {
    this.object.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3(
      new THREE.Vector3(...box.min),
      new THREE.Vector3(...box.max),
    ).applyMatrix4(this.object.matrixWorld);
    this.remove.push(
      this.world.addFixtureCollider(this.layout.opticsRoom, {
        min: bounds.min.toArray(),
        max: bounds.max.toArray(),
      }),
    );
  }

  private control(
    mesh: THREE.Mesh,
    action: BorrowedLightControl,
    room = this.layout.opticsRoom,
  ): void {
    this.controls.set(mesh, { action, room });
  }

  private buildRelay(): void {
    const { relayRoom, keyRoom } = this.layout;
    this.buildRemotePart(relayRoom, 'relay', 'take-relay', 'Borrowed Light Relay');
    this.buildRemotePart(keyRoom, 'key', 'take-key', 'Mirror Alignment Key');
    const position = [BORROWED_REFLECTOR[0] - 0.81, 0.83, BORROWED_REFLECTOR[2] + 0.34] as const;
    this.box(
      'borrowed-light-relay-base',
      this.object,
      [0.68, 0.1, 0.33],
      [position[0], 0.05, position[2]],
      this.dark,
    );
    this.box(
      'borrowed-light-relay-post',
      this.object,
      [0.19, 0.72, 0.21],
      [position[0], 0.44, position[2]],
      this.dark,
    );
    this.box('borrowed-light-relay-panel', this.object, [0.67, 0.41, 0.16], position, this.dark);
    const socket = this.box(
      'borrowed-light-relay-install',
      this.object,
      [0.21, 0.11, 0.053],
      [position[0] - 0.17, 0.72, position[2] + 0.098],
      this.brass,
    );
    this.control(socket, 'install-relay');
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.047, 16), this.brass);
    dial.name = 'borrowed-light-relay-align';
    dial.rotation.x = Math.PI / 2;
    dial.position.set(position[0] + 0.17, 0.72, position[2] + 0.103);
    this.object.add(dial);
    this.resources.push(dial.geometry);
    this.control(dial, 'align');
    this.collider({
      min: [position[0] - 0.34, 0, position[2] - 0.165],
      max: [position[0] + 0.34, 1.035, position[2] + 0.165],
    });
    if (typeof document !== 'undefined' && document.createElement('canvas').getContext('2d')) {
      const status = new CanvasLabel(864, 266, 0.59, false);
      status.mesh.name = 'borrowed-light-relay-status';
      status.mesh.position.set(position[0], 0.944, position[2] + 0.082);
      this.object.add(status.mesh);
      this.relayStatus = status;
      this.resources.push(status);
    }
  }

  private paintRelay(): void {
    const { relayFound, keyFound, relayInstalled, alignment } = this.state;
    const notch = borrowedLightAlignmentTarget(this.seed) + 1;
    const ready = borrowedLightRelayReady(this.seed, this.state);
    const message = relayInstalled
      ? ready
        ? 'Aligned · fit the silver disk'
        : `Key notch ${notch} · dial ${(alignment ?? 0) + 1}`
      : relayFound && keyFound
        ? 'Seat the lens and key'
        : 'Recover the lens and key';
    this.relayStatus?.draw((ctx, w, h) => {
      ctx.fillStyle = '#28403b';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f8e3af';
      ctx.textAlign = 'center';
      ctx.font = 'bold 66px Georgia';
      ctx.fillText('Optical Relay', w / 2, 84, w - 44);
      ctx.font = '56px system-ui';
      ctx.fillText(message, w / 2, 175, w - 44);
      ctx.font = '42px system-ui';
      ctx.fillText('Socket                     Dial', w / 2, 245, w - 44);
    });
  }

  private buildRemotePart(
    room: number | undefined,
    id: 'relay' | 'key',
    action: 'take-relay' | 'take-key',
    title: string,
  ): void {
    if (room === undefined) return;
    const mount = findPuzzleMount(this.world, [room], [], `borrowed-light-${id}`, 0.38, 0.34);
    if (!mount) throw Error(`Missing borrowed-light ${id} mount in room ${room}`);
    const group = new THREE.Group();
    group.name = `borrowed-light-${id}-cache`;
    group.position.copy(mount.wallSurface);
    group.rotation.y = mount.yaw;
    const sign = this.inscription(
      `borrowed-light-${id}-label`,
      0.53,
      title,
      id === 'key'
        ? `Cut to notch ${borrowedLightAlignmentTarget(this.seed) + 1}`
        : 'Fits the optical relay',
      'Select to take',
    );
    sign.position.set(0, 0.28, 0.015);
    group.add(sign);
    const support = this.box(
      `borrowed-light-${id}-shelf`,
      group,
      [0.62, 0.072, 0.29],
      [0, -0.12, 0.143],
      this.dark,
    );
    const part = new THREE.Group();
    group.add(part);
    const ring = new THREE.Mesh(
      id === 'relay'
        ? new THREE.TorusGeometry(0.12, 0.026, 8, 24)
        : new THREE.TorusGeometry(0.068, 0.019, 8, 16),
      this.brass,
    );
    ring.position.set(id === 'relay' ? 0 : -0.12, id === 'relay' ? 0.061 : 0.006, 0.167);
    part.add(ring);
    this.resources.push(ring.geometry);
    if (id === 'key') {
      this.box('mirror-key-shaft', part, [0.26, 0.031, 0.034], [0.047, 0.004, 0.167], this.brass);
      this.box('mirror-key-bit', part, [0.067, 0.062, 0.034], [0.154, -0.022, 0.167], this.brass);
    } else {
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 8), this.silver);
      lens.position.copy(ring.position);
      lens.scale.z = 0.22;
      part.add(lens);
      this.resources.push(lens.geometry);
    }
    const hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
    this.resources.push(hitMaterial);
    const target = this.box(
      `borrowed-light-${id}`,
      part,
      [0.42, 0.29, 0.12],
      [0, 0.043, 0.176],
      hitMaterial,
    );
    this.remoteParts.set(id, part);
    this.world.roomGroups[room].add(group);
    this.control(target, action, room);
    this.remove.push(() => group.removeFromParent());
    group.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(support);
    this.remove.push(
      this.world.addFixtureCollider(room, { min: bounds.min.toArray(), max: bounds.max.toArray() }),
    );
  }

  private buildScreen(): void {
    const { min, max } = BORROWED_SCREEN;
    const masonry = new THREE.Group();
    masonry.name = 'borrowed-light-stone-screen';
    this.object.add(masonry);
    const centre = [(max[0] + min[0]) / 2, (max[2] + min[2]) / 2] as const;
    const depth = max[2] - min[2],
      width = max[0] - min[0];
    this.box(
      'borrowed-light-screen-body',
      masonry,
      [width - 0.016, max[1] - 0.08, depth - 0.016],
      [centre[0], (max[1] - 0.08) / 2, centre[1]],
      this.stone,
    );
    this.box(
      'borrowed-light-screen-foot',
      masonry,
      [width, 0.14, depth],
      [centre[0], 0.07, centre[1]],
      this.dark,
    );
    this.box(
      'borrowed-light-coping',
      masonry,
      [width, 0.08, depth],
      [centre[0], max[1] - 0.04, centre[1]],
      this.dark,
    );
    for (const y of [0.41, 0.74, 1.07])
      this.box(
        'borrowed-light-mortar-joint',
        masonry,
        [width, 0.014, depth],
        [centre[0], y, centre[1]],
        this.dark,
      );
    this.collider(BORROWED_SCREEN);
  }

  dress(set: PbrSet, environment: THREE.Texture | null): void {
    for (const [material, slot] of [
      [this.brass, 'brass-polished'],
      [this.dark, 'brass-aged'],
      [this.stone, 'stone-floor'],
      [this.silver, 'stained-glass'],
    ] as const) {
      const source = set.materials.get(slot);
      if (!source) continue;
      material.map = source.map;
      material.normalMap = source.normalMap;
      material.normalScale.setScalar(0.12);
      material.roughnessMap = source.roughnessMap;
      material.envMap = environment;
      material.envMapIntensity = material === this.brass || material === this.silver ? 0.55 : 0.18;
      material.needsUpdate = true;
    }
  }

  private inscription(
    name: string,
    width: number,
    title: string,
    first: string,
    second: string,
  ): THREE.Mesh {
    const sign = new ClockInscription(name, width, title, first, second);
    this.resources.push(sign);
    this.object.add(sign.object);
    return sign.object;
  }

  private buildMirror(id: 0 | 1 | 2, art?: THREE.Object3D): Mirror {
    const [x, y, z] =
      id === 0 ? BORROWED_MIRRORS[0] : id === 1 ? BORROWED_MIRRORS[1] : BORROWED_REFLECTOR;
    const glass = new THREE.Group();
    glass.name = `borrowed-light-mirror-${id}`;
    glass.position.set(x, y, z);
    const shape = new THREE.CircleGeometry(0.237, 32);
    const face = new THREE.Mesh(shape, this.silver);
    face.name = `borrowed-light-mirror-face-${id}`;
    face.position.z = 0.016;
    const frame = new THREE.TorusGeometry(0.248, 0.025, 8, 32);
    const rim = new THREE.Mesh(frame, this.brass);
    rim.name = `borrowed-light-mirror-rim-${id}`;
    glass.add(rim, face);
    this.resources.push(shape, frame);
    const model = art?.getObjectByName('mirror_gimbal')?.clone(true);
    if (model) {
      model.rotation.x = Math.PI / 2;
      model.position.z = -0.31;
      model.scale.setScalar(1.68);
      glass.add(model);
    }
    this.object.add(glass);
    this.box(
      `borrowed-light-mirror-base-${id}`,
      this.object,
      [0.57, 0.16, 0.57],
      [x, 0.08, z],
      this.stone,
    );
    this.box(
      `borrowed-light-mirror-stand-${id}`,
      this.object,
      [0.23, y - 0.21, 0.23],
      [x, (y - 0.21) / 2, z],
      this.dark,
    );
    this.box(
      `borrowed-light-mirror-collar-${id}`,
      this.object,
      [0.31, 0.085, 0.31],
      [x, y - 0.255, z],
      this.brass,
    );
    const pick = this.inscription(
      `borrowed-light-turn-${id}`,
      id === 2 ? 0.58 : 0.47,
      id === 0 ? 'Mirror I' : id === 1 ? 'Mirror II' : 'Mirror III',
      id === 0 ? 'Turn toward II' : id === 1 ? 'Turn toward III' : 'Aim at seal',
      id === 0 ? 'Follow the beam' : 'Select to turn',
    );
    pick.position.set(x, y - (id === 2 ? 0.52 : 0.48), z + 0.288);
    for (const target of [face, rim, pick]) this.control(target, id);
    this.box(
      `borrowed-light-detent-dial-${id}`,
      this.object,
      [0.17, 0.17, 0.032],
      [x, y - 0.24, z + 0.203],
      this.dark,
    );
    const pointer = this.box(
      `borrowed-light-pointer-${id}`,
      this.object,
      [0.037, 0.125, 0.026],
      [x, y - 0.24, z + 0.229],
      this.brass,
    );
    this.collider({ min: [x - 0.285, 0, z - 0.285], max: [x + 0.285, y + 0.235, z + 0.285] });
    return {
      glass,
      label: pick,
      from: new THREE.Quaternion(),
      to: new THREE.Quaternion(),
      index: pointer,
    };
  }

  private buildReceiver(): void {
    const receiver = new THREE.Group();
    receiver.name = 'borrowed-light-receiver';
    receiver.position.fromArray(BORROWED_RECEIVER);
    const ring = new THREE.TorusGeometry(0.556, 0.018, 6, 40);
    const collar = new THREE.Mesh(ring, this.brass);
    collar.rotation.x = -Math.PI / 2;
    receiver.add(collar);
    this.object.add(receiver);
    this.resources.push(ring);
  }

  private buildGate(): void {
    const door = this.world.rooms[this.layout.gate.room].doors.find(
      (d) => d.id === this.layout.gate.door,
    );
    if (!door) throw Error('Borrowed Light recess doorway missing');
    this.gate.position.set(door.world[0], 0, door.world[1]);
    this.gate.rotation.y = FACING[door.facing];
    const w = door.width,
      h = DOOR_HEIGHT;
    this.box(
      'borrowed-light-recess-stone',
      this.leaf,
      [w - 0.044, h - 0.035, 0.148],
      [0, h / 2 - 0.014, 0],
      this.stone,
    );
    for (const y of [0.25, h - 0.28]) {
      this.box(
        'borrowed-light-recess-band',
        this.leaf,
        [w - 0.11, 0.09, 0.167],
        [0, y, 0],
        this.brass,
      );
    }
    this.box(
      'borrowed-light-recess-keymark',
      this.leaf,
      [0.19, 0.19, 0.179],
      [0, 1.27, 0],
      this.brass,
    ).rotation.z = Math.PI / 4;
    this.gate.add(this.leaf);
    this.world.roomGroups[this.layout.gate.room].attach(this.gate);
  }

  sync(state: BorrowedLightState, immediate = false): void {
    if (
      !immediate &&
      this.state.detents[0] === state.detents[0] &&
      this.state.detents[1] === state.detents[1] &&
      this.state.detents[2] === state.detents[2] &&
      this.state.reflector === state.reflector &&
      this.state.reflectorFound === state.reflectorFound &&
      this.state.relayFound === state.relayFound &&
      this.state.keyFound === state.keyFound &&
      this.state.relayInstalled === state.relayInstalled &&
      this.state.alignment === state.alignment &&
      this.state.open === state.open
    )
      return;
    this.state = state;
    this.mirrors[2].glass.visible = state.reflector === true;
    this.mirrors[2].label.visible = state.reflector === true;
    this.installLabel.visible = state.reflector !== true;
    this.looseReflector.visible = !state.reflectorFound;
    this.remoteParts.get('relay')?.traverse((node) => (node.visible = state.relayFound !== true));
    this.remoteParts.get('key')?.traverse((node) => (node.visible = state.keyFound !== true));
    this.paintRelay();
    const trace = traceBorrowedLight(this.seed, state.detents);
    this.aimAge = immediate || this.reducedMotion ? TURN_SECONDS : 0;
    for (const id of [0, 1, 2] as const) {
      const mirror = this.mirrors[id];
      mirror.from.copy(mirror.glass.quaternion);
      mirror.to.setFromUnitVectors(FORWARD, this.at.fromArray(trace.normals[id]));
      mirror.index.rotation.z = (-Math.PI * state.detents[id]) / 2;
    }
    this.aim();
    if (state.open && (immediate || this.reducedMotion)) {
      this.slide = 1;
      this.slideGate();
    }
  }

  update(dt: number): void {
    if (this.aimAge < TURN_SECONDS) {
      this.aimAge = Math.min(TURN_SECONDS, this.aimAge + dt);
      this.aim();
    }
    if (this.state.open && this.slide < 1) {
      this.slide = Math.min(1, this.slide + dt / SLIDE_SECONDS);
      this.slideGate();
    }
  }

  private aim(): void {
    const t = THREE.MathUtils.smoothstep(this.aimAge, 0, TURN_SECONDS);
    for (const id of [0, 1, 2] as const) {
      const { glass, from, to } = this.mirrors[id];
      glass.quaternion.slerpQuaternions(from, to, t);
      this.normals[id].copy(FORWARD).applyQuaternion(glass.quaternion);
    }
    this.drawBeam(
      traceBorrowedLightNormals(
        [this.normals[0].toArray(), this.normals[1].toArray(), this.normals[2].toArray()],
        this.state.reflector === true,
      ),
    );
  }

  private drawBeam(trace: BorrowedLightTrace): void {
    if (!borrowedLightRelayReady(this.seed, this.state)) {
      const [sky, first] = trace.points;
      trace = { ...trace, points: [sky, first], reachesReceiver: false };
    }
    for (const [i, beam] of this.beams.entries()) {
      const end = trace.points[i + 1];
      beam.visible = end !== undefined;
      if (!end) continue;
      this.low.fromArray(trace.points[i]);
      this.high.fromArray(end);
      this.delta.subVectors(this.high, this.low);
      beam.scale.set(0.017, this.delta.length(), 0.017);
      beam.quaternion.setFromUnitVectors(UP, this.delta.normalize());
      beam.position.copy(this.low).lerp(this.high, 0.5);
    }
    this.tipLight.position.fromArray(trace.points[trace.points.length - 1]);
    this.projected.visible =
      this.state.open && this.state.reflector === true && trace.reachesReceiver;
  }

  private slideGate(): void {
    this.leaf.position.y = -(DOOR_HEIGHT + 0.024) * THREE.MathUtils.smoothstep(this.slide, 0, 1);
    this.leaf.visible = this.slide < 1;
    if (this.slide === 1) this.world.setPuzzleGateOpen('borrowed-light', true, true);
  }

  pick(origin: THREE.Vector3, direction: THREE.Vector3): Pick | null {
    this.object.updateWorldMatrix(true, true);
    this.ray.set(origin, direction);
    this.ray.far = 4.1;
    const active: THREE.Mesh[] = [];
    for (const [mesh, { action, room }] of this.controls) {
      if (room !== this.world.current || !this.canOperate(action)) continue;
      mesh.updateWorldMatrix(true, false);
      active.push(mesh);
    }
    const [hit] = this.ray.intersectObjects(active, false);
    if (!hit) return null;
    const blocked = this.world.colliders[this.world.current].some((box) => {
      this.plane.min.fromArray(box.min);
      this.plane.max.fromArray(box.max);
      return (
        !this.plane.containsPoint(hit.point) &&
        this.ray.ray.intersectBox(this.plane, this.crossing) !== null &&
        this.crossing.distanceTo(origin) < hit.distance - 0.028
      );
    });
    const target = this.controls.get(hit.object as THREE.Mesh);
    return blocked || !target ? null : { action: target.action, distance: hit.distance };
  }

  private canOperate(action: BorrowedLightControl): boolean {
    if (this.state.open) return false;
    if (action === 'take-reflector') return !this.state.reflectorFound;
    if (action === 'take-relay') return this.state.relayFound !== true;
    if (action === 'take-key') return this.state.keyFound !== true;
    if (action === 'install-relay')
      return (
        this.state.relayInstalled !== true &&
        this.state.relayFound === true &&
        this.state.keyFound === true
      );
    if (action === 'align') return this.state.relayInstalled === true;
    if (action === 'install')
      return (
        this.state.reflectorFound === true &&
        !this.state.reflector &&
        borrowedLightRelayReady(this.seed, this.state)
      );
    return action !== 2 || this.state.reflector === true;
  }

  near(position: THREE.Vector3, reach: number): Pick | null {
    let closest: Pick | null = null;
    for (const [mesh, { action, room }] of this.controls) {
      if (room !== this.world.current || !this.canOperate(action)) continue;
      const distance = mesh.getWorldPosition(this.at).distanceTo(position);
      if (distance <= reach && (!closest || distance < closest.distance))
        closest = { action, distance };
    }
    return closest;
  }

  receiverPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.object.localToWorld(out.fromArray(BORROWED_RECEIVER));
  }

  gatePosition(out: THREE.Vector3): THREE.Vector3 {
    return this.gate.localToWorld(out.set(0, 0.98, 0.04));
  }

  dispose(): void {
    this.object.removeFromParent();
    this.gate.removeFromParent();
    for (const release of this.remove) release();
    for (const resource of this.resources) resource.dispose();
  }
}
