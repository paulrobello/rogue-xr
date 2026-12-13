// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import detailRecord from '../assets-source/props/stone-dungeon-kit/wall-detail.json';
import { DUNGEON_CONTENT_VERSION } from '../src/combat/encounter-choice.ts';
import { stoneRoomsFor } from '../src/floor/stone-rooms.ts';
import { floorSeedFor } from '../src/rules/run.ts';
import { mountFloorView, playableFloorPlan } from '../src/world/floor-view.ts';
import { lightRoomStyle } from '../src/world/room-style-lighting.ts';
import { applyStoneRoom, stoneRoomKitFromScene } from '../src/world/stone-rooms.ts';
import { loadStoneWallDetail } from '../src/world/stone-wall-detail.ts';
import { nodeGeometryLoader } from './helpers/gltf-node.ts';

const seed = 'MAPTEST2';
const current = DUNGEON_CONTENT_VERSION;
const previous = current - 1;
const file = 'public/assets/props/stone-dungeon-kit/stone-dungeon-kit.glb';

async function loadKit(detail?: THREE.Texture) {
  const bytes = Uint8Array.from(await readFile(file));
  return stoneRoomKitFromScene(
    (await nodeGeometryLoader().parseAsync(bytes.buffer, '')).scene,
    detail,
  );
}

it('selects the two stone looks only for new content without altering the room routes', () => {
  for (const floor of [2, 3] as const) {
    const levelSeed = floorSeedFor(seed, floor);
    const oldPlan = playableFloorPlan(levelSeed, previous, floor);
    const newPlan = playableFloorPlan(levelSeed, current, floor);
    expect(newPlan).toEqual(oldPlan);
    const legacy = mountFloorView(new THREE.Scene(), new THREE.Group(), levelSeed, {
      floorNumber: floor,
      contentVersion: previous,
    });
    expect(legacy.stoneRooms.size).toBe(0);
    legacy.dispose();
    const looks = stoneRoomsFor(newPlan, floor);
    if (floor === 2) expect(looks.get(newPlan.dispatchRoom?.vaultRoom ?? -1)).toBe('dungeon');
    else expect(looks.get(newPlan.prismAnnex?.annexRoom ?? -1)).toBe('cloister');
  }
});

