import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import { PALETTE } from '../palette.ts';
import { dressFixture, fixtureBox, fixtureGeometry } from './fixture-geometry.ts';
import type { FloorWorld } from './floor-world.ts';
import type { InteriorPlacement } from './interior-furnishings.ts';
import type { PbrSet } from './materials.ts';
import { findPuzzleMount, kitPart } from './puzzle-placement.ts';

/** A wall-mounted lift with two sliding leaves and a destination call button. */
export class AstralLift {
  readonly object = new THREE.Group();
  readonly target: THREE.Object3D;
  private readonly label: CanvasLabel | null;
  private readonly ray = new THREE.Raycaster();
  private readonly materials = {
    dark: new THREE.MeshStandardMaterial({
      color: 0x574a42,
      metalness: 0.45,
      roughness: 0.58,
    }),
    walnut: new THREE.MeshStandardMaterial({
      color: 0xd3ad93,
      roughness: 0.65,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xf2cf91,
      metalness: 0.58,
      roughness: 0.46,
    }),
    glass: new THREE.MeshBasicMaterial({ color: PALETTE.candle, toneMapped: false }),
    interior: new THREE.MeshBasicMaterial({ color: 0x000000, fog: false, toneMapped: false }),
  };
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly leaves: THREE.Group[] = [];
  private removeCollider?: () => void;
  private opening = 0;

  private constructor(
    readonly world: FloorWorld,
    readonly room: number,
    readonly destination: 2 | 3,
    art: THREE.Object3D,
  ) {
    this.object.name = 'astral-lift';
    this.buildCase();

    this.target = kitPart(art, 'AstralLiftMedallion').clone(true);
    this.target.name = 'astral-lift-medallion';
    this.target.rotation.x = Math.PI / 2;
    this.target.scale.setScalar(0.19);
    this.target.position.set(0.69, 1.23, 0.284);
    this.object.add(this.target);

    this.label =
      typeof document === 'undefined' || !document.createElement('canvas').getContext('2d')
        ? null
        : new CanvasLabel(840, 176, 1.03, false);
    if (this.label) {
      this.label.draw((ctx, w, h) => {
        ctx.fillStyle = PALETTE.warmBlack;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#b9945e';
        ctx.lineWidth = 4;
        ctx.strokeRect(6, 6, w - 12, h - 12);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#dfb975';
        ctx.font = 'bold 40px Georgia';
        ctx.fillText('ASTRAL LIFT', w / 2, 51);
        ctx.fillStyle = '#f5dfb4';
        ctx.font = 'bold 53px Georgia';
        ctx.fillText(
          destination === 3 ? 'Ⅲ · Conservatory' : 'Ⅱ · Upper Works',
          w / 2,
          123,
          w - 40,
        );
      });
      this.label.mesh.name = 'astral-lift-destination';
      this.label.mesh.position.set(0, 2.201, 0.294);
      this.object.add(this.label.mesh);
    }
    this.open(0);
  }

  dress(set: PbrSet, environment: THREE.Texture | null): void {
    const { walnut, brass, dark } = this.materials;
    dressFixture(set, environment, [
      [walnut, 'walnut'],
      [brass, 'brass-polished'],
      [dark, 'brass-aged'],
    ]);
  }

  private buildCase(): void {
    const { dark, walnut, brass, interior } = this.materials;
    const jambs = [
      fixtureBox(1.84, 2.3, 0.055, 0, 1.15, 0.026),
      fixtureBox(1.84, 0.234, 0.279, 0, 2.204, 0.14, 0.016),
      fixtureBox(1.82, 0.031, 0.318, 0, 0.016, 0.137),
    ];
    const trim = [
      fixtureBox(1.24, 0.033, 0.057, 0, 2.073, 0.267, 0.007),
      fixtureBox(1.86, 0.025, 0.066, 0, 2.326, 0.264),
      fixtureBox(1.84, 0.013, 0.039, 0, 0.033, 0.278),
      new THREE.CylinderGeometry(0.095, 0.102, 0.016, 24)
        .rotateX(Math.PI / 2)
        .translate(0.69, 1.23, 0.276),
    ];
    const panels = [fixtureBox(1.15, 0.06, 0.024, 0, 2.06, 0.238)];
    for (const side of [-1, 1]) {
      const x = side * 0.751;
      jambs.push(
        fixtureBox(0.32, 2.09, 0.245, side * 0.76, 1.065, 0.127),
        fixtureBox(0.098, 2.065, 0.141, side * 0.557, 1.054, 0.221, 0.015),
      );
      panels.push(fixtureBox(0.272, 1.995, 0.059, x, 1.066, 0.246, 0.016));
      for (const y of [0.145, 1.994]) {
        trim.push(fixtureBox(0.383, 0.055, 0.045, side * 0.711, y, 0.274, 0.009));
        jambs.push(
          fixtureBox(0.38, 0.088, 0.037, side * 0.711, y + (y < 1 ? -0.066 : 0.066), 0.272, 0.008),
        );
      }
      for (const offset of [-0.035, 0.035])
        trim.push(fixtureBox(0.012, 1.805, 0.011, side * 0.557 + offset, 1.07, 0.292));
      for (const offset of [-0.109, 0.109])
        trim.push(fixtureBox(0.009, 1.8, 0.009, x + offset, 1.07, 0.277));
      this.buildLeaf(side);
    }
    this.fit(this.object, dark, jambs);
    this.fit(this.object, walnut, panels);
    this.fit(this.object, brass, trim);
    // The backing sits in front of the chair rail and behind the closed leaves.
    this.fit(this.object, interior, [fixtureBox(1.21, 2.11, 0.006, 0, 1.053, 0.125)]).name =
      'astral-lift-interior';
  }

