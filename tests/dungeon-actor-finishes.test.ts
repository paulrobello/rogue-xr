// @vitest-environment node
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { parseEnemyAsset, parseEnemyManifest } from '../src/enemies/enemy-asset.ts';

it.each([
  ['lantern-bailiff', 'armor-steel', 'brass-aged', 'lantern-sweep'],
  ['mortar-scarab', 'limestone', 'stone-floor', 'mortar-rake'],
])(
  '%s keeps its textured armor and vertex shading through a combat cycle',
  async (id, shell, finish, move) => {
    const base = `public/assets/enemies/${id}/${id}`;
    const manifest = parseEnemyManifest(
      JSON.parse(await readFile(`${base}.manifest.json`, 'utf8')),
      id,
    );
    const bytes = Uint8Array.from(await readFile(`${base}.glb`));
    const materials = new Map(
      ['brass-aged', 'stone-floor'].map((key) => [
        key,
        new THREE.MeshStandardMaterial({
          map: new THREE.Texture(),
          normalMap: new THREE.Texture(),
        }),
      ]),
    );
    const asset = await parseEnemyAsset(bytes.buffer, manifest, { materials, manifest: {} });
    const actor = asset.spawn();
    try {
      const meshes = new Map<
        string,
        THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
      >();
      actor.object.traverse((o) => {
        if (o instanceof THREE.SkinnedMesh) meshes.set(o.material.name, o);
      });
      expect(meshes.size).toBe(4);
      for (const [slot, set] of [
        ['aged-brass', 'brass-aged'],
        [shell, finish],
      ]) {
        const mesh = meshes.get(slot);
        if (!mesh) throw new Error(`missing ${slot}`);
        expect(mesh.material.map).toBe(materials.get(set)?.map);
        expect(mesh.material.normalMap).toBe(materials.get(set)?.normalMap);
        expect(mesh.material.vertexColors).toBe(true);
        const color = mesh.geometry.getAttribute('color');
        const uv = mesh.geometry.getAttribute('uv');
        const shades = Array.from({ length: color.count }, (_, i) => color.getX(i));
        expect(Math.max(...shades) - Math.min(...shades)).toBeGreaterThan(0.3);
        const bounds = new THREE.Box2().setFromPoints(
          Array.from({ length: uv.count }, (_, i) => new THREE.Vector2(uv.getX(i), uv.getY(i))),
        );
        const extent = bounds.getSize(new THREE.Vector2());
        expect(Math.min(extent.x, extent.y)).toBeGreaterThan(0.1);
        if (slot === 'limestone') {
          // The continuous slab ends at the grout lines in the shared, bottom-up atlas.
          const slab = new THREE.Box2(
            new THREE.Vector2(0.63, 0.625),
            new THREE.Vector2(0.92, 0.86),
          );
          expect(slab.containsBox(bounds)).toBe(true);
        }
      }
      const glow = meshes.get('amber-core')?.material;
      if (!glow) throw new Error('missing core');
      const brightness = glow.emissiveIntensity;
      actor.showIntent(move);
      actor.update(1);
      actor.attack(move);
      actor.update(manifest.actionTimings?.[move]?.impact ?? 0);
      expect(actor.state).toBe(`action-${move}`);
      actor.hit();
      actor.update(0.01);
      expect(glow.emissiveIntensity).toBeGreaterThan(brightness);
      actor.reset();
      expect(glow.emissiveIntensity).toBeCloseTo(brightness);
      expect(actor.state).toBe('idle');
    } finally {
      actor.dispose();
      asset.dispose();
      for (const material of materials.values()) {
        material.map?.dispose();
        material.normalMap?.dispose();
        material.dispose();
      }
    }
  },
);