describe('the authored stone kit', () => {
  it('binds the versioned linear wall tile and falls back to the embedded stone on a load failure', async () => {
    for (const [path, digest] of [
      [detailRecord.generator, detailRecord.generatorSha256],
      [detailRecord.runtime, detailRecord.sha256],
    ])
      expect(
        createHash('sha256')
          .update(await readFile(path))
          .digest('hex'),
      ).toBe(digest);
    const mock = vi
      .spyOn(THREE.TextureLoader.prototype, 'loadAsync')
      .mockResolvedValueOnce(new THREE.Texture())
      .mockRejectedValueOnce(new Error('missing tile'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const tile = await loadStoneWallDetail();
      expect(mock).toHaveBeenCalledWith(
        `${detailRecord.runtime.slice('public'.length)}?v=${detailRecord.sha256}`,
      );
      expect(tile?.colorSpace).toBe(THREE.NoColorSpace);
      expect(tile?.wrapS).toBe(THREE.RepeatWrapping);
      expect(tile?.wrapT).toBe(THREE.RepeatWrapping);
      expect(tile?.minFilter).toBe(THREE.LinearMipmapLinearFilter);
      expect(await loadStoneWallDetail()).toBeUndefined();
      expect(warning).toHaveBeenCalledOnce();
    } finally {
      mock.mockRestore();
      warning.mockRestore();
    }
  });

  it.each([true, false])(
    'shades only the wall faces and mortar with lightmap-only mode %s',
    async (lightmapOnly) => {
      const detail = new THREE.Texture();
      const kit = await loadKit(detail);
      const room = new THREE.Group();
      applyStoneRoom(room, 'dungeon', kit, [{ facing: 'N', position: [1, 0, -4] }], 4, true);
      const torch = new THREE.Object3D();
      torch.position.set(-1, 1.8, -3.8);
      room.userData.stoneTorchSockets = [torch];
      lightRoomStyle(room, [], lightmapOnly);
      const detailed = new Set<string>();
      for (const node of room.children) {
        if (!(node instanceof THREE.InstancedMesh)) continue;
        const lib =
          node.material instanceof THREE.MeshBasicMaterial
            ? THREE.ShaderLib.basic
            : THREE.ShaderLib.standard;
        const shader = {
          vertexShader: lib.vertexShader,
          fragmentShader: lib.fragmentShader,
          uniforms: {},
        } as unknown as THREE.WebGLProgramParametersWithUniforms;
        node.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
        const edges = node.geometry.getAttribute('stoneEdges');
        if (node.userData.stoneSurface || node.material.transparent) {
          expect(edges).toBeUndefined();
          expect(shader.uniforms.stoneDetail).toBeUndefined();
          continue;
        }
        detailed.add(node.name.split('-')[1]);
        expect(node.material instanceof THREE.MeshBasicMaterial).toBe(lightmapOnly);
        expect(node.material.lightMap).toBe(room.userData.finishLightMap);
        expect(shader.uniforms.stoneDetail.value).toBe(detail);
        expect(shader.uniforms.stoneLights.value[0].toArray()).toEqual([-1, 1.8, -3.8, 1]);
        expect(shader.fragmentShader).toContain('texture2D(stoneDetail');
        expect(shader.vertexShader).toContain('vStoneEdges = stoneEdges');
        expect(edges.count).toBe(node.geometry.getAttribute('position').count);
        expect(edges.array.some((distance: number) => distance > 0.05)).toBe(true);
      }
      expect(detailed).toEqual(new Set(['StoneBay', 'StoneDoor', 'StoneNicheBay']));
    },
  );

  it('keeps the 1.6 by 2.4 m doorway clear below its arch', async () => {
    const kit = await loadKit();
    kit.StoneDoor.updateWorldMatrix(true, true);
    const ray = new THREE.Raycaster();
    for (const x of [-0.77, 0, 0.77]) {
      for (const y of [0.05, 1.2, 2.36]) {
        ray.set(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1));
        expect(ray.intersectObject(kit.StoneDoor, true)).toHaveLength(0);
      }
    }
    for (const x of [0.35, 0.5, 0.6]) {
      for (const height of [3.163, 3.17, 3.177]) {
        ray.set(new THREE.Vector3(x, height, 1), new THREE.Vector3(0, 0, -1));
        expect(ray.intersectObject(kit.StoneDoor, true).length).toBeGreaterThan(0);
      }
    }
    expect(new THREE.Box3().setFromObject(kit.StoneFloor).max.y).toBeCloseTo(0, 3);
  });

  it('shows the limestone face from both sides of a shared wall', async () => {
    const kit = await loadKit();
    const left = new THREE.Group();
    const right = new THREE.Group();
    right.position.z = -10;
    for (const room of [left, right]) applyStoneRoom(room, 'dungeon', kit, [], 5);
    const scene = new THREE.Group();
    scene.add(left, right);
    scene.updateMatrixWorld(true);
    for (const [room, origin, direction] of [
      [left, new THREE.Vector3(0.4, 1.26, -3), new THREE.Vector3(0, 0, -1)],
      [right, new THREE.Vector3(0.4, 1.26, -7), new THREE.Vector3(0, 0, 1)],
    ] as const) {
      const [hit] = new THREE.Raycaster(origin, direction).intersectObject(scene, true);
      expect(hit.object.parent).toBe(room);
      expect(((hit.object as THREE.Mesh).material as THREE.Material).name).toContain('limestone');
    }
  });

  it('assembles each look with a real skylight opening and modular furnishings in actual floor geometry', async () => {
    const kit = await loadKit();
    for (const floor of [2, 3] as const) {
      const view = mountFloorView(new THREE.Scene(), new THREE.Group(), floorSeedFor(seed, floor), {
        floorNumber: floor,
        contentVersion: current,
      });
      const layout = view.world.plan;
      const roomId = floor === 2 ? layout.dispatchRoom?.vaultRoom : layout.prismAnnex?.annexRoom;
      if (roomId === undefined) throw Error('Missing stone room');
      view.useRoomAsset('hall', () => new THREE.Group(), [], undefined, undefined, kit);
      view.dressStoneFurnishings(kit);
      const model = view.styledRooms.find((room) => room.userData.room === roomId);
      if (!model) throw Error('Missing authored stone finish');
      expect(model.getObjectByName('StoneShelf')?.getObjectByName('StoneDishes')).toBeTruthy();
      expect(model.getObjectByName('StoneShelf')?.getObjectByName('StonePlanter')).toBeTruthy();
      expect(view.stoneTorches.get(roomId)?.name).toBe('SocketTorchLight');
      const torch = model.getObjectByName('StoneTorch');
      if (!torch) throw Error('Missing stone torch');
      kit.StoneTorch.updateWorldMatrix(true, true);
      const kitBounds = new THREE.Box3()
        .setFromObject(kit.StoneTorch, true)
        .applyMatrix4(kit.StoneTorch.matrixWorld.clone().invert());
      const backplate = torch.localToWorld(new THREE.Vector3(0, 0.15, kitBounds.min.z));
      const inward = new THREE.Vector3(0, 0, 1).transformDirection(torch.matrixWorld);
      const ray = new THREE.Raycaster(
        backplate.clone().addScaledVector(inward, 0.2),
        inward.negate(),
      );
      const wall = ray.intersectObjects(
        model.children.filter(({ userData }) => userData.stoneShell && !userData.stoneSurface),
      )[0];
      if (!wall) throw Error('Missing stone behind torch');
      expect(Math.abs(wall.distance - 0.2)).toBeLessThan(0.012);
      expect(Boolean(model.getObjectByName('StoneSkylightDaylight'))).toBe(floor === 3);
      let triangles = 0;
      model.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        const indices = node.geometry.index?.count ?? node.geometry.getAttribute('position').count;
        triangles += (indices / 3) * (node instanceof THREE.InstancedMesh ? node.count : 1);
      });
      expect(triangles).toBeLessThanOrEqual(100_000);
      lightRoomStyle(model, []);
      expect(model.userData.finishLightMap).toBeInstanceOf(THREE.DataTexture);
      view.dispose();
    }
  });
});
