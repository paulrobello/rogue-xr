import * as THREE from 'three';
import type { GearId, StoredCalibrationState } from '../rules/calibration.ts';
import type { FloorWorld } from './floor-world.ts';
import type { InteriorPlacement } from './interior-furnishings.ts';
import { findPuzzleMount, kitPart } from './puzzle-placement.ts';

export type CalibrationGearPick = { readonly id: GearId; readonly distance: number };
const GEARS = ['gear_small', 'gear_medium', 'gear_large'] as const;
const IDS = [0, 1, 2] as const;

export class CalibrationGearCache {
  private readonly ray = new THREE.Ray();
  private readonly obstacle = new THREE.Box3();
  private readonly hit = new THREE.Vector3();

  static mount(
    world: FloorWorld,
    tools: THREE.Object3D,
    props: readonly InteriorPlacement[],
    benchRoom: number,
  ): CalibrationGearCache {
    const entry = world.stairEntry?.room ?? 0;
    const reachable = new Set([entry]);
    for (const room of reachable) {
      for (const edge of world.plan.connections) {
        if (edge.puzzleGate) continue;
        const [a, b] = edge;
        if (a.room === room) reachable.add(b.room);
        else if (b.room === room) reachable.add(a.room);
      }
    }
    const rooms = world.plan.rooms.filter(
      ({ index, role }) => reachable.has(index) && role !== 'guardian',
    );
    const used = new Set([benchRoom]);
    const pickupSites = IDS.map((id) => {
      const remaining = rooms.filter(({ index }) => !used.has(index));
      const mount = (candidates: readonly number[]) =>
        findPuzzleMount(world, candidates, props, `calibration-gear-${id}`, 0.25, 0.42);
      const site =
        mount(remaining.filter((room) => !room.encounter).map((room) => room.index)) ??
        mount(remaining.map((room) => room.index));
      if (!site) throw Error(`No accessible Upper Works mount for gear ${id}`);
      used.add(site.room);
      return { id, site };
    });
    const pickups = pickupSites.map(({ id, site }) => {
      const mount = new THREE.Group();
      mount.name = `calibration-gear-cache-${id}`;
      mount.position.copy(site.wallSurface);
      mount.rotation.y = site.yaw;
      const gear = kitPart(tools, GEARS[id]).clone(true);
      gear.name = `calibration-loose-gear-${id}`;
      gear.position.z = 0.075;
      gear.rotation.x = Math.PI / 2;
      gear.scale.setScalar(0.62);
      mount.add(gear);
      world.roomGroups[site.room].add(mount);
      mount.updateWorldMatrix(true, true);
      return {
        id,
        room: site.room,
        mount,
        bounds: new THREE.Box3().setFromObject(gear).expandByScalar(0.02),
      };
    });
    return new CalibrationGearCache(world, pickups);
  }

  private constructor(
    private readonly world: FloorWorld,
    private readonly pickups: readonly {
      readonly id: GearId;
      readonly room: number;
      readonly mount: THREE.Group;
      readonly bounds: THREE.Box3;
    }[],
  ) {}

  sync(state: StoredCalibrationState): void {
    for (const { id, mount } of this.pickups) mount.visible = !state.found.includes(id);
  }

  pick(origin: THREE.Vector3, direction: THREE.Vector3): CalibrationGearPick | null {
    const pickup = this.pickups.find(
      ({ room, mount }) => room === this.world.current && mount.visible,
    );
    if (!pickup) return null;
    this.ray.set(origin, direction);
    if (!this.ray.intersectBox(pickup.bounds, this.hit)) return null;
    const distance = this.hit.distanceTo(origin);
    if (distance > 4) return null;
    for (const { min, max } of this.world.colliders[pickup.room]) {
      this.obstacle.min.fromArray(min);
      this.obstacle.max.fromArray(max);
      if (
        this.ray.intersectBox(this.obstacle, this.hit) &&
        this.hit.distanceTo(origin) < distance - 0.02
      )
        return null;
    }
    return { id: pickup.id, distance };
  }

  near(point: THREE.Vector3, reach: number): CalibrationGearPick | null {
    const pickup = this.pickups.find(
      ({ room, mount }) => room === this.world.current && mount.visible,
    );
    if (!pickup) return null;
    const distance = pickup.bounds.distanceToPoint(point);
    return distance <= reach ? { id: pickup.id, distance } : null;
  }

  dispose(): void {
    for (const { mount } of this.pickups) mount.removeFromParent();
  }
}
