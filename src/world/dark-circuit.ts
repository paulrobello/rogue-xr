import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import { templateById } from '../content/rooms.ts';
import type { DoorRef } from '../floor/generate.ts';
import {
  CIRCUIT_COLUMNS,
  CIRCUIT_RECEIVERS,
  type CircuitTile,
  circuitLayout,
  circuitPower,
  type DarkCircuitState,
  readDarkCircuit,
} from '../rules/dark-circuit.ts';
import { fixtureBox, fixtureGeometry } from './fixture-geometry.ts';
import { DOOR_HEIGHT, type FloorWorld } from './floor-world.ts';
import type { InteriorPlacement } from './interior-furnishings.ts';
import { findPuzzleMount, wallSeat } from './puzzle-placement.ts';

const FACING_IN: Record<'N' | 'E' | 'S' | 'W', number> = {
  N: 0,
  E: -Math.PI / 2,
  S: Math.PI,
  W: Math.PI / 2,
};
const PITCH = 0.224;
const QUARTER = Math.PI / 2;
const LIVE = 0x79ffe2;
const IDLE = 0xca8046;
export const DARK_CIRCUIT_GATE_SECONDS = 0.95;

/** Independent switchboard and rack-driven grille. */
export class DarkCircuit {
  readonly object = new THREE.Group();
  readonly gate = new THREE.Group();
  private readonly board = new THREE.Group();
  private readonly tiles: THREE.Mesh[] = [];
  private readonly conductors: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly lamps: THREE.MeshStandardMaterial[] = [];
  private readonly angles: number[] = [];
  readonly leaf = new THREE.Group();
  private readonly labels: CanvasLabel[] = [];
  private progressLabel?: CanvasLabel;
  private readonly ray = new THREE.Raycaster();
  private readonly hitPoint = new THREE.Vector3();
  private readonly box = new THREE.Box3();
  private readonly obstacle = new THREE.Box3();
  private removeCollider?: () => void;
  private gateAge = 0;
  private state: DarkCircuitState;
  private readonly reducedMotion: boolean;
  private readonly roomIndex: number;
  private readonly network: readonly number[];

  constructor(
    private readonly world: FloorWorld,
    readonly layout: NonNullable<FloorWorld['plan']['darkCircuit']>,
    seed: string,
    reducedMotion: boolean,
    private readonly environment: THREE.Texture | null,
    furnishings: readonly InteriorPlacement[],
  ) {
    this.reducedMotion = reducedMotion;
    this.roomIndex = layout.switchboard;
    this.network = circuitLayout(seed);
    this.state = readDarkCircuit({ seed });
    this.object.name = 'dark-circuit-switchboard';
    this.board.name = 'dark-circuit-board';
    this.gate.name = 'dark-circuit-toothed-grille';
    this.leaf.name = 'dark-circuit-grille-leaf';
    this.mountBoard(furnishings);
    this.mountGate(layout.gate);
    this.sync(this.state, true);
  }

  get room(): number {
    return this.roomIndex;
  }

  get released(): boolean {
    return this.state.open && this.gateAge >= DARK_CIRCUIT_GATE_SECONDS;
  }

  private mountBoard(furnishings: readonly InteriorPlacement[]): void {
    let site = findPuzzleMount(
      this.world,
      [this.layout.switchboard],
      furnishings,
      'dark-circuit-switchboard',
      0.79,
      1.05,
      2.08,
    );
    if (!site) {
      const template = templateById(this.world.plan.rooms[this.roomIndex].templateId);
      const wall = template.doors.some(
        (door) => door.facing === 'S' && Math.abs(door.position[0]) < 2.1,
      )
        ? 'N'
        : 'S';
      site = wallSeat(this.world, this.roomIndex, wall);
    }
    this.board.position.copy(site.wallSurface);
    this.board.rotation.y = site.yaw;
    this.board.translateZ(0.075);
    this.object.add(this.board);
    this.world.roomGroups[this.layout.switchboard].add(this.object);
    this.buildSwitchboard();
    this.board.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3(
      new THREE.Vector3(-0.74, -0.56, -0.05),
      new THREE.Vector3(0.74, 0.56, 0.071),
    ).applyMatrix4(this.board.matrixWorld);
    this.removeCollider = this.world.addFixtureCollider(this.layout.switchboard, {
      min: bounds.min.toArray(),
      max: bounds.max.toArray(),
    });
  }

