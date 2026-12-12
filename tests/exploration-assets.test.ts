// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { nodeGeometryLoader } from './helpers/gltf-node.ts';

const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const source = 'assets-source/props';
describe('exploration kit receipts', () => {
  it('verifies the service compartment, both paintings and the runtime pump gears against their sources', () => {
    for (const receipts of [
      json(`${source}/pressure-compartment/provenance.json`).inputs,
      json(`${source}/paintings/provenance.json`).sha256,
    ]) {
      for (const [path, hash] of Object.entries(receipts)) expect(digest(path), path).toBe(hash);
    }
    const kit = json(`${source}/puzzle-instruments/manifest.json`);
    expect(kit.pieces).toHaveLength(34);
    for (const [name, hash] of Object.entries(kit.hashes)) {
      const base = name.endsWith('.py')
        ? 'scripts/assets'
        : name.endsWith('.glb')
          ? 'public/assets/props/puzzle-instruments'
          : `${source}/puzzle-instruments`;
      expect(digest(`${base}/${name}`), name).toBe(hash);
    }
    const gears = kit.pump_drive_derivative;
    expect(gears.source_sha256).toBe(kit.hashes['puzzle-instruments.blend']);
    expect(gears.output).toBe('public/assets/props/pressure-works/pump-drive.glb');
    expect(digest('public/assets/props/pressure-works/pump-drive.glb')).toBe(gears.glb_sha256);
    expect(digest('scripts/assets/export-pump-drive.py')).toBe(gears.helper_sha256);
  });
  it('preserves the finished instrument gears when extracting the pump drive', async () => {
    const load = async (file: string) => {
      const bytes = Uint8Array.from(readFileSync(`public/assets/props/${file}.glb`));
      return (await nodeGeometryLoader().parseAsync(bytes.buffer, '')).scene;
    };
    const kit = await load('puzzle-instruments/puzzle-instruments');
    const drive = await load('pressure-works/pump-drive');
    expect(drive.children.map((o) => o.name).sort()).toEqual(['gear_medium', 'gear_small']);
    for (const gear of drive.children) {
      const original = kit.getObjectByName(gear.name);
      if (!original) throw Error(`Missing instrument ${gear.name}`);
      expect(gear.position.length()).toBeLessThan(1e-6);
      const bounds = new Box3().setFromObject(original, true);
      gear.rotation.x = Math.PI / 2;
      const mounted = new Box3().setFromObject(gear, true);
      expect(mounted.min.z).toBeCloseTo(bounds.min.y, 5);
      expect(mounted.max.z).toBeCloseTo(bounds.max.y, 5);
      expect(mounted.getSize(new Vector3()).x).toBeCloseTo(bounds.getSize(new Vector3()).x, 5);
      gear.traverse((part) => {
        if (!(part instanceof Mesh)) return;
        expect(part.geometry.hasAttribute('color')).toBe(true);
        expect(part.geometry.hasAttribute('uv')).toBe(true);
        expect(part.material.map).toBeTruthy();
      });
    }
  });
  it('binds the reusable furniture kit to its generator, Blender source and runtime GLB', () => {
    const prov = json(`${source}/interior-furnishings/provenance.json`);
    expect(digest(prov.generator)).toBe(prov.generator_sha256);
    expect(digest(prov.output)).toBe(prov.glb_sha256);
    expect(digest(`${source}/interior-furnishings/${prov.source}`)).toBe(prov.blend_sha256);
    expect(
      Object.keys(json(`${source}/interior-furnishings/interior-furnishings.report.json`).roots),
    ).toHaveLength(11);
  });
});
