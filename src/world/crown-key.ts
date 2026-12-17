import * as THREE from 'three';
import type { FloorWorld } from './floor-world.ts';
import type { PbrSet } from './materials.ts';

/** The vault and the key share the same cut-metal profile. */
export function crownRelief(width: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.39, -0.23);
  shape.lineTo(-0.5, 0.19);
  shape.lineTo(-0.23, 0.01);
  shape.lineTo(0, 0.32);
  shape.lineTo(0.23, 0.01);
  shape.lineTo(0.5, 0.19);
  shape.lineTo(0.39, -0.23);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelSegments: 1,
    bevelSize: 0.018,
    bevelThickness: 0.02,
  }).scale(width, width, width);
}

export class CrownKey {
  readonly object = new THREE.Group();
  readonly room: number;
  private readonly key = new THREE.Group();
  private readonly target = new THREE.Box3();
  private readonly obstacle = new THREE.Box3();
  private readonly ray = new THREE.Ray();
  private readonly hit = new THREE.Vector3();
  private readonly gold = new THREE.MeshStandardMaterial({
    name: 'crown-key-gold',
    color: 0xd7a52f,
    metalness: 0.9,
    roughness: 0.22,
  });
  private readonly enamel = new THREE.MeshStandardMaterial({
    name: 'crown-key-red-enamel',
    color: 0x8d1025,
    metalness: 0.42,
    roughness: 0.2,
  });
  private readonly pedestal = new THREE.Group();
  private readonly removeBase: () => void;

  static mount(world: FloorWorld): CrownKey | null {
    const room = world.plan.crownKeyRoom;
    if (room === undefined || !world.roomGroups[room]) return null;
    return new CrownKey(world, room);
  }

  private constructor(
    private readonly world: FloorWorld,
    room: number,
  ) {
    this.room = room;
    this.object.name = 'guardian-crown-key';
    this.pedestal.name = 'guardian-crown-pedestal';
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.14, 12), this.gold);
    plinth.position.y = 0.07;
    this.pedestal.add(plinth);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.27, 0.78, 12), this.enamel);
    column.position.y = 0.52;
    this.pedestal.add(column);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 16), this.gold);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 0.93;
    this.pedestal.add(crown);
    this.object.add(this.pedestal);
    this.key.position.y = 1.23;
    this.key.name = 'guardian-crown-silhouette';
    const crest = new THREE.Mesh(crownRelief(0.32), this.gold);
    crest.position.y = 0.17;
    this.key.add(crest);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.049), this.enamel);
    gem.position.set(0, 0.18, 0.032);
    this.key.add(gem);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.38, 12), this.gold);
    shaft.position.y = -0.074;
    this.key.add(shaft);
    for (const y of [-0.245, -0.18, 0.07]) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.036, 0.05), this.gold);
      tooth.position.set(y > 0 ? 0 : 0.045, y, 0);
      this.key.add(tooth);
    }
    this.object.add(this.key);
    const entrance = world.plan.connections.find(
      (edge) => edge.puzzleGate && edge[1].room === room,
    )?.[1];
    const door = world.rooms[room].doors.find((d) => d.id === entrance?.door);
    if (!door) throw Error('Crown Key requires a gated room');
    const group = world.roomGroups[room];
    const [cx, cz] = world.plan.rooms[room].position;
    const boxes = world.colliders[room].map(
      (b) => new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max)),
    );
    for (const coffer of world.coffers) {
      if (coffer.room === room) boxes.push(new THREE.Box3().setFromObject(coffer.object));
    }
    // Start in the open centre and keep an approach clear of the coffer and basin.
    const sites = [
      [0, 0],
      [1.4, 0],
      [-1.4, 0],
      [0, 1.4],
      [0, -1.4],
      [1.4, 1.4],
      [-1.4, 1.4],
      [1.4, -1.4],
      [-1.4, -1.4],
    ];
    const site = sites.find(([dx, dz]) => {
      const point = new THREE.Vector3(cx + dx, 0.5, cz + dz);
      return boxes.every((box) => box.distanceToPoint(point) > 0.95);
    });
    if (!site) throw Error('No accessible Crown Key plinth site');
    const x = cx + site[0],
      z = cz + site[1];
    group.updateWorldMatrix(true, false);
    this.object.position.set(x, 0, z);
    this.object.rotation.y = Math.atan2(door.world[0] - x, door.world[1] - z);
    group.attach(this.object);
    this.object.updateWorldMatrix(true, true);
    this.target.setFromObject(this.key).expandByScalar(0.04);
    this.removeBase = world.addFixtureCollider(room, {
      min: [x - 0.32, 0, z - 0.32],
      max: [x + 0.32, 0.94, z + 0.32],
    });
  }

  sync(collected: boolean): void {
    this.key.visible = !collected;
  }

  pick(origin: THREE.Vector3, direction: THREE.Vector3): { distance: number } | null {
    if (!this.key.visible || this.world.current !== this.room) return null;
    this.ray.set(origin, direction);
    this.ray.direction.normalize();
    if (!this.ray.intersectBox(this.target, this.hit)) return null;
    const distance = this.hit.distanceTo(origin);
    if (distance > 4) return null;
    for (const b of this.world.colliders[this.room] ?? []) {
      this.obstacle.min.fromArray(b.min);
      this.obstacle.max.fromArray(b.max);
      if (this.obstacle.intersectsBox(this.target)) continue;
      if (
        this.ray.intersectBox(this.obstacle, this.hit) &&
        this.hit.distanceTo(origin) < distance - 0.02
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
    this.removeBase();
    this.object.removeFromParent();
    this.object.traverse((node) => {
      if (node instanceof THREE.Mesh) node.geometry.dispose();
    });
    this.gold.dispose();
    this.enamel.dispose();
  }

  dress(set: PbrSet, environment: THREE.Texture | null): void {
    const source = set.materials.get('brass-polished') ?? set.materials.get('brass-aged');
    if (!source) return;
    this.gold.emissive.setHex(0x593100);
    this.enamel.emissive.setHex(0x36000b);
    for (const material of [this.gold, this.enamel]) {
      material.map = source.map;
      material.normalMap = source.normalMap;
      material.roughnessMap = source.roughnessMap;
      material.envMap = environment;
      material.envMapIntensity = 0.9;
      material.needsUpdate = true;
    }
  }
}
