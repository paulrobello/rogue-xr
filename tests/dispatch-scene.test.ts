// @vitest-environment node
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { DISPATCH_ROOM_VERSION } from '../src/combat/encounter-choice.ts';
import { placeStairEntry } from '../src/floor/stairs.ts';
import { dispatchDestination } from '../src/rules/dispatch.ts';
import { floorSeedFor } from '../src/rules/run.ts';
import { mountFloorView, playableFloorPlan } from '../src/world/floor-view.ts';
import { nodeGeometryLoader } from './helpers/gltf-node.ts';

const seed = 'MAPTEST2';
const floorSeed = floorSeedFor(seed, 2);

it('only adds the dispatch vault on new Upper Works layouts', () => {
  const legacy = playableFloorPlan(floorSeed, DISPATCH_ROOM_VERSION - 1, 2);
  const active = playableFloorPlan(floorSeed, DISPATCH_ROOM_VERSION, 2);
  expect(legacy.dispatchRoom).toBeUndefined();
  expect(active.dispatchRoom?.vaultRoom).toBe(legacy.rooms.length);
  expect(active.rooms.slice(0, legacy.rooms.length)).toEqual(legacy.rooms);
  expect(placeStairEntry(active)).toEqual(placeStairEntry(legacy));
});

it('mounts the original instruments and allows picking the reply only after dispatch', async () => {
  const bytes = Uint8Array.from(
    await readFile('public/assets/props/puzzle-instruments/puzzle-instruments.glb'),
  );
  const { scene } = await nodeGeometryLoader().parseAsync(bytes.buffer, '');
  const authoredCapsule = scene.getObjectByName('carrier_capsule');
  if (!authoredCapsule) throw Error('Missing carrier capsule in puzzle instruments');
  const orientedCapsule = authoredCapsule.clone(true);
  orientedCapsule.rotation.x = Math.PI / 2;
  orientedCapsule.scale.setScalar(0.72);
  orientedCapsule.updateMatrixWorld(true);
  const orientedBounds = new THREE.Box3().setFromObject(orientedCapsule);
  expect(orientedBounds.max.z - orientedBounds.min.z).toBeCloseTo(0.2016, 4);
  expect(0.018 + orientedBounds.max.z - orientedBounds.min.z).toBeLessThan(0.22);
  const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), floorSeed, { floorNumber: 2 });
  floor.dressDispatch(scene, seed, false);
  const station = floor.dispatchRoom;
  const spec = floor.world.plan.dispatchRoom;
  if (!station || !spec) throw Error('Missing dispatch room');
  const get = (name: string) => {
    const node = floor.world.group.getObjectByName(name);
    if (!node) throw Error(`Missing ${name}`);
    return node;
  };
  const pick = (anchor: string, name: string) => {
    const rig = get(anchor);
    const at = get(name).getWorldPosition(new THREE.Vector3());
    const eye = rig.localToWorld(new THREE.Vector3(0, 1.6, 1.05));
    return station.pick(eye, at.sub(eye).normalize());
  };
  const route = dispatchDestination(seed);
  expect(get('dispatch-routing-slip').userData.labelText).toContain(`Route ${route + 1}`);
  expect(get('dispatch-route-scale').userData.labelText).toContain('Find the return slip');
  for (const [anchor, tube, x] of [
    ['dispatch-room', 'dispatch-intake', 0.02],
    ['dispatch-reply-station', 'dispatch-delivery', 0],
  ] as const) {
    const console = get(anchor);
    const eye = console.localToWorld(new THREE.Vector3(x, 0.955, 0.44));
    const direction = new THREE.Vector3(0, 0, -1).transformDirection(console.matrixWorld);
    const ray = new THREE.Raycaster(eye, direction);
    const castings = console.children.filter((child) => child instanceof THREE.Mesh);
    expect(ray.intersectObjects(castings, false)[0]?.object.name).toBe(`${tube}-wall-recess`);
    expect(get(`${tube}-wall-recess`).position.z).toBeGreaterThan(-0.32);
  }
  const carrier = get('dispatch-travel-capsule');
  expect(carrier.position.z).toBeCloseTo(0.018, 6);
  expect(carrier.position.y + orientedBounds.min.y).toBeCloseTo(1.05 - 0.12, 3);
  expect(get('dispatch-delivery').position.z + 0.5 * (0.22 + 0.308)).toBeCloseTo(0.22);

  const gate = get('dispatch-vault-shutter');
  const vaultPlate = get('dispatch-vault-plate');
  expect(vaultPlate.position.y).toBeGreaterThan(1.5);
  expect(gate.visible).toBe(true);
  floor.world.current = spec.source.room;
  expect(pick('dispatch-room', 'dispatch-selector')).toMatchObject({ action: 'turn' });
  expect(pick('dispatch-room', 'dispatch-send')).toMatchObject({ action: 'send' });
  floor.world.current = spec.replyRoom;
  expect(pick('dispatch-reply-station', 'dispatch-capsule')).toBeNull();
  station.sync({ route, sent: true, opened: false });
  expect(pick('dispatch-reply-station', 'dispatch-capsule')).toMatchObject({ action: 'open' });
  expect(get('dispatch-capsule').position.z).toBeCloseTo(0.018, 6);
  station.sendFeedback(false);
  for (let i = 0; i < 120; i++) station.update(1 / 60);
  expect(get('dispatch-capsule').position.z).toBeCloseTo(0.018, 6);
  expect(
    station.near(get('dispatch-capsule').getWorldPosition(new THREE.Vector3()), 0.1),
  ).toMatchObject({ action: 'open' });
  station.sync({ route, sent: true, opened: true });
  floor.world.setPuzzleGateOpen('dispatch', true);
  for (let i = 0; i < 60; i++) station.update(1 / 60);
  expect(gate.visible).toBe(false);
  expect(pick('dispatch-reply-station', 'dispatch-capsule')).toBeNull();
  floor.dispose();
});

