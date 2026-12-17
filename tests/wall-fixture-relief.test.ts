// @vitest-environment node
import { mkdirSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { CLUE_ROUTES_VERSION } from '../src/combat/encounter-choice.ts';
import { findPuzzleMount } from '../src/world/puzzle-placement.ts';
import pairs from './fixtures/wall-fixture-pairs.json';
import {
  type AuditAssets,
  fixtureFamily,
  loadAuditAssets,
  measureFloor,
  type ReliefRow,
  recorded,
  recordMount,
  SWITCHBOARD_FALLBACK,
} from './helpers/wall-relief.ts';

vi.mock('../src/world/puzzle-placement.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/world/puzzle-placement.ts')>();
  return {
    ...original,
    findPuzzleMount: (...args: Parameters<typeof original.findPuzzleMount>) => {
      if (args[3] && recorded.refuse.has(args[3])) return null;
      const mount = original.findPuzzleMount(...args);
      if (mount) recordMount(args, mount);
      return mount;
    },
  };
});

type FloorSeed = readonly [string, 1 | 2 | 3, number?];

/**
 * Floors that seated a fixture inside its trim before it was moved clear: the dispatch-return
 * flange, the counterweight assay case and the brass key rack (SWEEP000), the calibration
 * bench's frame (SWEEP00Q), the Stillwind record's dial and the brass key rack (SWEEP007), all
 * on hall/boiler or corridor walls of floor 2. SWEEP002 floor 1 seats themed shelves in front
 * of hall walls 50 to 75 mm behind the mount's plane; a sweep that ignored walls behind the
 * plane measured none of them.
 */
const REGRESSIONS: readonly FloorSeed[] = [
  ['SWEEP000', 2],
  ['SWEEP00Q', 2],
  ['SWEEP007', 2],
  ['SWEEP002', 1],
];

/**
 * Floor seeds picked greedily from a 40-seed sweep (`RELIEF_SWEEP_SEEDS=40`, three floors each)
 * so that, with REGRESSIONS, they reach every fixture and room kit pair that sweep observed.
 */
const COVERAGE: readonly FloorSeed[] = [
  ['SWEEP00T', 3],
  ['SWEEP00E', 1],
  ['SWEEP010', 1],
  ['SWEEP00K', 2],
  ['SWEEP00D', 2],
  ['SWEEPZ0V', 1],
  ['SWEEP00R', 2],
  ['SWEEP00F', 1],
  ['SWEEP014', 2],
  ['SWEEP009', 3],
  ['SWEEP00M', 1],
  ['SWEEP005', 1],
  ['SWEEP00D', 1],
  ['SWEEP009', 1],
  ['SWEEP00V', 1],
  ['SWEEP015', 1],
  ['SWEEP00G', 2],
  ['SWEEP016', 2],
  ['SWEEP005', 2],
  ['SWEEP008', 2],
  ['SWEEP00K', 3],
];

// The reservoir instructions and stencil plate can now sit several doors from their stations.
const CLUE_ROUTES: readonly FloorSeed[] = [
  ['C1AE0011', 1],
  ['C1AE0016', 1],
  ['C1AE0028', 1],
  ['C1AE0108', 1],
  ['C1AE0112', 1],
];

const key = (row: ReliefRow): string => `${fixtureFamily(row.fixture)}|${row.kit}`;

/** Every room template that seats a wall fixture; the guardian vault hosts none. */
const TEMPLATES = ['corridor', 'gear-shaft', 'hall', 'study'];

// Saved Upper Works layouts still seat the lift and return spring in the shaft
// and use the original switchboard and spring workshop bays.
const SAVED_ROUTES: readonly FloorSeed[] = [
  ['SWEEP00K', 2, CLUE_ROUTES_VERSION],
  ['SWEEP00R', 2, CLUE_ROUTES_VERSION],
  ['SWEEP016', 2, CLUE_ROUTES_VERSION],
];

const seen = new Set<string>();
const batches = [
  REGRESSIONS,
  ...[0, 1, 2].map((i) => COVERAGE.filter((_, j) => j % 3 === i)),
  CLUE_ROUTES,
  SAVED_ROUTES,
];

it.each(batches.map((batch, i) => [i, batch] as const))(
  'keeps every wall fixture in front of its room kit trim (batch %i)',
  async (_, batch) => {
    const assets = await loadAuditAssets();
    const rows = batch.flatMap(([seed, floor, version]) =>
      measureFloor(seed, floor, assets, undefined, version),
    );
    for (const row of rows) if (row.samples > 0) seen.add(key(row));
    const buried = rows
      .filter((row) => row.buried > 0)
      .map((row) => `${row.seed} f${row.floor} room ${row.room} ${key(row)}: ${row.buried}`);
    expect(buried, 'fixtures behind trim, with buried sample counts').toEqual([]);
    const unmeasured = rows
      .filter((row) => row.samples === 0 && row.fixtureTris > 0)
      .map((row) => `${row.seed} f${row.floor} room ${row.room} ${key(row)}`);
    expect(unmeasured, 'fixtures in the measurement box that no sample reached').toEqual([]);
  },
  120_000,
);

