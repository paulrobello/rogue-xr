import * as THREE from 'three';
import { expect, it } from 'vitest';
import { ENEMIES } from '../src/content/enemies.ts';
import { guardedConnection } from '../src/floor/generate.ts';
import { TEST_SEEDS } from '../src/flow/test-seeds.ts';
import { mountFloorView } from '../src/world/floor-view.ts';

it('shows the entire roster in one walk from spawn, without locks or combat', () => {
  const seed = 'ENEMY186';
  const view = mountFloorView(new THREE.Scene(), new THREE.Group(), seed);
  try {
    const { world, encounter } = view;
    const { plan } = world;
    expect(TEST_SEEDS.some((preset) => preset.seed === seed)).toBe(true);
    expect(guardedConnection(plan)).toBeNull();
    expect(world.stairEntry).toBeNull();
    expect(world.coffers).toHaveLength(0);
    const seen: string[] = [];
    for (const room of plan.rooms) {
      if (room.index > 0) {
        const edge = plan.connections.find(([, to]) => to.room === room.index);
        expect(edge?.[0].room).toBe(room.index - 1);
        expect(edge?.puzzleGate).toBeUndefined();
      }
      const bodies = world.enemies.get(room.index) ?? [];
      expect(bodies.length).toBeGreaterThan(0);
      for (const body of bodies) {
        const at = body.getWorldPosition(new THREE.Vector3());
        world.update(at.x, at.z);
        expect(world.current).toBe(room.index);
        expect(encounter.checkTrigger(at)).toBeNull();
        seen.push(body.userData.enemyKind);
      }
    }
    expect(seen.at(-1)).toBe('grand-escapement');
    expect(seen.sort()).toEqual(Object.keys(ENEMIES).sort());
  } finally {
    view.dispose();
  }
});
