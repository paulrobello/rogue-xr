import * as THREE from 'three';
import { Stream } from '../core/rng.ts';
import { STAIR_OUTWARD } from '../floor/stair-footprint.ts';
import type { FloorWorld } from './floor-world.ts';
import { PAINTING_BOTTOM_Y } from './interior-furnishings.ts';

const STATUE_SCALE = 1.25;

export const HALL_ENDPOINT_DECOR = ['statue', 'wall-art', 'urn'] as const;
export type HallEndpointDecor = (typeof HALL_ENDPOINT_DECOR)[number];

export function hallEndpointSites({ plan, rooms, stairEntry }: FloorWorld) {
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
  sites: ReturnType<typeof hallEndpointSites>,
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

/** Stable passive dressing for sealed corridor endpoints. SP1RE010 keeps the owner-approved statue. */
export function hallEndpointDecorKind(world: FloorWorld, room: number): HallEndpointDecor {
  if (world.plan.seed === 'SP1RE010') return 'statue';
  return Stream.fromKey(`${world.plan.seed}:hallway-end:${room}`).pick(HALL_ENDPOINT_DECOR);
}

const artFrame = new THREE.BoxGeometry(0.96, 0.83, 0.072);
const artCanvas = new THREE.PlaneGeometry(0.85, 0.7);
const wood = new THREE.MeshStandardMaterial({ color: 0x63431f, roughness: 0.57 });
const paintings = new WeakMap<THREE.Texture, THREE.Material>();
// The lathe's V coordinate follows profile rows, including the return inside the lip.
function glazedUrn(): THREE.MeshStandardMaterial {
  const size = 256;
  const pigment = new Uint8Array(size * size * 4);
  const finish = new Uint8Array(pigment.length);
  for (let row = 0; row < size; row++) {
    const v = ((row + 0.5) / size) * (urnProfile.length - 1);
    for (let col = 0; col < size; col++) {
      const a = ((col + 0.5) / size) * Math.PI * 2;
      const u = Math.abs(Math.sin(a * 6));
      const y = (v - 5.42) / 1.27;
      const petal = Math.abs(y) + u * 0.91;
      const band = [1.85, 2.25, 3.7, 4, 6.85, 7.12, 8.32, 9.86, 10.82].some(
        (line) => Math.abs(v - line) < 0.072,
      );
      const gilt =
        band || (v > 4 && v < 6.85 && (Math.abs(petal - 0.88) < 0.054 || Math.hypot(u, y) < 0.17));
      const patina =
        0.94 + 0.045 * Math.sin(58 * v + Math.sin(5 * a)) + 0.024 * Math.cos(33 * a + v * 24);
      const color = gilt
        ? [249, 189, 91]
        : v > 10.9
          ? [34, 41, 42]
          : petal < 0.88
            ? [76, 174, 155]
            : v < 3.7 || v > 7.12
              ? [22, 61, 77]
              : [22, 102, 118];
      const i = 4 * (row * size + col);
      for (let c = 0; c < 3; c++) pigment[i + c] = Math.min(255, color[c] * patina);
      pigment[i + 3] = 255;
      finish.set([gilt ? 238 : 100, gilt ? 93 : 148, gilt ? 205 : 4, 255], i);
    }
  }
  const map = new THREE.DataTexture(pigment, size, size);
  map.colorSpace = THREE.SRGBColorSpace;
  const relief = new THREE.DataTexture(finish, size, size);
  for (const texture of [map, relief]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
  }
  return new THREE.MeshStandardMaterial({
    name: 'Peacock glaze and raised gilt',
    map,
    metalness: 0.85,
    roughness: 0.66,
    metalnessMap: relief,
    roughnessMap: relief,
    bumpMap: relief,
    bumpScale: 0.012,
  });
}
const urnProfile = [
  [0, 0],
  [0.2, 0],
  [0.23, 0.044],
  [0.21, 0.092],
  [0.25, 0.18],
  [0.296, 0.31],
  [0.271, 0.45],
  [0.17, 0.55],
  [0.146, 0.6],
  [0.182, 0.64],
  [0.181, 0.674],
  [0.142, 0.674],
  [0.126, 0.613],
  [0.106, 0.54],
  [0, 0.54],
] as const;
const urnGeometry = new THREE.LatheGeometry(
  urnProfile.map(([radius, height]) => new THREE.Vector2(radius, height)),
  48,
);
const urnMaterial = glazedUrn();

function passiveWallArt(texture: THREE.Texture): THREE.Group {
  let paint = paintings.get(texture);
  if (!paint) {
    paint = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    paintings.set(texture, paint);
  }
  const root = new THREE.Group();
  root.name = 'hall-endpoint-wall-art';
  const image = new THREE.Mesh(artCanvas, paint);
  image.position.z = 0.042;
  root.add(new THREE.Mesh(artFrame, wood), image);
  root.position.y = PAINTING_BOTTOM_Y + artFrame.parameters.height / 2;
  return root;
}

/** Dresses only sealed corridor endpoints. These props have no interaction or progression behavior. */
export function dressHallDecor(
  world: FloorWorld,
  sites: ReturnType<typeof hallEndpointSites>,
  statueTemplate: THREE.Object3D | null,
  artTexture?: THREE.Texture,
): void {
  for (const { room, wall } of sites) {
    const kind = hallEndpointDecorKind(world, room);
    if (kind === 'statue' && statueTemplate) {
      dressHallStatues(world, [{ room, wall }], statueTemplate);
      continue;
    }
    const isArt = kind === 'wall-art' && artTexture !== undefined;
    const object = isArt ? passiveWallArt(artTexture) : new THREE.Mesh(urnGeometry, urnMaterial);
    if (!isArt) object.name = 'hall-endpoint-urn';
    const [dx, dz] = STAIR_OUTWARD[wall.facing];
    const setback = isArt ? 0.08 : 0.42;
    const [x, z] = wall.world;
    object.position.x = x - dx * setback;
    object.position.z = z - dz * setback;
    object.rotation.y = Math.atan2(-dx, -dz);
    world.roomGroups[room].attach(object);
    if (!isArt) {
      const bounds = new THREE.Box3().setFromObject(object);
      world.addFixtureCollider(room, { min: bounds.min.toArray(), max: bounds.max.toArray() });
    }
  }
}
