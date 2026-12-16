import * as THREE from 'three';
import { dispatchDestination, type StoredDispatchState } from '../rules/dispatch.ts';
import { ClockInscription } from './clock-inscription.ts';
import { dressFixture, fixtureBox, fixtureGeometry } from './fixture-geometry.ts';
import type { FloorWorld } from './floor-world.ts';
import { DOOR_HEIGHT } from './floor-world.ts';
import type { InteriorPlacement } from './interior-furnishings.ts';
import type { PbrSet } from './materials.ts';
import { findPuzzleMount, type PuzzleMount } from './puzzle-placement.ts';

type DispatchAction = 'turn' | 'send' | 'open';
export interface DispatchPick {
  readonly action: DispatchAction;
  readonly distance: number;
}

const CLOSED_Y = DOOR_HEIGHT / 2;
const OPEN_Y = -DOOR_HEIGHT / 2 - 0.05;
const ROUTE_X = [-0.34, 0, 0.34] as const;
const TRAVEL_SECONDS = 0.65;
// The authored carrier is 0.202 m long along the tube after its X rotation and 0.72 scale.
// Keep its front edge just inside the intake lip while it is at rest.
const SENDER_REST = 0.018;
const SENDER_BULKHEAD = -0.52;
const RECEIVER_BULKHEAD = -0.42;
const RECEIVER_REST = 0.018;
const STATION_STANDOFF = 0.32;
// Mounts read the wall at 1.48 m, but wainscot rails at tube height stand up to 40 mm proud of it.
const SOCKET_DEPTH = 0.068;
const TROUGH_HEIGHT = 1.05;
const TROUGH_RADIUS = 0.12;
const CAPSULE_SCALE = 0.72;
const CAPSULE_HEIGHT = TROUGH_HEIGHT - TROUGH_RADIUS + 0.076 * CAPSULE_SCALE;

export class DispatchRoom {
  readonly object = new THREE.Group();
  readonly reply = new THREE.Group();
  private readonly storage = new THREE.Group();
  private readonly gate = new THREE.Group();
  private readonly selectorNeedle = new THREE.Group();
  private readonly routeMarker = new THREE.Group();
  private readonly sendButton = new THREE.Group();
  private readonly replyCapsule = new THREE.Group();
  private readonly travelCapsule = new THREE.Group();
  private readonly controls: { node: THREE.Object3D; action: DispatchAction }[] = [];
  private readonly resources: { dispose(): void }[] = [];
  private readonly releases: (() => void)[] = [];
  private readonly ray = new THREE.Raycaster();
  private readonly box = new THREE.Box3();
  private readonly point = new THREE.Vector3();
  private readonly iron = new THREE.MeshStandardMaterial({
    color: 0x635a51,
    metalness: 0.65,
    roughness: 0.48,
  });
  private readonly copper = new THREE.MeshStandardMaterial({
    color: 0xe7b16f,
    metalness: 0.58,
    roughness: 0.42,
  });
  private readonly conduit = this.copper.clone();
  private readonly recess = new THREE.MeshBasicMaterial({ color: 0x0d0b08 });
  private readonly wood = new THREE.MeshStandardMaterial({ color: 0xb9957f, roughness: 0.61 });
  private readonly signal = new THREE.MeshBasicMaterial({ color: 0x246f7a });
  private readonly button = new THREE.MeshStandardMaterial({
    color: 0xa74336,
    metalness: 0.32,
    roughness: 0.48,
  });
  private state: StoredDispatchState = { route: 0, sent: false, opened: false };
  private travel = 0;
  private replyTravel = 0;
  private returned = false;

