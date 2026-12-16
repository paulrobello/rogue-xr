// @vitest-environment node
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ENEMIES, type EnemyKind } from '../src/content/enemies.ts';
import { parseEnemyAsset, parseEnemyManifest } from '../src/enemies/enemy-asset.ts';

async function load(id: EnemyKind) {
  const base = `public/assets/enemies/${id}/${id}`;
  const manifest = parseEnemyManifest(
    JSON.parse(readFileSync(base + '.manifest.json', 'utf8')),
    id,
  );
  return parseEnemyAsset(Uint8Array.from(readFileSync(base + '.glb')).buffer, manifest);
}

async function loadWithManifest(id: EnemyKind, edit: (raw: Record<string, unknown>) => void) {
  const base = `public/assets/enemies/${id}/${id}`;
  const raw = JSON.parse(readFileSync(base + '.manifest.json', 'utf8')) as Record<string, unknown>;
  edit(raw);
  const manifest = parseEnemyManifest(raw, id);
  return parseEnemyAsset(Uint8Array.from(readFileSync(base + '.glb')).buffer, manifest);
}

describe('Foundry actor lifecycle', () => {
  it.each(['furnace-mite', 'glasswing-scrivener', 'null-crown-auditor'] as const)(
    'holds each %s tell and returns to it after a hit',
    async (id) => {
      const asset = await load(id);
      const actor = asset.spawn();
      try {
        for (const move of ENEMIES[id].moves) {
          actor.showIntent(move.id);
          const name = `intent-${move.id}` as const;
          expect(actor.state).toBe(name);
          actor.update(1.1);
          const action = actor.action(name);
          const held = action.time;
          expect(held).toBeCloseTo(action.getClip().duration);
          actor.showIntent(move.id);
          actor.update(0.2);
          expect(action.time).toBe(held);
          actor.hit();
          actor.update(1);
          expect(actor.state).toBe(name);
        }
        actor.reset();
        expect(actor.state).toBe('idle');
      } finally {
        actor.dispose();
        asset.dispose();
      }
    },
  );
  it('preserves both enamel variants across freeze and thaw, without tinting the other mite', async () => {
    const asset = await load('furnace-mite'),
      one = asset.spawn(0),
      two = asset.spawn(1);
    try {
      const read = (obj: THREE.Object3D) => {
        let color = -1;
        obj.traverse((c) => {
          if (c instanceof THREE.Mesh && c.material.name === 'foundry-mark')
            color = c.material.color.getHex();
        });
        return color;
      };
      expect(one.object.getObjectByName('furnace-mark-extra')?.visible).toBe(false);
      expect(two.object.getObjectByName('furnace-mark-extra')?.visible).toBe(true);
      const original = read(one.object);
      expect(original).toBe(0xa52533);
      expect(read(two.object)).toBe(0xfff1c7);
      one.freeze();
      one.showIntent('stoke');
      expect(read(one.object)).toBe(original);
      expect(read(two.object)).toBe(0xfff1c7);
    } finally {
      one.dispose();
      two.dispose();
      asset.dispose();
    }
  });
  it('keeps the Auditor stamp raised during the warning and drops it for the actual Levy impact', async () => {
    const asset = await load('null-crown-auditor'),
      actor = asset.spawn();
    try {
      actor.showIntent('levy');
      actor.update(0.8);
      expect(actor.state).toBe('intent-levy');
      const cues: string[] = [];
      actor.onEvent = (event) => cues.push(event);
      actor.attack('levy');
      actor.update(0.55);
      expect(actor.state).toBe('action-levy');
      expect(cues).not.toContain('impact');
      actor.update(0.08);
      expect(cues).toContain('impact');
      actor.showIntent('tally');
      actor.update(0.5);
      expect(actor.state).toBe('intent-tally');
    } finally {
      actor.dispose();
      asset.dispose();
    }
  });

  it('keeps legacy damaging moves on the authored attack clip', async () => {
    const asset = await load('cog-sentry');
    const actor = asset.spawn();
    try {
      actor.attack();
      expect(actor.state).toBe('attack');
    } finally {
      actor.dispose();
      asset.dispose();
    }
  });

  it('uses authored action timing for a custom action and falls back for untimed actions', async () => {
    const baseline = await load('null-crown-auditor');
    const duration = baseline.moveClips.get('action-levy')?.duration ?? 0;
    baseline.dispose();
    const asset = await loadWithManifest('null-crown-auditor', (raw) => {
      raw.actionTimings = { levy: { duration, impact: 0.25 } };
    });
    const actor = asset.spawn();
    try {
      expect(actor.timingForMove('reconcile').duration).toBe(1);
      const cues: string[] = [];
      actor.showIntent('levy');
      actor.onEvent = (event) => cues.push(event);
      actor.attack('levy');
      actor.update(0.3);
      expect(actor.state).toBe('action-levy');
      expect(cues).toContain('impact');
      actor.update(duration);
      expect(actor.state).toBe('intent-levy');
    } finally {
      actor.dispose();
      asset.dispose();
    }
  });
});