  private buildLeaf(side: number): void {
    const leaf = new THREE.Group();
    leaf.name = side < 0 ? 'astral-lift-door-left' : 'astral-lift-door-right';
    const { walnut, dark, brass, glass } = this.materials;
    this.fit(leaf, walnut, [
      fixtureBox(0.501, 2.015, 0.076, 0, 0, 0, 0.007),
      fixtureBox(0.299, 0.662, 0.019, 0, -0.495, 0.053, 0.008),
    ]);
    this.fit(leaf, dark, [
      fixtureBox(0.343, 0.515, 0.017, 0, 0.683, 0.047, 0.008),
      fixtureBox(0.343, 0.708, 0.017, 0, -0.495, 0.047, 0.008),
    ]);
    const pull = -side * 0.13;
    const trim = [
      fixtureBox(0.013, 1.998, 0.014, -side * 0.239, 0, 0.043),
      fixtureBox(0.011, 1.961, 0.012, side * 0.202, 0, 0.042),
      fixtureBox(0.366, 0.538, 0.012, 0, 0.683, 0.043, 0.005),
      fixtureBox(0.366, 0.731, 0.012, 0, -0.495, 0.043, 0.005),
      new THREE.CylinderGeometry(0.017, 0.017, 0.25, 10).translate(pull, 0.117, 0.07),
      new THREE.TorusGeometry(0.106, 0.008, 5, 24).translate(0, 0.69, 0.059),
    ];
    for (const y of [0.009, 0.225])
      trim.push(
        new THREE.CylinderGeometry(0.025, 0.031, 0.033, 12)
          .rotateX(Math.PI / 2)
          .translate(pull, y, 0.052),
      );
    for (const y of [0.53, 0.85]) trim.push(fixtureBox(0.011, 0.11, 0.01, 0, y, 0.059));
    this.fit(leaf, brass, trim);
    const star = new THREE.Shape();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const r = i % 2 ? 0.027 : i % 4 ? 0.066 : 0.091;
      if (i === 0) star.moveTo(r, 0);
      else star.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    star.closePath();
    this.fit(leaf, glass, [new THREE.ShapeGeometry(star).translate(0, 0.69, 0.058)]);
    this.object.add(leaf);
    this.leaves.push(leaf);
  }

  private fit(
    parent: THREE.Group,
    material: THREE.Material,
    parts: THREE.BufferGeometry[],
  ): THREE.Mesh {
    const geometry = fixtureGeometry(parts);
    this.geometries.add(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  }

  static mount(
    world: FloorWorld,
    art: THREE.Object3D,
    destination: 2 | 3,
    props: readonly InteriorPlacement[] = [],
  ): AstralLift {
    const rooms =
      world.plan.liftRoom !== undefined
        ? [world.plan.liftRoom]
        : destination === 2
          ? [0]
          : [
              world.stairEntry?.room ?? 0,
              ...world.plan.rooms.filter((r) => !r.encounter).map((r) => r.index),
            ];
    const spot = findPuzzleMount(world, rooms, props, undefined, 0.94, 0.59, 2.34);
    if (!spot) throw Error('No accessible astral lift bay');
    const lift = new AstralLift(world, spot.room, destination, art);
    lift.object.position.copy(spot.wallSurface);
    lift.object.position.y = 0;
    lift.object.rotation.y = spot.yaw;
    world.roomGroups[spot.room].add(lift.object);
    lift.object.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(lift.object);
    lift.removeCollider = world.addFixtureCollider(spot.room, {
      min: bounds.min.toArray(),
      max: bounds.max.toArray(),
    });
    return lift;
  }

  open(fraction: number): void {
    this.opening = fraction;
    for (const [index, leaf] of this.leaves.entries())
      leaf.position.set((index === 0 ? -1 : 1) * (0.256 + 0.41 * fraction), 1.052, 0.179);
  }

  pick(origin: THREE.Vector3, direction: THREE.Vector3): { distance: number } | null {
    if (this.world.current !== this.room || this.opening > 0) return null;
    this.ray.set(origin, direction);
    this.ray.far = 3.5;
    const hit = this.ray.intersectObject(this.object, true)[0];
    if (!hit) return null;
    for (let node: THREE.Object3D | null = hit.object; node; node = node.parent)
      if (node === this.target || this.leaves.includes(node as THREE.Group))
        return { distance: hit.distance };
    return null;
  }

  dispose(): void {
    this.removeCollider?.();
    this.label?.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
    this.object.removeFromParent();
  }
}
