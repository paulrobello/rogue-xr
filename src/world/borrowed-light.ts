import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import {
  BORROWED_MIRRORS,
  BORROWED_RECEIVER,
  BORROWED_REFLECTOR,
  BORROWED_SCREEN,
  BORROWED_SKY,
  type BorrowedLightControl,
  type BorrowedLightState,
  type BorrowedLightTrace,
  borrowedLightAligned,
  borrowedLightAlignmentTarget,
  borrowedLightGlyph,
  borrowedLightRelayReady,
  readBorrowedLight,
  traceBorrowedLight,
  traceBorrowedLightNormals,
} from '../rules/borrowed-light.ts';
import type { Point } from '../sigil/types.ts';
import { makePlatePose, rayToPlate } from '../sigil-plate/projection.ts';
import { ClockInscription } from './clock-inscription.ts';
import { DOOR_HEIGHT, type FloorWorld } from './floor-world.ts';
import type { PbrSet } from './materials.ts';
import { OpticalRelay } from './optical-relay.ts';
import { findPuzzleMount } from './puzzle-placement.ts';
import { PuzzleTraceInk } from './puzzle-trace-ink.ts';

type Layout = NonNullable<FloorWorld['plan']['borrowedLight']>;
export type BorrowedLightAction = BorrowedLightControl | 'glyph' | 'trace';
type Pick = { readonly action: BorrowedLightAction; readonly distance: number };
type Resource = { dispose(): void };
type Mirror = {
  readonly glass: THREE.Group;
  readonly from: THREE.Quaternion;
  readonly to: THREE.Quaternion;
  readonly index: THREE.Mesh;
};

const FORWARD = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const FACING = { N: 0, E: -Math.PI / 2, S: Math.PI, W: Math.PI / 2 } as const;
const TURN_SECONDS = 0.23;
const SLIDE_SECONDS = 1.05;
const TRACE_RADIUS = 0.336;

