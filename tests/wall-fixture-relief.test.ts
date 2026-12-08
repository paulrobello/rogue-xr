// @vitest-environment node
import { mkdirSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { findPuzzleMount } from '../src/world/puzzle-placement.ts';
import pairs from './fixtures/wall-fixture-pairs.json';
import {
  type AuditAssets,
  fixtureFamily,
  loadAuditAssets,
  measureFloor,
  type ReliefRow,
  recordMount,
} from './helpers/wall-relief.ts';

vi.mock('../src/world/puzzle-placement.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/world/puzzle-placement.ts')>();
  return {
    ...original,
    findPuzzleMount: (...args: Parameters<typeof original.findPuzzleMount>) => {
      const mount = original.findPuzzleMount(...args);
      if (mount) recordMount(args, mount);
      return mount;
    },
  };
});

/** Floor seeds picked so that together they host every fixture family at least once. */
const SEEDS: readonly (readonly [string, 1 | 2 | 3])[] = [
  ['SWEEP002', 3],
  ['SWEEP00E', 2],
  ['SWEEP00E', 1],
  ['SWEEP008', 2],
  ['SWEEP003', 2],
  ['SWEEP005', 1],
  ['SWEEP002', 1],
];

/**
 * Judged not visibly clipped in the engine (seated-view shots, rxr-audit): a grid sliver where a
 * kit mesh's edge meets trim. A fixture may not exceed the sample count recorded here.
 */
const SLIVERS: Readonly<Record<string, number>> = {
  'dispatch:dispatch-return|corridor/baked': 1,
  'calibration:calibration-bench|hall/boiler': 15,
  'conservatory:archive-record|hall/boiler': 3,
};

const key = (row: ReliefRow): string => `${fixtureFamily(row.fixture)}|${row.kit}`;

it('keeps every wall fixture in front of its room kit trim, across all templates', async () => {
  const assets = await loadAuditAssets();
  const rows = SEEDS.flatMap(([seed, floor]) => measureFloor(seed, floor, assets));
  const observed = new Set(rows.filter((row) => row.samples > 0).map(key));
  expect(
    pairs.filter((pair) => !observed.has(pair)),
    'fixture and room kit pairs the seeds no longer reach',
  ).toEqual([]);
  const buried = new Map<string, number>();
  for (const row of rows)
    if (row.buried > (SLIVERS[key(row)] ?? 0))
      buried.set(`${row.seed} f${row.floor} room ${row.room} ${key(row)}`, row.buried);
  expect([...buried], 'fixtures behind trim, with buried sample counts').toEqual([]);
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

const sweep = Number(process.env.RELIEF_SWEEP_SEEDS ?? 0);

it.skipIf(!sweep)(
  'sweeps wall fixtures against trim relief',
  async () => {
    const assets = await loadAuditAssets();
    const rows: ReliefRow[] = [];
    const only = process.env.RELIEF_FLOORS?.split(',').map(Number) ?? [1, 2, 3];
    for (let i = 0; i < sweep; i++) {
      const seed = `SWEEP${i
        .toString(32)
        .toUpperCase()
        .padStart(3, '0')
        .replace(/[ILOU]/g, 'Z')}`;
      for (const floor of only as (1 | 2 | 3)[]) rows.push(...measureFloor(seed, floor, assets));
      mkdirSync('/tmp/rxr-audit', { recursive: true });
      writeFileSync(process.env.RELIEF_OUT ?? '/tmp/rxr-audit/rows.json', JSON.stringify(rows));
    }
    expect(rows.length).toBeGreaterThan(0);
  },
  3_000_000,
);
