// @vitest-environment node
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { ROOST_VERSION, SALON_VERSION } from '../src/combat/encounter-choice.ts';
import { SALON_NAMES } from '../src/floor/generate.ts';
import { chartFloor } from '../src/flow/logbook-map.ts';
import { floorSeedFor } from '../src/rules/run.ts';
import { mountFloorView, playableFloorPlan } from '../src/world/floor-view.ts';
import { dressPlanterFoliage } from '../src/world/planter-foliage.ts';
import { lightRoomStyle } from '../src/world/room-style-lighting.ts';
import { nodeGeometryLoader } from './helpers/gltf-node.ts';
import { loadAuditAssets } from './helpers/wall-relief.ts';

const displays = [
  ['music', 'GrandOrgan', 'SalonHarp'],
  ['observatory', 'MeridianGlobe', 'SurveyScope'],
  ['glasshouse', 'GlassGarden', 'BotanicalBench'],
] as const;

it.each([1, 2, 3] as const)(
  'keeps existing routes and picks just one terminal salon on floor %i',
  (floor) => {
    for (const run of ['DNGS80EC', 'SA10N001', 'MAPTEST2', '000R0117', 'SP1RE010']) {
      const seed = floorSeedFor(run, floor);
      const old = playableFloorPlan(seed, ROOST_VERSION, floor);
      const next = playableFloorPlan(seed, SALON_VERSION, floor);
      const salons = next.rooms.filter((r) => r.salon);
      expect(salons).toHaveLength(1);
      const site = salons[0];
      expect(site).toMatchObject({
        decorOnly: true,
        encounter: null,
        loot: [],
        salon: { theme: displays[floor - 1][0] },
      });
      expect(
        next.connections.filter((edge) => edge.some((ref) => ref.room === site.index)),
      ).toHaveLength(1);
      expect({ ...next, rooms: next.rooms.map(({ salon: _, ...room }) => room) }).toEqual(old);
    }
  },
);

