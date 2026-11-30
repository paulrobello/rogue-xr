import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createHandDepthPass } from '../src/xr/hand-depth.ts';

it('draws hand depth and boards in one render and restores live hand properties', () => {
  const world = new THREE.Scene();
  const boards = new THREE.Scene();
  const board = new THREE.Mesh();
  boards.add(board);
  const hands = new THREE.Group();
  const rig = new THREE.Group();
  const hand = new THREE.Mesh();
  const original = hand.material;
  rig.add(hand);
  hands.add(rig);
  world.add(hands);
  const camera = new THREE.PerspectiveCamera();
  const render = vi.fn();
  const depth = createHandDepthPass({ render, compileAsync: vi.fn() }, world, hands);
  rig.visible = false;
  depth.render(boards, camera);
  expect(render).toHaveBeenCalledOnce();
  expect(render).toHaveBeenCalledWith(boards, camera);
  render.mockClear();
  rig.visible = true;
  render.mockImplementationOnce((scene, view) => {
    expect(scene).toBe(boards);
    expect(scene.children).toEqual([board, hands]);
    expect(view).toBe(camera);
    expect(hand.material).toMatchObject({ colorWrite: false, depthWrite: true });
    expect(rig.renderOrder).toBeLessThan(board.renderOrder);
    expect(hand.renderOrder).toBeLessThan(board.renderOrder);
  });
  depth.render(boards, camera);
  expect(render).toHaveBeenCalledTimes(1);
  expect(world.children).toEqual([hands]);
  expect(hand.material).toBe(original);
  expect(hand.renderOrder).toBe(0);
  expect(rig.renderOrder).toBe(0);
  render.mockImplementationOnce(() => {
    throw new Error('render failure');
  });
  expect(() => depth.render(boards, camera)).toThrow('render failure');
  expect(hands.parent).toBe(world);
  expect(hand.material).toBe(original);
  expect(rig.renderOrder).toBe(0);
  depth.dispose();
});

it('prepares both hidden hand variants against the board scene with the live depth material', async () => {
  const world = new THREE.Scene();
  const boards = new THREE.Scene();
  const hands = new THREE.Group();
  hands.visible = false;
  world.add(hands);
  const arm = new THREE.Mesh();
  const skin = new THREE.SkinnedMesh();
  hands.add(arm, skin);
  const originals = [arm.material, skin.material];
  const materials: THREE.Material[] = [];
  const camera = new THREE.Camera();
  const compileAsync = vi.fn(async (object: THREE.Object3D, ..._args: unknown[]) => {
    const mesh = object as THREE.Mesh;
    materials.push(mesh.material as THREE.Material);
    await Promise.resolve();
    expect(mesh.material).toBe(originals[mesh === arm ? 0 : 1]);
    return mesh;
  });
  const render = vi.fn();
  const depth = createHandDepthPass({ render, compileAsync }, world, hands);
  await depth.warm(boards, camera);
  expect(compileAsync.mock.calls).toEqual([
    [arm, camera, boards],
    [skin, camera, boards],
  ]);
  expect(materials[0]).toBe(materials[1]);
  expect(materials[0]).toMatchObject({ colorWrite: false });
  expect(hands.parent).toBe(world);
  expect(render).not.toHaveBeenCalled();
  depth.dispose();
});
