import * as THREE from 'three';
import { STAIR_OUTWARD } from '../floor/stair-footprint.ts';
import type { FloorWorld } from './floor-world.ts';

const STATUE_SCALE = 1.25;

export function hallStatueSites({ plan, rooms, stairEntry }: FloorWorld) {
  const sites = [];
  for (const { index: room, templateId, encounter, loot } of plan.rooms) {
    if (templateId !== 'corridor' || encounter || loot.length || stairEntry?.room === room)
      continue;
    const links = plan.connections.filter((edge) => edge.some((door) => door.room === room));
    if (links.length !== 1) continue;
    const seal = plan.sealed.find((door) => door.room === room && door.style === 'wall');
    const wall = rooms[room].doors.find((d) => d.id === seal?.door);
    if (wall) sites.push({ room, wall });
  }
  return sites;
}

export function dressHallStatues(
  world: FloorWorld,
  sites: ReturnType<typeof hallStatueSites>,
  template: THREE.Object3D,
): void {
  const modelBounds = new THREE.Box3().setFromObject(template);
  for (const { room, wall } of sites) {
    const [dx, dz] = STAIR_OUTWARD[wall.facing];
    const setback = -modelBounds.min.z * STATUE_SCALE + 0.18;
    const [x, z] = wall.world;
    const statue = template.clone(true);
    statue.name = 'hall-clockmaker-statue';
    statue.scale.multiplyScalar(STATUE_SCALE);
    statue.position.set(x - dx * setback, 0, z - dz * setback);
    statue.rotation.y = Math.atan2(-dx, -dz);
    world.roomGroups[room].attach(statue);

    const bounds = new THREE.Box3().setFromObject(statue);
    world.addFixtureCollider(room, { min: bounds.min.toArray(), max: bounds.max.toArray() });
  }
}