it.each([
  ['DNGS80EC', 1],
  ['SP1RE010', 1],
  ['DNGS80EC', 2],
  ['W0000000', 2],
  ['DNGS80EC', 3],
  ['SP1RE010', 3],
] as const)(
  'dresses %s floor %i within room budgets and leaves its door clear',
  async (run, floorNumber) => {
    const a = await loadAuditAssets();
    const bytes = Uint8Array.from(await readFile('public/assets/props/salon-kit/salon-kit.glb'));
    const kit = (await nodeGeometryLoader().parseAsync(bytes.buffer, '')).scene;
    const view = mountFloorView(
      new THREE.Scene(),
      new THREE.Group(),
      floorSeedFor(run, floorNumber),
      { floorNumber, contentVersion: SALON_VERSION, templates: a.manifests.templates },
    );
    try {
      const { world } = view;
      const room = world.plan.rooms.find((r) => r.salon);
      if (!room?.salon) throw Error('Missing terminal room');
      const index = room.index;
      const parent = world.roomGroups[index];
      view.useRoomAsset(room.templateId, () => new THREE.Group(), [], a.finishes);
      const shell = view.styledRooms.find((s) => s.userData.room === index);
      if (!shell) throw Error('Missing timber finish');
      const before = world.colliders[index].length;
      const planter = a.stone.StonePlanter.clone(true);
      dressPlanterFoliage(planter);
      view.setFurnishings(a.interiors, [], false, {
        kit,
        planter,
        rug: new THREE.Texture(),
        lancet: new THREE.Texture(),
      });
      const props = view.furnishings?.placements.filter((p) => p.room === index) ?? [];
      lightRoomStyle(shell, props);
      const [theme, main, companion] = displays[floorNumber - 1];
      expect(props.map((p) => p.root)).toEqual(expect.arrayContaining([main, companion]));
      expect(
        chartFloor(floorNumber, world.plan, world.rooms, [index], {
          room: index,
          position: room.position,
        }).player?.label,
      ).toBe(SALON_NAMES[theme]);
      const stage = parent.getObjectByName(SALON_NAMES[theme]);
      if (!stage) throw Error('Missing stage');
      expect(stage.getObjectByName('salon-carpet')).toBeDefined();
      expect(stage.getObjectByName('salon-stained-glass')).toBeDefined();
      const organ = view.furnishings?.organ;
      if (theme === 'music') {
        if (!organ) throw Error('Missing organ keyboard');
        stage.updateWorldMatrix(true, true);
        const book = organ.musicBook;
        const cover = book.object.getObjectByName('salon-music-book-cover');
        if (!cover) throw Error('Missing book');
        const point = cover.getWorldPosition(new THREE.Vector3());
        const reader = book.object.localToWorld(new THREE.Vector3(0, 1.52, 1.1));
        expect(book.pick(reader, point.clone().sub(reader).normalize())).not.toBeNull();
        expect(book.near(point, 0.1)).toBe(true);
        expect(book.near(reader, 0.1)).toBe(false);
        expect(
          point.distanceTo(organ.object.getWorldPosition(new THREE.Vector3())),
        ).toBeGreaterThan(1.4);
        for (const note of [0, 1, 2, 3, 4, 5, 6] as const) {
          const key = stage.getObjectByName(`salon-organ-key-${note}`);
          if (!key) throw Error('Missing key');
          const center = key.getWorldPosition(new THREE.Vector3());
          const eye = organ.object.localToWorld(new THREE.Vector3(0, 1.55, 1.52));
          expect(organ.near(center, 0.1)?.note).toBe(note);
          expect(organ.near(eye, 0.1)).toBeNull();
          expect(organ.pick(eye, center.clone().sub(eye).normalize())?.note).toBe(note);
        }
      } else expect(organ).toBeNull();
      const door = world.rooms[index].doors.find(
        (d) => d.id === world.plan.connections.find((e) => e[1].room === index)?.[1].door,
      );
      if (!door) throw Error('No entry');
      expect(stage.worldToLocal(new THREE.Vector3(door.world[0], 0, door.world[1])).z).toBeCloseTo(
        world.rooms[index].template.footprint.max[0],
      );
      const boxes = world.colliders[index].slice(before);
      expect(boxes.length).toBe(props.length + (organ ? 1 : 0));
      for (const [i, box] of boxes.entries()) {
        const bounds = new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max));
        expect(bounds.min.y).toBeCloseTo(0);
        expect(
          bounds.distanceToPoint(new THREE.Vector3(door.world[0], 0, door.world[1])),
        ).toBeGreaterThan(1);
        for (const other of boxes.slice(i + 1)) {
          expect(
            bounds.intersectsBox(
              new THREE.Box3(new THREE.Vector3(...other.min), new THREE.Vector3(...other.max)),
            ),
          ).toBe(false);
        }
      }
      let triangles = 0;
      const materials = new Set<THREE.Material>();
      parent.traverse((node) => {
        if (!(node instanceof THREE.Mesh) || !node.visible) return;
        triangles +=
          ((node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3) *
          (node instanceof THREE.InstancedMesh ? node.count : 1);
        materials.add(node.material);
      });
      expect(triangles).toBeLessThanOrEqual(100000);
      // The node fixture has no canvas for the score or key numbers.
      expect(materials.size + (organ ? 2 : 0)).toBeLessThanOrEqual(16);
      view.furnishings?.dispose();
      expect(stage.parent).toBeNull();
      expect(world.colliders[index]).toHaveLength(before);
    } finally {
      view.dispose();
    }
  },
);

it('keeps the standard furniture when the display library is unavailable', async () => {
  const a = await loadAuditAssets();
  const view = mountFloorView(new THREE.Scene(), new THREE.Group(), 'DNGS80EC', {
    floorNumber: 1,
    contentVersion: SALON_VERSION,
    templates: a.manifests.templates,
  });
  try {
    const room = view.world.plan.rooms.find((r) => r.salon);
    if (!room) throw Error('No salon');
    view.useRoomAsset(room.templateId, () => new THREE.Group(), [], a.finishes);
    view.setFurnishings(a.interiors, [], false);
    expect(view.furnishings?.placements.some((p) => p.room === room.index)).toBe(true);
    expect(view.world.roomGroups[room.index].getObjectByName('salon-carpet')).toBeUndefined();
  } finally {
    view.dispose();
  }
});