describe('Clockwork fauna actor lifecycle', () => {
  it.each(['copper-scorpion', 'chime-heron', 'coil-snail', 'vesper-owl'] as const)(
    'plays the %s move cues, survives interruption and resets after death',
    async (id) => {
      // Node lacks an image decoder. The browser check exercises actual PNG decoding.
      vi.stubGlobal('self', globalThis);
      vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
        const header = new DataView(await blob.arrayBuffer());
        return { width: header.getUint32(16), height: header.getUint32(20), close() {} };
      });
      const asset = await load(id).finally(() => vi.unstubAllGlobals());
      const actor = asset.spawn();
      try {
        actor.freeze();
        actor.update(0.5);
        expect(actor.frozen).toBe(true);
        actor.unfreeze();
        for (const move of ENEMIES[id].moves) {
          actor.showIntent(move.id);
          actor.update(1);
          expect(actor.state).toBe(`intent-${move.id}`);
          actor.hit();
          actor.update(actor.action('hit').getClip().duration + 0.1);
          expect(actor.state).toBe(`intent-${move.id}`);
          const timing = actor.timingForMove(move.id);
          const events: string[] = [];
          actor.onEvent = (event) => events.push(event);
          actor.attack(move.id);
          expect(actor.state).toBe(`action-${move.id}`);
          actor.update(timing.impact - 0.01);
          expect(events).toEqual([]);
          actor.update(0.02);
          expect(events).toEqual(['impact']);
          if (move.id === 'pincer-snap') expect(timing.secondImpact).toBeGreaterThan(timing.impact);
          actor.update(timing.duration);
          expect(actor.state).toBe(`intent-${move.id}`);
        }
        const death = actor.die();
        actor.update(actor.action('death').getClip().duration + 0.1);
        await death;
        actor.reset();
        expect(actor.dead).toBe(false);
        expect(actor.state).toBe('idle');
      } finally {
        actor.dispose();
        asset.dispose();
      }
    },
  );
});

describe('Clockwork fauna strike direction', () => {
  it.each([
    ['copper-scorpion', 'tail-strike'],
    ['chime-heron', 'beak-lunge'],
  ] as const)('%s reaches toward the player at impact', async (id, move) => {
    const asset = await load(id);
    const actor = asset.spawn();
    try {
      const tip = actor.socket('socket-weapon');
      if (!tip) throw new Error(`Missing strike socket on ${id}`);
      actor.update(0);
      const rest = tip.getWorldPosition(new THREE.Vector3());
      actor.showIntent(move);
      actor.update(1);
      actor.attack(move);
      actor.update(actor.timingForMove(move).impact);
      const impact = tip.getWorldPosition(new THREE.Vector3());
      // Enemy models face local -Z. A downward-only motion can disappear behind the torso.
      expect(impact.z).toBeLessThan(rest.z - 0.2);
    } finally {
      actor.dispose();
      asset.dispose();
    }
  });
});