it('reaches every observed fixture and room kit pair, across all templates', async () => {
  // Run alone, no batch test has filled `seen` yet.
  if (seen.size === 0) {
    const assets = await loadAuditAssets();
    for (const [seed, floor, version] of batches.flat()) {
      const rows = measureFloor(seed, floor, assets, undefined, version);
      for (const row of rows) if (row.samples > 0) seen.add(key(row));
    }
  }
  expect(
    pairs.filter((pair) => !seen.has(pair)),
    'fixture and room kit pairs the seeds no longer reach',
  ).toEqual([]);
  const templates = new Set([...seen].map((pair) => pair.split('|')[1].split('/')[0]));
  expect([...templates].sort()).toEqual(TEMPLATES);
}, 120_000);

it('reports a plate seated 13 mm off a gear-shaft wall as buried', async () => {
  const assets: AuditAssets = await loadAuditAssets();
  const rows = measureFloor('SWEEP000', 2, assets, (view) => {
    const world = view.world;
    const room = world.plan.rooms.findIndex((r) => r.templateId === 'gear-shaft');
    const mount = findPuzzleMount(world, [room], [], 'control', 0.2, 0.3);
    if (!mount) throw Error('no control mount in the gear-shaft room');
    const group = world.roomGroups[room];
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.3, 0.01),
      new THREE.MeshStandardMaterial(),
    );
    plate.name = 'flush-control-plate';
    plate.position.copy(mount.wallSurface).setY(1.02);
    plate.rotation.y = mount.yaw;
    plate.translateZ(0.013 + 0.005);
    group.add(plate);
  });
  const control = rows.find((row) => row.step === 'control');
  expect(control?.buried, 'the harness must see rail relief over a flush plate').toBeGreaterThan(0);
}, 60_000);

it.each([
  ['SWEEP005', 'hall'],
  ['SWEEP00A', 'study'],
] as const)(
  'seats the dark-circuit fallback switchboard (%s, %s) on its wall, in front of its trim',
  async (seed, template) => {
    // No seed sends the switchboard to its fallback wall, so refuse the mount search to reach it.
    const assets = await loadAuditAssets();
    recorded.refuse.add('dark-circuit-switchboard');
    let rows: ReliefRow[];
    try {
      rows = measureFloor(seed, 2, assets);
    } finally {
      recorded.refuse.delete('dark-circuit-switchboard');
    }
    const board = rows.filter((row) => row.fixture === `dark-circuit:${SWITCHBOARD_FALLBACK}`);
    expect(board.map((row) => row.kit.split('/')[0])).toEqual([template]);
    expect(board[0].samples, 'fallback board measured against its wall').toBeGreaterThan(400);
    expect(board[0].buried, 'fallback board behind trim').toBe(0);
    // A mounted board's front stands 125 mm off its wall; the fallback seats its board the same way.
    expect(Math.abs(board[0].gap - 0.125), 'fallback board front off its wall').toBeLessThanOrEqual(
      0.005,
    );
  },
  60_000,
);

const sweep = Number(process.env.RELIEF_SWEEP_SEEDS ?? 0);

it.skipIf(!sweep)(
  'sweeps wall fixtures against trim relief',
  async () => {
    const assets = await loadAuditAssets();
    const rows: ReliefRow[] = [];
    const only = process.env.RELIEF_FLOORS?.split(',').map(Number) ?? [1, 2, 3];
    const from = Number(process.env.RELIEF_SWEEP_FROM ?? 0);
    for (let i = from; i < from + sweep; i++) {
      // Seeds are Crockford base32 (no I, L, O or U); such an index takes its own Z-led name.
      const digits = i.toString(32).toUpperCase().padStart(3, '0');
      const seed = /[ILOU]/.test(digits)
        ? `SWEEPZ${digits.slice(1).replace(/[ILOU]/g, (c) => 'WXYV'['ILOU'.indexOf(c)])}`
        : `SWEEP${digits}`;
      for (const floor of only as (1 | 2 | 3)[]) rows.push(...measureFloor(seed, floor, assets));
      mkdirSync('/tmp/rxr-audit', { recursive: true });
      writeFileSync(process.env.RELIEF_OUT ?? '/tmp/rxr-audit/rows.json', JSON.stringify(rows));
    }
    expect(rows.length).toBeGreaterThan(0);
  },
  3_000_000,
);