  static mount(
    world: FloorWorld,
    art: THREE.Object3D,
    seed: string,
    reducedMotion: boolean,
    props: readonly InteriorPlacement[] = [],
  ): DispatchRoom | null {
    const layout = world.plan.dispatchRoom;
    if (!layout) return null;
    const door = world.rooms[layout.source.room].doors.find(
      (door) => door.id === layout.source.door,
    );
    const source = findPuzzleMount(
      world,
      [layout.source.room],
      props,
      'dispatch-send',
      0.74,
      1.4,
      1.58,
    );
    const reply = findPuzzleMount(
      world,
      [layout.replyRoom],
      props,
      'dispatch-return',
      0.57,
      1.2,
      1.58,
    );
    const selector = art.getObjectByName('pipe_selector');
    const capsule = art.getObjectByName('carrier_capsule');
    if (!door || !source || !reply || !selector || !capsule) return null;
    const dispatch = new DispatchRoom(world, layout, reducedMotion);
    dispatch.buildSender(selector, capsule);
    dispatch.buildReturn(capsule, dispatchDestination(seed) + 1);
    dispatch.place(dispatch.object, source);
    dispatch.place(dispatch.reply, reply);
    dispatch.buildGate(door);
    const storage = findPuzzleMount(
      world,
      [layout.vaultRoom],
      props,
      'dispatch-storage',
      0.58,
      0.95,
      1.55,
    );
    if (storage) {
      dispatch.buildStorage(capsule);
      dispatch.place(dispatch.storage, storage);
    }
    return dispatch;
  }

  private constructor(
    private readonly world: FloorWorld,
    private readonly layout: NonNullable<FloorWorld['plan']['dispatchRoom']>,
    private readonly reducedMotion: boolean,
  ) {
    this.conduit.side = THREE.DoubleSide;
    this.resources.push(
      this.iron,
      this.copper,
      this.conduit,
      this.recess,
      this.wood,
      this.signal,
      this.button,
    );
  }

  private block(
    parent: THREE.Object3D,
    dimensions: readonly [number, number, number],
    center: readonly [number, number, number],
    material: THREE.Material,
  ): void {
    const geometry = new THREE.BoxGeometry(...dimensions);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.fromArray(center);
    parent.add(mesh);
    this.resources.push(geometry);
  }

  private plate(parent: THREE.Object3D, plate: ClockInscription, y: number, z: number): void {
    plate.object.position.set(0, y, z);
    parent.add(plate.object);
    this.resources.push(plate);
  }

  private casting(
    parent: THREE.Group,
    material: THREE.Material,
    parts: THREE.BufferGeometry[],
  ): void {
    const geometry = fixtureGeometry(parts);
    this.resources.push(geometry);
    parent.add(new THREE.Mesh(geometry, material));
  }

  private buildCabinet(parent: THREE.Group, width: number, depth: number, top: number): void {
    const sender = parent === this.object;
    const front = depth / 2;
    const topWidth = parent === this.storage ? 1.16 : sender ? 1.42 : 1.14;
    const topDepth = parent === this.storage ? 0.46 : sender ? 0.54 : 0.49;
    const doorWidth = width / 2 - 0.093;
    const wood = [fixtureBox(width, top - 0.065, depth, 0, (top - 0.065) / 2, 0, 0.014)];
    const iron = [
      fixtureBox(topWidth, 0.08, topDepth, 0, top - 0.04, 0, 0.014),
      fixtureBox(width + 0.018, 0.094, depth + 0.016, 0, 0.055, 0, 0.009),
    ];
    const trim = [
      fixtureBox(width + 0.024, 0.016, depth + 0.03, 0, top - 0.085, 0),
      fixtureBox(width + 0.022, 0.014, depth + 0.024, 0, 0.11, 0),
    ];
    for (const side of [-1, 1]) {
      const x = side * (width / 4 - 0.024);
      const h = top - 0.292;
      const y = top / 2 + 0.017;
      iron.push(fixtureBox(doorWidth + 0.027, h + 0.024, 0.011, x, y, front + 0.003));
      wood.push(fixtureBox(doorWidth, h, 0.019, x, y, front + 0.009, 0.008));
      trim.push(
        fixtureBox(0.025, top - 0.21, 0.023, side * (width / 2 - 0.042), y, front + 0.005, 0.005),
        new THREE.CylinderGeometry(0.017, 0.025, 0.014, 10)
          .rotateX(Math.PI / 2)
          .translate(side * 0.063, y + 0.095, front + 0.022),
      );
      for (const height of [y - 0.164, y + 0.164])
        trim.push(
          fixtureBox(0.062, 0.029, 0.009, side * (width / 2 - 0.08), height, front + 0.019),
        );
      if (parent === this.storage) continue;
      const cheek = width / 2 - 0.2;
      const center = side * (0.18 + cheek / 2);
      iron.push(fixtureBox(cheek, 0.61, 0.088, center, 1.157, -0.19, 0.021));
      wood.push(fixtureBox(cheek - 0.058, 0.548, 0.024, center, 1.157, -0.142, 0.01));
      trim.push(fixtureBox(cheek - 0.012, 0.031, 0.104, center, 0.897, -0.178, 0.008));
    }
    if (sender) {
      for (const [x, y, r] of [
        [-0.22, 1.1, 0.114],
        [0.43, 0.99, 0.112],
      ]) {
        iron.push(
          new THREE.CylinderGeometry(r, r + 0.01, 0.069, 24)
            .rotateX(Math.PI / 2)
            .translate(x, y, -0.125),
        );
        trim.push(new THREE.TorusGeometry(r, 0.008, 5, 24).translate(x, y, -0.094));
      }
    }
    this.casting(parent, this.wood, wood);
    this.casting(parent, this.iron, iron);
    this.casting(parent, this.copper, trim);
  }

