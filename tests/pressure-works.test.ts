// @vitest-environment node
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHOWCASE_UPPER_SEED } from '../src/floor/generate.ts';
import { mountFloorView } from '../src/world/floor-view.ts';
import { dressPumpMaterials } from '../src/world/pump-materials.ts';
import { nodeGeometryLoader } from './helpers/gltf-node.ts';

describe('Pressure Works on a playable floor', () => {
  it('keeps real drive gears on visible axles and dresses real gallery pipes with PBR response', async () => {
    const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), 'P1PE0028');
    const works = floor.pressure;
    if (!works) throw new Error('missing pressure works');
    const load = async (name: string) => {
      const bytes = await readFile(`public/assets/props/pressure-works/${name}.glb`);
      return (await nodeGeometryLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene;
    };
    const drive = await load('pump-drive');
    const manifold = await load('manifold');
    works.dress({ 'pump-drive': drive, manifold });
    works.pump.updateWorldMatrix(true, true);
    const local = works.pump.matrixWorld.clone().invert();
    for (const name of ['gear_small', 'gear_medium']) {
      const shaft = works.pump.getObjectByName(`pressure-drive-${name}-axle`);
      const gear = works.pump.getObjectByName(name);
      if (!(shaft instanceof THREE.Mesh) || !gear) throw Error('Missing drive hardware');
      const from = new THREE.Vector3(shaft.position.x, shaft.position.y, 1);
      const ray = new THREE.Raycaster(from, new THREE.Vector3(0, 0, -1));
      manifold.updateMatrixWorld(true);
      const face = ray.intersectObject(manifold)[0].point.z;
      const support = new THREE.Box3().setFromObject(shaft).applyMatrix4(local);
      const wheel = new THREE.Box3().setFromObject(gear).applyMatrix4(local);
      expect(support.min.z).toBeLessThan(face);
      expect(support.max.z).toBeGreaterThan(wheel.max.z);
      expect(support.max.z - wheel.max.z).toBeLessThan(0.03);
    }
    const gallery = await load('gallery-pipes');
    const pipe = gallery.children.find(
      (n) => n instanceof THREE.Mesh && n.material.name.startsWith('copper'),
    );
    if (!(pipe instanceof THREE.Mesh)) throw Error('Missing gallery copper');
    const map = new THREE.Texture();
    const pbr = new THREE.MeshStandardMaterial({ map });
    dressPumpMaterials(
      { 'gallery-pipes': gallery },
      {
        manifest: {
          'brass-aged': {
            tileMeters: 0.4,
            maps: { basecolor: 'base', normal: 'normal', orm: 'orm' },
          },
        },
        materials: new Map([['brass-aged', pbr]]),
      },
    );
    expect(pipe.material.map).toBe(map);
    for (const name of ['gauge-needle-0', 'sight-fluid']) {
      const instrument = gallery.getObjectByName(name);
      if (!(instrument instanceof THREE.Mesh)) throw Error(name);
      expect(instrument.material.map).toBeNull();
    }
    floor.dispose();
  });
  it('retains original saved layouts and only adds new rooms to a current floor', () => {
    for (const contentVersion of [1, 2, 3]) {
      const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), 'P1PE0028', {
        contentVersion,
      });
      expect(Boolean(floor.pressure)).toBe(contentVersion === 3);
      expect(Boolean(floor.world.plan.pressureWing)).toBe(contentVersion === 3);
      floor.dispose();
    }
  });
  it('does not attach the pressure wing to Upper Works, including showcase layouts', () => {
    for (const seed of ['P1PE0028', SHOWCASE_UPPER_SEED]) {
      const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), seed, {
        floorNumber: 2,
        contentVersion: 4,
      });
      expect(floor.world.plan.pressureWing).toBeUndefined();
      expect(floor.pressure).toBeNull();
      floor.dispose();
    }
  });
  it('animates the shared candle emitter from the floor clock', () => {
    const rig = new THREE.Group();
    const view = mountFloorView(new THREE.Scene(), rig, 'N0TE0032');
    const material = new THREE.MeshStandardMaterial({
      emissive: 0xffca70,
      emissiveIntensity: 0.85,
    });
    view.setCandleMaterials([material], false);
    view.update(rig, 0.22);
    expect(material.emissiveIntensity).toBeGreaterThan(0.85);
    view.dispose();
    material.dispose();
  });
  it('picks individual front-facing valves within reach, respects obstructions, and locks the solved station', () => {
    const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), 'P1PE0028');
    const works = floor.pressure,
      wing = floor.world.plan.pressureWing;
    if (!works || !wing) throw new Error('Expected the entry hall pressure wing');
    const origin = works.pump.localToWorld(new THREE.Vector3(0, 1.58, 2.35));
    const dir = (i: number) =>
      works.targets[i].getWorldPosition(new THREE.Vector3()).sub(origin).normalize();
    expect(works.pick(origin, dir(0))).toBeNull();
    floor.world.update(origin.x, origin.z);
    expect(floor.world.current).toBe(wing.pumpRoom);
    for (const i of [0, 1, 2]) {
      const picked = works.pick(origin, dir(i));
      expect(picked?.action).toBe('turn');
      if (picked?.action === 'turn') expect(picked.valve).toBe(i);
    }
    const rear = works.pump.localToWorld(new THREE.Vector3(0, 1.19, -0.7));
    const centre = works.targets[1].getWorldPosition(new THREE.Vector3());
    expect(works.pick(rear, centre.clone().sub(rear).normalize())).toBeNull();
    const far = works.pump.localToWorld(new THREE.Vector3(0, 1.19, 5));
    expect(works.pick(far, centre.clone().sub(far).normalize())).toBeNull();
    const wheel = works.pump.getObjectByName('valve-1');
    if (!wheel) throw new Error('Valve pivot missing');
    const start = wheel.quaternion.clone();
    works.sync({ dials: [1, 2, 1], solved: false }, true);
    expect(wheel.quaternion.angleTo(start)).toBeCloseTo(0);
    works.update(0.3);
    expect(wheel.quaternion.angleTo(start)).toBeCloseTo((2 * Math.PI) / 3);
    works.sync({ dials: [1, 3, 2], solved: true });
    expect(works.pick(origin, dir(1))).toBeNull();
    floor.dispose();
    expect(works.pump.parent).toBeNull();
  });
  it('isolates the primer handle from all three wheel rims for near grip and oblique controller rays', () => {
    const floor = mountFloorView(new THREE.Scene(), new THREE.Group(), 'MAPTEST2');
    const works = floor.pressure;
    if (!works) throw Error('missing pump');
    const point = (x: number, y: number, z: number) =>
      works.pump.localToWorld(new THREE.Vector3(x, y, z));
    const front = point(0.5, 1.5, 2.2);
    floor.world.update(front.x, front.z);
    const shot = (origin: THREE.Vector3, at: THREE.Vector3) =>
      works.pick(origin, at.clone().sub(origin).normalize());
    const handle = point(1.1, 0.81, 0.527);
    for (const eye of [front, point(-0.48, 1.24, 1.7), point(1.58, 1.75, 2.15)]) {
      expect(shot(eye, handle)?.action).toBe('prime');
      for (const [i, x] of [-0.82, 0, 0.82].entries()) {
        for (const dx of [0, 0.2, -0.2]) {
          const rim = point(x + dx, 1.05, 0.412);
          expect(shot(eye, rim)).toMatchObject({ action: 'turn', valve: i });
          expect(works.near(rim)).toMatchObject({ action: 'turn', valve: i });
        }
        expect(shot(eye, point(x, 1.49, 0.412))).toBeNull();
      }
    }
    expect(works.near(handle)?.action).toBe('prime');
    expect(works.near(point(1.06, 0.839, 0.5))?.action).toBe('prime');
    expect(works.near(point(0.82, 1.39, 0.412))).toBeNull();
    floor.dispose();
  });
});