function floorGlyph(seed: string): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const half = 256;
  canvas.width = canvas.height = half * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.translate(half, half);
  const spill = ctx.createRadialGradient(0, 0, 42, 0, 0, 245);
  spill.addColorStop(0, 'rgba(115,210,234,0.65)');
  spill.addColorStop(0.76, 'rgba(73,169,201,0.40)');
  spill.addColorStop(1, 'rgba(51,132,172,0)');
  ctx.fillStyle = spill;
  ctx.fillRect(-half, -half, canvas.width, canvas.height);
  ctx.strokeStyle = '#bbf1ed';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 229, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  borrowedLightGlyph(seed).forEach(({ x, y }, index) => {
    if (index === 0) ctx.moveTo(x * 340, -y * 340);
    else ctx.lineTo(x * 340, -y * 340);
  });
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#244b5a';
  ctx.lineWidth = 28;
  ctx.stroke();
  ctx.strokeStyle = '#e7ffff';
  ctx.lineWidth = 15;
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
  private readonly controls = new Map<THREE.Mesh, { action: BorrowedLightAction; room: number }>();
  private readonly relay?: OpticalRelay;
  private readonly remoteParts = new Map<'relay' | 'key' | 'reflector', THREE.Object3D>();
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
  private readonly reflectorSocket: THREE.Group;
  private readonly refractorControl: THREE.Mesh;
  private reflectorStatus?: CanvasLabel;
  private readonly beams: THREE.Mesh[];
  private readonly tipLight: THREE.Mesh;
  private readonly projected: THREE.Mesh;
  private readonly ink = new PuzzleTraceInk();
  private readonly traceFace: THREE.Mesh;
  private readonly traceHint: THREE.Mesh;
  private readonly traceInstructions: THREE.Mesh;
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
    this.buildSkylight();
    this.reflectorSocket = this.buildReflectorSocket();
    this.refractorControl = this.buildRefractorControl();
    this.buildRemotePart(layout.reflectorRoom, 'reflector', 'take-reflector', 'Refractor');
    if (this.state.alignment !== undefined) this.relay = this.buildRelay();
    this.buildReceiver();
    const reset = this.inscription(
      'borrowed-light-reset',
      0.75,
      'Borrowed Light',
      'Aim I and II at the fitted refractor',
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
    const map = floorGlyph(seed);
    const projectedGeometry = new THREE.CircleGeometry(0.556, 48);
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
    this.projected.name = 'borrowed-light-floor-glyph';
    this.projected.position.fromArray(BORROWED_RECEIVER).addScaledVector(UP, 0.009);
    this.projected.rotation.x = -Math.PI / 2;
    this.object.add(this.projected);
    this.control(this.projected, 'glyph');
    this.resources.push(this.ink);
    this.traceHint = this.gateSign('Light the floor seal', 'Copy the glyph it reveals');
    this.traceInstructions = this.gateSign(
      'Trace the floor glyph',
      'Pinch, hold the trigger or drag',
    );
    this.traceFace = this.buildGate();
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
    action: BorrowedLightAction,
    room = this.layout.opticsRoom,
  ): void {
    this.controls.set(mesh, { action, room });
  }

  private buildSkylight(): void {
    const [x, y, z] = BORROWED_SKY;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.154, 0.148, 0.045, 16), this.dark);
    body.name = 'borrowed-light-skylight-housing';
    body.position.set(x, y + 0.023, z);
    this.object.add(body);
    this.resources.push(body.geometry);
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.114, 0.146, 24), this.brass);
    rim.name = 'borrowed-light-skylight-rim';
    rim.rotation.x = Math.PI / 2;
    rim.position.fromArray(BORROWED_SKY);
    this.object.add(rim);
    this.resources.push(rim.geometry);
    const glass = new THREE.Mesh(
      new THREE.CircleGeometry(0.114, 24),
      new THREE.MeshBasicMaterial({ color: 0xa1d9ec, toneMapped: false }),
    );
    glass.name = 'borrowed-light-skylight-glass';
    glass.rotation.x = Math.PI / 2;
    glass.position.fromArray(BORROWED_SKY);
    this.object.add(glass);
    this.resources.push(glass.geometry, glass.material);
  }

  private buildReflectorSocket(): THREE.Group {
    const socket = new THREE.Group();
    socket.name = 'borrowed-light-reflector-socket';
    socket.position.fromArray(BORROWED_REFLECTOR);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.035, 8, 32), this.brass);
    ring.name = 'borrowed-light-empty-ring';
    socket.add(ring);
    this.resources.push(ring.geometry);
    for (const x of [-0.15, 0.15]) {
      this.box(
        'borrowed-light-socket-brace',
        socket,
        [0.052, 0.12, 0.065],
        [x, -0.19, 0],
        this.dark,
      );
    }
    const hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
    this.resources.push(hitMaterial);
    const hit = this.box(
      'borrowed-light-install',
      socket,
      [0.56, 0.5, 0.11],
      [0, 0, 0.055],
      hitMaterial,
    );
    this.control(hit, 'install');
    this.object.add(socket);
    return socket;
  }

  private buildRefractorControl(): THREE.Mesh {
    const [x, y, z] = BORROWED_REFLECTOR;
    const plate = this.box(
      'borrowed-light-fit-refractor',
      this.object,
      [0.61, 0.207, 0.08],
      [x, y - 0.48, z + 0.151],
      this.brass,
    );
    this.control(plate, 'install');
    if (typeof document !== 'undefined' && document.createElement('canvas').getContext('2d')) {
      const label = new CanvasLabel(816, 256, 0.575, false);
      label.mesh.name = 'borrowed-light-reflector-status';
      label.mesh.position.z = 0.041;
      plate.add(label.mesh);
      this.reflectorStatus = label;
      this.resources.push(label);
    }
    return plate;
  }

  private refractorHint(lastMirror: BorrowedLightTrace['lastMirror']): string {
    const { relayFound, keyFound, relayInstalled } = this.state;
    if (!borrowedLightRelayReady(this.seed, this.state)) {
      if (relayInstalled) return 'Match the key notch at the relay';
      if (relayFound && keyFound) return 'Seat the lens and key in the relay';
      if (relayFound) return 'Find the alignment key';
      if (keyFound) return 'Find the relay lens';
      return 'Find the relay lens and alignment key';
    }
    if (lastMirror === 0) return 'Aim Mirror I at Mirror II';
    if (lastMirror === 1) return 'Aim Mirror II at the refractor';
    return 'Aim the outgoing beam at the seal';
  }

  private paintRefractorControl(lastMirror: BorrowedLightTrace['lastMirror']): void {
    const ready = this.state.reflectorFound === true;
    const fitted = this.state.reflector === true;
    const opened = this.state.open;
    const aligned = borrowedLightAligned(this.seed, this.state);
    this.reflectorStatus?.draw((ctx, w, h) => {
      ctx.fillStyle = ready ? '#315d50' : '#28403b';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f8e3af';
      ctx.textAlign = 'center';
      ctx.font = 'bold 69px Georgia';
      if (opened) {
        ctx.fillText('Refractor Aligned', w / 2, 100, w - 56);
        ctx.font = '54px system-ui';
        ctx.fillText('The way is open', w / 2, 185, w - 48);
      } else if (aligned) {
        ctx.fillText('Glyph Revealed', w / 2, 100, w - 56);
        ctx.font = '54px system-ui';
        ctx.fillText('Select the floor glyph to copy it', w / 2, 185, w - 48);
      } else if (fitted) {
        ctx.fillText('Turn Refractor', w / 2, 77, w - 56);
        ctx.font = '51px system-ui';
        ctx.fillText(`Position ${this.state.detents[2] + 1} of 4`, w / 2, 148, w - 48);
        ctx.font = '43px system-ui';
        ctx.fillText(this.refractorHint(lastMirror), w / 2, 218, w - 48);
      } else {
        ctx.fillText(ready ? 'Fit Refractor' : 'Refractor Socket', w / 2, 99, w - 56);
        ctx.font = '54px system-ui';
        ctx.fillText(ready ? 'Select or grip here' : 'Find the refractor', w / 2, 185, w - 48);
      }
    });
  }

  private buildRelay(): OpticalRelay {
    const { relayRoom, keyRoom } = this.layout;
    const relay = new OpticalRelay(this.brass, this.silver);
    const x = (BORROWED_SCREEN.min[0] + BORROWED_SCREEN.max[0]) / 2;
    const z = BORROWED_SCREEN.max[2] + 0.35;
    relay.object.position.set(x, 0, z);
    this.object.add(relay.object);
    this.resources.push(relay);
    this.control(relay.socket, 'install-relay');
    this.control(relay.dial, 'align');
    this.collider({ min: [x - 0.354, 0, z - 0.165], max: [x + 0.354, 1.19, z + 0.165] });
    this.buildRemotePart(relayRoom, 'relay', 'take-relay', 'Borrowed Light Relay');
    this.buildRemotePart(keyRoom, 'key', 'take-key', 'Mirror Alignment Key', relay.pickupKey());
    return relay;
  }

  insertRelayKey(from: THREE.Vector3, arrive: () => void): boolean {
    if (!this.relay || !this.canOperate('install-relay')) return false;
    if (this.reducedMotion) arrive();
    else this.relay.insertKey(from, arrive);
    return true;
  }

  controlPosition(action: BorrowedLightControl, out: THREE.Vector3): THREE.Vector3 {
    for (const [mesh, control] of this.controls) {
      if (control.action === action && control.room === this.world.current)
        return mesh.getWorldPosition(out);
    }
    return this.object.getWorldPosition(out);
  }

  private buildRemotePart(
    room: number | undefined,
    id: 'relay' | 'key' | 'reflector',
    action: 'take-relay' | 'take-key' | 'take-reflector',
    title: string,
    key?: THREE.Group,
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
        : id === 'reflector'
          ? 'Fits Mirror III in the optics room'
          : 'Fits the optical relay',
      'Select to take',
    );
    // Timber hall rails stand 51 mm proud of the wall at this height and would cover a plate on it.
    sign.position.set(0, 0.28, 0.05);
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
    if (key) {
      key.position.set(0.04, 0.03, 0.19);
      key.rotation.set(-0.3, -0.95, -0.26);
      part.add(key);
    } else {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.12, 0.026, 8, 24),
        id === 'reflector' ? this.silver : this.brass,
      );
      ring.position.set(0, 0.061, 0.167);
      part.add(ring);
      this.resources.push(ring.geometry);
      const lens = new THREE.Mesh(
        id === 'relay'
          ? new THREE.SphereGeometry(0.105, 16, 8)
          : new THREE.CircleGeometry(0.123, 24),
        this.silver,
      );
      lens.position.copy(ring.position);
      if (id === 'relay') lens.scale.z = 0.22;
      else lens.position.z += 0.01;
      part.add(lens);
      this.resources.push(lens.geometry);
    }
    const hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
    this.resources.push(hitMaterial);
    const target = this.box(
      id === 'reflector' ? 'borrowed-light-loose-disk' : `borrowed-light-${id}`,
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
    this.control(face, id);
    this.control(rim, id);
    if (id !== 2) {
      const pick = this.inscription(
        `borrowed-light-turn-${id}`,
        0.47,
        id === 0 ? 'Mirror I' : 'Mirror II',
        id === 0 ? 'Turn toward II' : 'Turn toward III',
        id === 0 ? 'Follow the beam' : 'Select to turn',
      );
      pick.position.set(x, y - 0.48, z + 0.288);
      this.control(pick, id);
    }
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

  private gateSign(first: string, second: string): THREE.Mesh {
    const sign = new ClockInscription(
      'borrowed-light-seal-instructions',
      0.75,
      'Borrowed Light',
      first,
      second,
      'paper',
    );
    sign.object.position.set(0, 1.76, 0.105);
    this.leaf.add(sign.object);
    this.resources.push(sign);
    return sign.object;
  }

  private buildGate(): THREE.Mesh {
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
    const bezel = new THREE.Mesh(
      new THREE.RingGeometry(TRACE_RADIUS - 0.004, 0.36, 48),
      this.brass,
    );
    const face = new THREE.Mesh(new THREE.CircleGeometry(TRACE_RADIUS, 48), this.dark);
    face.name = 'borrowed-light-trace-face';
    face.position.set(0, 1.23, 0.104);
    bezel.position.copy(face.position).z += 0.002;
    this.ink.mesh.position.copy(face.position).z += 0.007;
    this.leaf.add(face, bezel, this.ink.mesh);
    this.resources.push(face.geometry, bezel.geometry);
    this.control(face, 'trace', this.layout.gate.room);
    this.gate.add(this.leaf);
    this.world.roomGroups[this.layout.gate.room].attach(this.gate);
    return face;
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
    if (state.open) this.ink.color(0xb1eea6);
    this.mirrors[2].glass.visible = state.reflector === true;
    this.control(this.refractorControl, state.reflector === true ? 2 : 'install');
    this.reflectorSocket.visible = state.reflector !== true;
    this.remoteParts.get('reflector')?.traverse((node) => (node.visible = !state.reflectorFound));
    this.remoteParts.get('relay')?.traverse((node) => (node.visible = state.relayFound !== true));
    this.remoteParts.get('key')?.traverse((node) => (node.visible = state.keyFound !== true));
    this.relay?.sync(
      state,
      borrowedLightAlignmentTarget(this.seed) + 1,
      borrowedLightRelayReady(this.seed, state),
      immediate || this.reducedMotion,
    );
    const trace = traceBorrowedLight(this.seed, state.detents);
    this.paintRefractorControl(trace.lastMirror);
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
    this.relay?.update(dt);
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
        borrowedLightRelayReady(this.seed, this.state),
      ),
    );
  }

  private drawBeam(trace: BorrowedLightTrace): void {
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
    this.projected.visible = this.state.reflector === true && trace.reachesReceiver;
    this.traceHint.visible = !this.projected.visible;
    this.traceInstructions.visible = this.projected.visible;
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

  private canOperate(action: BorrowedLightAction): boolean {
    if (action === 'glyph') return this.projected.visible;
    if (action === 'trace') return this.projected.visible && !this.state.open;
    if (this.state.open) return false;
    if (action === 'take-reflector') return !this.state.reflectorFound;
    if (action === 'take-relay') return this.state.relayFound !== true;
    if (action === 'take-key') return this.state.keyFound !== true;
    if (action === 'install-relay')
      return (
        this.relay?.inserting !== true &&
        this.state.relayInstalled !== true &&
        this.state.relayFound === true &&
        this.state.keyFound === true
      );
    if (action === 'align') return this.state.relayInstalled === true;
    if (action === 'install') return this.state.reflectorFound === true && !this.state.reflector;
    return action !== 2 || this.state.reflector === true;
  }

  get canTrace(): boolean {
    return this.canOperate('trace') && this.world.current === this.layout.gate.room;
  }

  begin(origin: THREE.Vector3, direction: THREE.Vector3): boolean {
    if (!this.canTrace || this.pick(origin, direction)?.action !== 'trace') return false;
    this.ink.begin();
    this.sample(origin, direction);
    return true;
  }

  sample(origin: THREE.Vector3, direction: THREE.Vector3): void {
    if (!this.ink.drawing || !this.canTrace) return;
    const face = this.pick(origin, direction);
    const center = this.traceFace.getWorldPosition(this.low);
    const normal = this.high.copy(FORWARD).transformDirection(this.traceFace.matrixWorld);
    const pose = makePlatePose(center, normal, TRACE_RADIUS);
    this.ink.sample(face?.action === 'trace' ? rayToPlate(pose, origin, direction, 0) : null);
  }

  finish(): readonly Point[] {
    return this.ink.finish();
  }

  cancel(): void {
    this.ink.cancel();
  }

  reject(): void {
    this.ink.color(0xf17860);
  }

  near(position: THREE.Vector3, reach: number): Pick | null {
    let closest: Pick | null = null;
    for (const [mesh, { action, room }] of this.controls) {
      if (
        action === 'trace' ||
        action === 'glyph' ||
        room !== this.world.current ||
        !this.canOperate(action)
      )
        continue;
      const distance =
        action === 'install' || mesh === this.refractorControl
          ? this.distanceToControlSurface(mesh, position)
          : mesh.getWorldPosition(this.at).distanceTo(position);
      if (distance <= reach && (!closest || distance < closest.distance))
        closest = { action, distance };
    }
    return closest;
  }

  private distanceToControlSurface(mesh: THREE.Mesh, position: THREE.Vector3): number {
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    if (!bounds) return Number.POSITIVE_INFINITY;
    const point = mesh.worldToLocal(this.at.copy(position)).clamp(bounds.min, bounds.max);
    return mesh.localToWorld(point).distanceTo(position);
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