  private buildSwitchboard(): void {
    const brass = new THREE.MeshStandardMaterial({
      color: 0xd2964e,
      metalness: 0.65,
      roughness: 0.34,
      envMap: this.environment,
      envMapIntensity: 0.58,
      emissive: 0x462607,
      emissiveIntensity: 0.48,
    });
    const enamel = new THREE.MeshStandardMaterial({
      color: 0x1b393c,
      metalness: 0.35,
      roughness: 0.41,
      envMap: this.environment,
      envMapIntensity: 0.46,
      emissive: 0x102226,
      emissiveIntensity: 0.45,
    });
    const steel = new THREE.MeshStandardMaterial({
      color: 0x51676a,
      metalness: 0.45,
      roughness: 0.48,
      envMap: this.environment,
      envMapIntensity: 0.5,
      emissive: 0x162b2e,
      emissiveIntensity: 0.4,
    });
    const metal = [fixtureBox(1.48, 1.12, 0.1, 0, 0, 0)];
    const trim: THREE.BufferGeometry[] = [];
    const face = [fixtureBox(1.38, 1.02, 0.032, 0, 0, 0.061, 0.016)];
    const ring = (
      x: number,
      y: number,
      r: number,
      z: number,
      thickness: number,
    ): THREE.BufferGeometry => new THREE.TorusGeometry(r, thickness, 6, 28).translate(x, y, z);
    const cap = (x: number, y: number, r: number, z: number): THREE.BufferGeometry =>
      new THREE.CylinderGeometry(r, r * 1.12, 0.016, 8).rotateX(QUARTER).translate(x, y, z);
    for (const side of [-1, 1]) {
      trim.push(
        fixtureBox(0.034, 1.056, 0.051, side * 0.695, 0, 0.059, 0.009),
        fixtureBox(1.415, 0.034, 0.051, 0, side * 0.516, 0.059, 0.009),
        fixtureBox(1.28, 0.009, 0.009, 0, side * 0.36, 0.08),
      );
      for (const x of [-0.68, 0.68]) {
        trim.push(fixtureBox(0.098, 0.098, 0.052, x, side * 0.5, 0.074, 0.014));
        metal.push(cap(x, side * 0.5, 0.026, 0.102));
      }
      // Wound induction coils above and below the inlet.
      metal.push(fixtureBox(0.067, 0.218, 0.052, -0.562, side * 0.218, 0.101, 0.013));
      for (let i = -3; i <= 3; i++)
        trim.push(fixtureBox(0.114, 0.018, 0.064, -0.562, side * 0.218 + i * 0.024, 0.115, 0.008));
    }
    for (const [i, mask] of this.network.entries()) {
      const x = ((i % CIRCUIT_COLUMNS) - 1.5) * PITCH;
      const y = (1 - Math.floor(i / CIRCUIT_COLUMNS)) * PITCH;
      trim.push(ring(x, y, 0.097, 0.105, 0.007));
      const tile = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.1, 0.038, 32).rotateX(QUARTER),
        steel,
      );
      tile.position.set(x, y, 0.102);
      tile.name = `dark-circuit-tile-${i}`;
      this.board.add(tile);
      this.tiles.push(tile);
      face.push(new THREE.CircleGeometry(0.081, 32).translate(x, y, 0.122));
      const trace: THREE.BufferGeometry[] = [cap(0, 0, 0.027, 0.009)];
      for (let direction = 0; direction < 4; direction++) {
        if (!(mask & (1 << direction))) continue;
        trace.push(
          fixtureBox(0.03, PITCH / 2 - 0.002, 0.012, 0, PITCH / 4, 0.008, 0.004).rotateZ(
            -direction * QUARTER,
          ),
          fixtureBox(0.046, 0.014, 0.016, 0, 0.095, 0.009, 0.003).rotateZ(-direction * QUARTER),
        );
      }
      const conductor = new THREE.Mesh(
        fixtureGeometry(trace),
        new THREE.MeshBasicMaterial({ toneMapped: false }),
      );
      conductor.name = `dark-circuit-conductor-${i}`;
      conductor.position.set(x, y, 0.123);
      this.conductors.push(conductor);
      this.board.add(conductor);
      trim.push(cap(x, y, 0.013, 0.143));
    }

    const inlet = new THREE.MeshBasicMaterial({ color: LIVE, toneMapped: false });
    const bolt = new THREE.Shape();
    bolt.moveTo(0.015, 0.061);
    for (const [x, y] of [
      [-0.038, -0.008],
      [-0.008, -0.008],
      [-0.018, -0.061],
      [0.04, 0.01],
      [0.008, 0.01],
    ])
      bolt.lineTo(x, y);
    bolt.closePath();
    trim.push(ring(-0.562, 0, 0.084, 0.104, 0.012));
    this.board.add(
      new THREE.Mesh(
        fixtureGeometry([
          new THREE.ShapeGeometry(bolt).translate(-0.562, 0, 0.122),
          fixtureBox(0.037, 0.031, 0.014, -0.468, 0, 0.13),
        ]),
        inlet,
      ),
    );
    for (const [row] of CIRCUIT_RECEIVERS.entries()) {
      const y = (1 - row) * PITCH;
      const glass = new THREE.MeshStandardMaterial({
        color: 0x653c1a,
        roughness: 0.18,
        metalness: 0.18,
        envMap: this.environment,
        envMapIntensity: 0.48,
      });
      this.lamps.push(glass);
      trim.push(ring(0.562, y, 0.084, 0.106, 0.01), ring(0.562, y, 0.068, 0.114, 0.006));
      const lamp = new THREE.Mesh(
        fixtureGeometry([
          new THREE.SphereGeometry(0.062, 24, 12).scale(1, 1, 0.72).translate(0.562, y, 0.106),
          fixtureBox(0.06, 0.03, 0.014, 0.478, y, 0.13),
        ]),
        glass,
      );
      lamp.name = `dark-circuit-lamp-${row}`;
      this.board.add(lamp);
    }
    this.board.add(
      new THREE.Mesh(fixtureGeometry(metal), steel),
      new THREE.Mesh(fixtureGeometry(face), enamel),
      new THREE.Mesh(fixtureGeometry(trim), brass),
    );
    if (typeof document === 'undefined') return;
    const title = new CanvasLabel(1250, 120, 1.25);
    title.draw((ctx, w, h) => {
      ctx.fillStyle = '#ffdda0';
      ctx.font = 'bold 78px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('DARK CIRCUIT', w / 2, h / 2);
    });
    title.mesh.name = 'dark-circuit-title';
    title.mesh.position.set(0, 0.428, 0.084);
    const progress = new CanvasLabel(1250, 120, 1.25);
    progress.mesh.name = 'dark-circuit-progress';
    progress.mesh.position.set(0, -0.428, 0.084);
    this.board.add(title.mesh, progress.mesh);
    this.progressLabel = progress;
    this.labels.push(title, progress);
  }

  private mountGate(ref: DoorRef): void {
    const door = this.world.rooms[ref.room]?.doors.find((d) => d.id === ref.door);
    if (!door) throw new Error('Missing Dark Circuit gate doorway');
    this.gate.position.set(door.world[0], 0, door.world[1]);
    this.gate.rotation.y = FACING_IN[door.facing];
    this.gate.translateZ(0.14);
    this.world.roomGroups[ref.room].attach(this.gate);
    this.gate.add(this.leaf);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x4c5a5b,
      metalness: 0.65,
      roughness: 0.55,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc79548,
      metalness: 0.72,
      roughness: 0.38,
    });
    const halfWidth = door.width / 2;
    for (const x of [-halfWidth, halfWidth]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.08, DOOR_HEIGHT, 0.16), frameMat);
      jamb.position.set(x, DOOR_HEIGHT / 2, 0);
      this.gate.add(jamb);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(door.width + 0.08, 0.09, 0.16), frameMat);
    lintel.position.y = DOOR_HEIGHT;
    this.gate.add(lintel);
    for (let i = -5; i <= 5; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.043, DOOR_HEIGHT - 0.08, 0.057), frameMat);
      bar.position.set((i * (door.width - 0.18)) / 10, DOOR_HEIGHT / 2, 0);
      this.leaf.add(bar);
    }
    for (const y of [0.23, 1.23, DOOR_HEIGHT - 0.19]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(door.width - 0.105, 0.079, 0.082),
        brassMat,
      );
      rail.position.set(0, y, 0.019);
      this.leaf.add(rail);
    }
    for (let i = 0; i < 8; i++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.065, 0.09), brassMat);
      tooth.position.set(halfWidth - 0.15, 0.22 + i * 0.26, 0.05);
      this.leaf.add(tooth);
    }
  }

  sync(state: DarkCircuitState, immediate = false): void {
    const snap = immediate || this.reducedMotion;
    if (!state.open || !this.state.open) this.gateAge = 0;
    if (snap && state.open) this.gateAge = DARK_CIRCUIT_GATE_SECONDS;
    const { live, receivers } = circuitPower(this.network, state.turns);
    for (const [i, conductor] of this.conductors.entries()) {
      const delta = (state.turns[i] - this.state.turns[i] + 4) % 4;
      this.angles[i] = snap ? -state.turns[i] * QUARTER : this.angles[i] - delta * QUARTER;
      if (snap) conductor.rotation.z = this.angles[i];
      conductor.material.color.setHex(live.has(i) ? LIVE : IDLE);
    }
    for (const [i, lamp] of this.lamps.entries()) {
      lamp.emissive.setHex(receivers[i] ? 0xffcc58 : 0x3b1708);
      lamp.emissiveIntensity = receivers[i] ? 2.3 : 0.55;
    }
    const count = receivers.filter(Boolean).length;
    this.progressLabel?.draw((ctx, w, h) => {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = state.open ? '#88ffdc' : '#fff0c9';
      ctx.font = 'bold 55px system-ui, sans-serif';
      ctx.fillText(
        state.open
          ? 'All lamps lit · Grille unlocked'
          : `Turn the dials to light the lamps   ${count} / 3`,
        w / 2,
        h / 2,
        w - 10,
      );
    });
    this.state = state;
    this.poseGate();
  }

  update(dt: number): void {
    for (const [i, conductor] of this.conductors.entries()) {
      const remaining = conductor.rotation.z - this.angles[i];
      if (remaining > 0) conductor.rotation.z -= Math.min(remaining, dt * 12);
    }
    if (!this.state.open || this.released) return;
    this.gateAge = Math.min(DARK_CIRCUIT_GATE_SECONDS, this.gateAge + dt);
    this.poseGate();
  }

  private poseGate(): void {
    const progress = THREE.MathUtils.smoothstep(this.gateAge, 0, DARK_CIRCUIT_GATE_SECONDS);
    this.leaf.position.y = -(DOOR_HEIGHT + 0.05) * progress;
    this.leaf.visible = !this.released;
    this.world.setPuzzleGateOpen('dark-circuit', this.released, true);
  }

  pick(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
  ): { action: CircuitTile; distance: number } | null {
    if (this.world.current !== this.roomIndex || this.state.open) return null;
    this.ray.set(origin, direction);
    this.ray.far = 4;
    this.board.updateWorldMatrix(true, true);
    let best: { action: CircuitTile; distance: number } | null = null;
    for (const [i, tile] of this.tiles.entries()) {
      const hit = this.ray.intersectObject(tile, false)[0];
      if (hit && (!best || hit.distance < best.distance))
        best = { action: i as CircuitTile, distance: hit.distance };
    }
    if (!best) return null;
    for (const b of this.world.colliders[this.roomIndex] ?? []) {
      this.obstacle.min.fromArray(b.min);
      this.obstacle.max.fromArray(b.max);
      if (
        this.ray.ray.intersectBox(this.obstacle, this.hitPoint) &&
        this.hitPoint.distanceTo(origin) < best.distance - 0.02
      )
        return null;
    }
    return best;
  }

  near(point: THREE.Vector3, reach: number): { action: CircuitTile; distance: number } | null {
    if (this.world.current !== this.roomIndex || this.state.open) return null;
    let best: { action: CircuitTile; distance: number } | null = null;
    for (const [i, tile] of this.tiles.entries()) {
      const distance = this.box.setFromObject(tile).distanceToPoint(point);
      if (distance <= reach && (!best || distance < best.distance))
        best = { action: i as CircuitTile, distance };
    }
    return best;
  }

  soundPoint(action: CircuitTile | 'release'): THREE.Vector3 {
    if (action === 'release')
      return this.gate.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.2, 0));
    return this.tiles[action].getWorldPosition(new THREE.Vector3());
  }

  dispose(): void {
    this.removeCollider?.();
    this.object.removeFromParent();
    this.gate.removeFromParent();
    for (const label of this.labels) {
      label.mesh.removeFromParent();
      label.dispose();
    }
    const materials = new Set<THREE.Material>();
    for (const group of [this.board, this.gate]) {
      group.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        node.geometry.dispose();
        for (const material of Array.isArray(node.material) ? node.material : [node.material])
          materials.add(material);
      });
    }
    for (const material of materials) material.dispose();
  }
}
