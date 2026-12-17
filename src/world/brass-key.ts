import * as THREE from 'three';
import type { FloorWorld } from './floor-world.ts';
import type { InteriorPlacement } from './interior-furnishings.ts';
import { findPuzzleMount, kitPart, type PuzzleMount } from './puzzle-placement.ts';

export class BrassKeyStand {
  readonly object: THREE.Object3D;
  readonly key: THREE.Object3D;
  readonly room: number;
  private readonly ray = new THREE.Raycaster();
  private readonly target = new THREE.Box3();
  private readonly obstacle = new THREE.Box3();
  private backing?: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private readonly point = new THREE.Vector3();

  static mount(
    world: FloorWorld,
    art: THREE.Object3D,
    props: readonly InteriorPlacement[],
  ): BrassKeyStand {
    const rooms = world.plan.rooms
      .filter((r) => r.role !== 'guardian' && !r.encounter)
      .map((r) => r.index);
    const site =
      findPuzzleMount(world, rooms, props, 'brass-key', 0.34, 0.85) ??
      findPuzzleMount(
        world,
        world.plan.rooms.filter((r) => r.role !== 'guardian').map((r) => r.index),
        props,
        'brass-key',
        0.34,
        0.85,
      );
    if (!site) throw Error('No reachable Upper Works key rack site');
    return new BrassKeyStand(world, art, site);
  }

  private constructor(
    private readonly world: FloorWorld,
    art: THREE.Object3D,
    site: PuzzleMount,
  ) {
    this.room = site.room;
    this.object = kitPart(art, 'BrassKeyRack').clone(true);
    this.object.name = 'brass-key-rack';
    this.key = kitPart(art, 'BrassCacheKey').clone(true);
    this.key.name = 'brass-cache-key';
    this.key.position.set(0, 0, 0);
    kitPart(this.object, 'BrassKeySocket').add(this.key);
    this.object.position.copy(site.wallSurface);
    this.object.rotation.y = site.yaw;
    this.fitBacking(world.roomGroups[this.room]);
    world.roomGroups[this.room].add(this.object);
    this.object.updateWorldMatrix(true, true);
    this.target.setFromObject(this.key).expandByScalar(0.012);
    this.ray.far = 4;
  }
  /** A centre ray can land on a recessed panel while a rail crosses the edge of the rack. */
  private fitBacking(parent: THREE.Group): void {
    parent.updateWorldMatrix(true, true);
    const inward = new THREE.Vector3(0, 0, 1)
      .applyQuaternion(this.object.quaternion)
      .transformDirection(parent.matrixWorld);
    const towardWall = inward.clone().negate();
    const surfaces: THREE.Object3D[] = [];
    for (const child of parent.children)
      child.traverseVisible((node) => {
        if (node instanceof THREE.Mesh && !node.material.transparent) surfaces.push(node);
      });
    this.ray.far = 0.48;
    let near = 0,
      far = 0;
    for (const x of [-0.076, 0, 0.076])
      for (let row = -7; row <= 7; row++) {
        const start = new THREE.Vector3(x, row * 0.019, 0.24)
          .applyQuaternion(this.object.quaternion)
          .add(this.object.position)
          .applyMatrix4(parent.matrixWorld);
        this.ray.set(start, towardWall);
        const hit = this.ray.intersectObjects(surfaces, false)[0];
        if (!hit) continue;
        near = Math.max(near, 0.24 - hit.distance);
        far = Math.min(far, 0.24 - hit.distance);
      }
    if (near - far < 0.002) return;
    this.object.translateZ(near);
    const depth = near - far + 0.003;
    this.backing = new THREE.Mesh(
      new THREE.BoxGeometry(0.154, 0.266, depth),
      new THREE.MeshStandardMaterial({ color: 0x492514, roughness: 0.68 }),
    );
    this.backing.name = 'key-rack-walnut-backing';
    this.backing.position.z = -depth / 2 + 0.001;
    this.object.add(this.backing);
  }
  sync(collected: boolean): void {
    this.key.visible = !collected;
  }
  pick(origin: THREE.Vector3, direction: THREE.Vector3): { distance: number } | null {
    if (!this.key.visible || this.world.current !== this.room) return null;
    this.ray.set(origin, direction);
    if (!this.ray.ray.intersectBox(this.target, this.point)) return null;
    const distance = this.point.distanceTo(origin);
    if (distance > this.ray.far) return null;
    for (const b of this.world.colliders[this.room]) {
      this.obstacle.min.fromArray(b.min);
      this.obstacle.max.fromArray(b.max);
      if (this.obstacle.intersectsBox(this.target)) continue;
      if (
        this.ray.ray.intersectBox(this.obstacle, this.point) &&
        this.point.distanceTo(origin) < distance - 0.02
      )
        return null;
    }
    return { distance };
  }
  near(point: THREE.Vector3, reach: number): boolean {
    return (
      this.key.visible &&
      this.world.current === this.room &&
      this.target.distanceToPoint(point) <= reach
    );
  }
  dispose(): void {
    this.backing?.geometry.dispose();
    this.backing?.material.dispose();
    this.object.removeFromParent();
  }
}