  private buildSender(selector: THREE.Object3D, capsule: THREE.Object3D): void {
    this.object.name = 'dispatch-room';
    this.buildCabinet(this.object, 1.34, 0.46, 0.8725);
    const manifold = selector.clone(true);
    manifold.name = 'dispatch-selector';
    manifold.position.set(-0.22, 1.1, -0.1);
    manifold.rotation.x = Math.PI / 2;
    manifold.scale.setScalar(0.79);
    const pointer = manifold.getObjectByName('pointer');
    if (pointer) {
      this.selectorNeedle.add(pointer);
      manifold.add(this.selectorNeedle);
    }
    this.object.add(manifold);
    this.controls.push({ node: manifold, action: 'turn' });
    this.routeMarker.position.set(ROUTE_X[0], 1.36, -0.11);
    this.block(this.routeMarker, [0.195, 0.028, 0.045], [0, 0, 0], this.signal);
    this.object.add(this.routeMarker);
    this.plate(
      this.object,
      new ClockInscription(
        'dispatch-route-scale',
        1.06,
        'Pneumatic dispatch',
        '1                 2                 3',
        'Find the return slip. Set its route, then Send.',
      ),
      1.49,
      -0.12,
    );
    this.sendButton.name = 'dispatch-send';
    this.sendButton.position.set(0.43, 0.99, -0.075);
    const plunger = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.12, 16), this.button);
    plunger.name = 'dispatch-send-plunger';
    plunger.rotation.x = Math.PI / 2;
    plunger.position.z = -0.005;
    this.sendButton.add(plunger);
    this.resources.push(plunger.geometry);
    const escutcheon = new THREE.Mesh(new THREE.TorusGeometry(0.103, 0.012, 6, 24), this.copper);
    escutcheon.name = 'dispatch-send-escutcheon';
    escutcheon.position.z = 0.045;
    this.sendButton.add(escutcheon);
    this.resources.push(escutcheon.geometry);
    const arrow = new THREE.Shape();
    arrow.moveTo(-0.052, -0.012);
    arrow.lineTo(0.006, -0.012);
    arrow.lineTo(0.006, -0.043);
    arrow.lineTo(0.06, 0);
    arrow.lineTo(0.006, 0.043);
    arrow.lineTo(0.006, 0.012);
    arrow.lineTo(-0.052, 0.012);
    arrow.closePath();
    this.casting(this.sendButton, this.copper, [
      new THREE.ExtrudeGeometry(arrow, { depth: 0.006, bevelEnabled: false }).translate(
        0,
        0,
        0.054,
      ),
    ]);
    this.object.add(this.sendButton);
    this.controls.push({ node: this.sendButton, action: 'send' });
    this.travelCapsule.name = 'dispatch-travel-capsule';
    this.travelCapsule.add(capsule.clone(true));
    this.travelCapsule.position.set(0.02, CAPSULE_HEIGHT, SENDER_REST);
    this.travelCapsule.rotation.x = Math.PI / 2;
    this.travelCapsule.scale.setScalar(CAPSULE_SCALE);
    this.object.add(this.travelCapsule);
    this.fitCarrierTube(this.object, 'dispatch-intake', 0.02, 0.22);
  }

  private fitCarrierTube(parent: THREE.Group, name: string, x: number, front: number): void {
    const back = -STATION_STANDOFF + 0.012;
    const y = TROUGH_HEIGHT;
    const radius = TROUGH_RADIUS;
    const trough = new THREE.CylinderGeometry(
      radius,
      radius,
      front - back,
      24,
      1,
      true,
      -Math.PI / 2 - 0.18,
      Math.PI + 0.36,
    ).rotateX(Math.PI / 2);
    const tube = new THREE.Mesh(trough, this.conduit);
    tube.name = name;
    tube.position.set(x, y, (back + front) / 2);
    parent.add(tube);
    this.resources.push(trough);

    // The carrier route continues into a dark wall socket instead of ending flush in the counter.
    const socket = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.985, radius * 0.985, SOCKET_DEPTH, 24).rotateX(
        Math.PI / 2,
      ),
      this.recess,
    );
    socket.name = `${name}-wall-recess`;
    socket.position.set(x, y, back - 0.017 + SOCKET_DEPTH / 2);
    parent.add(socket);
    this.resources.push(socket.geometry);
    const flange = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 1.12, 0.018, 8, 24),
      this.copper,
    );
    flange.name = `${name}-wall-flange`;
    // Corridor rails cross the flange's lower rim 40 mm proud of the measured wall plane.
    flange.position.set(x, y, back + 0.04);
    parent.add(flange);
    this.resources.push(flange.geometry);

    const cuffGeometry = new THREE.CylinderGeometry(radius, radius, 0.085, 24, 1, true).rotateX(
      Math.PI / 2,
    );
    const cuff = new THREE.Mesh(cuffGeometry, this.conduit);
    cuff.position.set(x, y, back + 0.045);
    parent.add(cuff);
    this.resources.push(cuffGeometry);
    const cradle = new THREE.Shape();
    cradle.moveTo(-0.174, -0.19);
    cradle.lineTo(-0.16, -0.145);
    cradle.lineTo(-0.14, -0.035);
    // Keep the three-millimetre bevel and its chords outside the bore.
    cradle.absarc(0, 0, radius + 0.004, Math.PI + 0.3, 2 * Math.PI - 0.3, false);
    cradle.lineTo(0.14, -0.035);
    cradle.lineTo(0.16, -0.145);
    cradle.lineTo(0.174, -0.19);
    cradle.closePath();
    const feet: THREE.BufferGeometry[] = [];
    const fittings: THREE.BufferGeometry[] = [];
    for (const z of [back + 0.084, front - 0.035])
      fittings.push(new THREE.TorusGeometry(radius, 0.016, 8, 24).translate(x, y, z));
    for (const z of [-0.108, front - 0.09]) {
      feet.push(
        new THREE.ExtrudeGeometry(cradle, {
          depth: 0.044,
          curveSegments: 8,
          bevelSegments: 1,
          bevelThickness: 0.004,
          bevelSize: 0.003,
        }).translate(x, y, z - 0.022),
      );
      for (const side of [-1, 1])
        fittings.push(
          new THREE.CylinderGeometry(0.014, 0.016, 0.011, 6)
            .rotateX(Math.PI / 2)
            .translate(x + side * 0.125, y - 0.114, z + 0.029),
        );
    }
    feet.push(
      fixtureBox(
        0.367,
        0.03,
        parent === this.object ? 0.47 : 0.39,
        x,
        0.874,
        parent === this.object ? 0.07 : 0.03,
        0.008,
      ),
    );
    this.casting(parent, this.iron, feet);
    this.casting(parent, this.copper, fittings);
  }

  private buildReturn(capsule: THREE.Object3D, route: number): void {
    this.reply.name = 'dispatch-reply-station';
    this.buildCabinet(this.reply, 1.04, 0.43, 0.86);
    this.plate(
      this.reply,
      new ClockInscription(
        'dispatch-routing-slip',
        1.0,
        'Return Work Order',
        `Route ${route}`,
        'Open the hatch when the capsule returns.',
        'paper',
      ),
      1.31,
      -0.12,
    );
    this.replyCapsule.name = 'dispatch-capsule';
    this.replyCapsule.add(capsule.clone(true));
    this.replyCapsule.position.set(0, CAPSULE_HEIGHT, RECEIVER_REST);
    this.replyCapsule.rotation.x = Math.PI / 2;
    this.replyCapsule.scale.setScalar(CAPSULE_SCALE);
    this.replyCapsule.visible = false;
    this.reply.add(this.replyCapsule);
    this.fitCarrierTube(this.reply, 'dispatch-delivery', 0, 0.22);
    this.controls.push({ node: this.replyCapsule, action: 'open' });
  }

  private place(object: THREE.Group, mount: PuzzleMount): void {
    object.position.copy(mount.wallSurface).setY(0);
    object.rotation.y = mount.yaw;
    object.translateZ(STATION_STANDOFF);
    this.world.roomGroups[mount.room].add(object);
    object.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(object);
    this.releases.push(
      this.world.addFixtureCollider(mount.room, {
        min: bounds.min.toArray(),
        max: bounds.max.toArray(),
      }),
    );
  }

  private buildStorage(capsule: THREE.Object3D): void {
    this.storage.name = 'dispatch-vault-storage';
    this.buildCabinet(this.storage, 1.13, 0.41, 1.085);
    this.plate(
      this.storage,
      new ClockInscription(
        'dispatch-vault-plate',
        0.97,
        'Dispatch Vault',
        'Clockwork Spire',
        'Pneumatic carriers',
      ),
      1.42,
      -0.19,
    );
    for (const position of [-0.32, 0, 0.32]) {
      const spare = capsule.clone(true);
      spare.position.set(position, 1.085, 0.07);
      spare.rotation.y = Math.PI / 4;
      this.storage.add(spare);
    }
  }

  private buildGate(door: FloorWorld['rooms'][number]['doors'][number]): void {
    this.gate.name = 'dispatch-vault-shutter';
    this.gate.position.set(door.world[0], CLOSED_Y, door.world[1]);
    this.gate.rotation.y = { N: 0, E: -Math.PI / 2, S: Math.PI, W: Math.PI / 2 }[door.facing];
    this.block(this.gate, [door.width - 0.036, DOOR_HEIGHT, 0.085], [0, 0, 0], this.iron);
    for (const side of [-1, 1]) {
      this.block(
        this.gate,
        [0.1, DOOR_HEIGHT, 0.13],
        [side * (door.width / 2 - 0.075), 0, 0],
        this.copper,
      );
    }
    this.world.roomGroups[this.layout.source.room].attach(this.gate);
  }

  dress(set: PbrSet, environment: THREE.Texture | null = null): void {
    dressFixture(set, environment, [
      [this.wood, 'walnut'],
      [this.iron, 'brass-aged'],
      [this.copper, 'brass-polished'],
      [this.conduit, 'brass-polished'],
      [this.button, 'brass-aged'],
    ]);
  }

  private availableControl(action: DispatchAction): boolean {
    return action === 'open'
      ? this.world.current === this.layout.replyRoom &&
          this.state.sent &&
          !this.state.opened &&
          this.replyTravel === 0
      : this.world.current === this.layout.source.room && !this.state.sent;
  }

  pick(origin: THREE.Vector3, direction: THREE.Vector3): DispatchPick | null {
    const ready = this.controls.filter(
      ({ node, action }) =>
        this.availableControl(action) &&
        !!node.parent &&
        node.parent.worldToLocal(this.point.copy(origin)).z >= -0.28,
    );
    if (!ready.length) return null;
    this.ray.set(origin, direction);
    this.ray.far = 4;
    const [hit] = this.ray.intersectObjects(
      ready.map(({ node }) => node),
      true,
    );
    if (!hit) return null;
    for (const wall of this.world.colliders[this.world.current]) {
      this.box.min.fromArray(wall.min);
      this.box.max.fromArray(wall.max);
      if (
        !this.box.containsPoint(hit.point) &&
        this.ray.ray.intersectBox(this.box, this.point) &&
        this.point.distanceTo(origin) < hit.distance - 0.035
      )
        return null;
    }
    const control = ready.find(({ node }) => node.getObjectById(hit.object.id));
    return control ? { action: control.action, distance: hit.distance } : null;
  }

  near(hand: THREE.Vector3, reach: number): DispatchPick | null {
    let nearest: DispatchPick | null = null;
    for (const { node, action } of this.controls) {
      if (!this.availableControl(action)) continue;
      const distance = this.box.setFromObject(node).distanceToPoint(hand);
      if (distance <= reach && (!nearest || distance < nearest.distance))
        nearest = { action, distance };
    }
    return nearest;
  }

  sendFeedback(returned: boolean): void {
    this.returned = returned;
    this.travel = TRAVEL_SECONDS;
    if (!returned && !this.reducedMotion) {
      this.replyCapsule.visible = false;
      this.replyCapsule.position.z = RECEIVER_BULKHEAD;
      this.replyTravel = TRAVEL_SECONDS * 2;
    }
    this.signal.color.setHex(returned ? 0xc14636 : 0x8adbe5);
  }

  sync(state: StoredDispatchState, immediate = false): void {
    this.state = state;
    this.replyCapsule.visible = state.sent && !state.opened;
    if (immediate || this.reducedMotion) {
      this.routeMarker.position.x = ROUTE_X[state.route];
      this.selectorNeedle.rotation.y = -state.route * (Math.PI / 2);
      this.gate.position.y = state.opened ? OPEN_Y : CLOSED_Y;
      this.gate.visible = !state.opened;
      this.travelCapsule.visible = !state.sent;
    }
  }

  openingPosition(target: THREE.Vector3): THREE.Vector3 {
    return this.gate.getWorldPosition(target).setY(CLOSED_Y);
  }

  update(dt: number): void {
    if (!(dt > 0)) return;
    if (!this.reducedMotion) {
      this.routeMarker.position.x = THREE.MathUtils.damp(
        this.routeMarker.position.x,
        ROUTE_X[this.state.route],
        14,
        dt,
      );
      this.selectorNeedle.rotation.y = THREE.MathUtils.damp(
        this.selectorNeedle.rotation.y,
        -this.state.route * (Math.PI / 2),
        14,
        dt,
      );
      if (this.state.opened && this.gate.visible) {
        this.gate.position.y = THREE.MathUtils.damp(this.gate.position.y, OPEN_Y, 9, dt);
        if (this.gate.position.y <= -DOOR_HEIGHT / 2) this.gate.visible = false;
      }
    }
    if (this.travel > 0) {
      this.travel = Math.max(0, this.travel - dt);
      if (!this.reducedMotion) {
        const fraction = 1 - this.travel / TRAVEL_SECONDS;
        this.sendButton.position.z = -0.075 - 0.055 * Math.sin(Math.PI * Math.min(fraction * 2, 1));
        const distance = this.returned ? Math.sin(fraction * Math.PI) : fraction;
        this.travelCapsule.position.z = THREE.MathUtils.lerp(
          SENDER_REST,
          SENDER_BULKHEAD,
          distance,
        );
        this.travelCapsule.visible = this.travel > 0 || this.returned;
      }
      if (this.travel === 0) this.signal.color.setHex(this.state.sent ? 0x55968d : 0x246f7a);
    }
    if (this.replyTravel > 0) {
      this.replyTravel = Math.max(0, this.replyTravel - dt);
      const fraction = 1 - Math.min(this.replyTravel / TRAVEL_SECONDS, 1);
      this.replyCapsule.visible = fraction > 0 && this.state.sent && !this.state.opened;
      this.replyCapsule.position.z = THREE.MathUtils.lerp(
        RECEIVER_BULKHEAD,
        RECEIVER_REST,
        fraction,
      );
    }
  }

  dispose(): void {
    for (const release of this.releases) release();
    this.object.removeFromParent();
    this.reply.removeFromParent();
    this.storage.removeFromParent();
    this.gate.removeFromParent();
    for (const resource of this.resources) resource.dispose();
  }
}