it('seats each tube socket in front of the wainscot rails that cross its bore', async () => {
  // Mounts read the wall plane at 1.48 m; rails and panels at tube height stand proud of it.
  let relief = 0;
  for (const template of ['corridor', 'gear-shaft', 'hall', 'study']) {
    const bytes = Uint8Array.from(
      await readFile(`public/assets/rooms/${template}/${template}.glb`),
    );
    const { scene: room } = await nodeGeometryLoader().parseAsync(bytes.buffer, '');
    room.updateMatrixWorld(true);
    const centre = new THREE.Box3().setFromObject(room).getCenter(new THREE.Vector3());
    const ray = new THREE.Raycaster();
    const depth = (facing: THREE.Vector3, y: number) => {
      ray.set(new THREE.Vector3(centre.x, y, centre.z), facing);
      return ray.intersectObject(room, true)[0]?.distance;
    };
    for (const facing of [
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(-1, 0, 0),
    ]) {
      const wall = depth(facing, 1.48);
      if (wall === undefined) continue;
      for (let y = 1.05 - 0.12; y <= 1.05 + 0.12; y += 0.005) {
        const hit = depth(facing, y);
        // Larger steps are doorways and alcoves, which mounts avoid.
        if (hit !== undefined && wall - hit < 0.2) relief = Math.max(relief, wall - hit);
      }
    }
  }
  expect(relief).toBeGreaterThan(0.03);
  const bytes = Uint8Array.from(
    await readFile('public/assets/props/puzzle-instruments/puzzle-instruments.glb'),
  );
  const { scene } = await nodeGeometryLoader().parseAsync(bytes.buffer, '');
  const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), floorSeed, { floorNumber: 2 });
  floor.dressDispatch(scene, seed, false);
  for (const tube of ['dispatch-intake', 'dispatch-delivery']) {
    const socket = floor.world.group.getObjectByName(`${tube}-wall-recess`);
    if (!(socket instanceof THREE.Mesh)) throw Error(`Missing ${tube} socket`);
    socket.geometry.computeBoundingBox();
    const face = socket.position.z + socket.geometry.boundingBox.max.z;
    // Station-local z = -0.32 is the wall plane its mount measured.
    expect(face + 0.32, tube).toBeGreaterThan(relief + 0.005);
  }
  floor.dispose();
});
