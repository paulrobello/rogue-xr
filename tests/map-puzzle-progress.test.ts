import { expect, it } from 'vitest';
import { ENCOUNTER_CONTENT_VERSION } from '../src/combat/encounter-choice.ts';
import { type FloorPlan, generateFloor } from '../src/floor/generate.ts';
import { RunFlow } from '../src/flow/flow.ts';
import { type LogbookMap, paintMapPage } from '../src/flow/logbook-map.ts';
import { mapPuzzleProgress } from '../src/flow/map-puzzle-progress.ts';
import { type MapFixtureSites, validateSnapshot } from '../src/persist/saves.ts';
import { pressureTarget } from '../src/rules/pressure.ts';
import { createWorkshop } from '../src/rules/workshop.ts';

const make = () =>
  new RunFlow({ workshop: createWorkshop(), starterDeck: ['strike'], rewardPool: ['strike'] });

it('keeps the floor total stable as a puzzle is solved and after travel and Continue', () => {
  const seed = 'SP1RE010';
  const flow = make();
  flow.newRun(seed);
  const plan: FloorPlan = {
    ...generateFloor(seed),
    pressureWing: { gallery: 1, pumpRoom: 2, source: { room: 0, door: 'n' } },
  };
  const lower: MapFixtureSites = {
    floor: 1,
    bookRooms: [0],
    windowCache: true,
    bells: false,
    calibration: false,
    counterweight: false,
  };
  flow.recordMapFixtures(lower);
  const progress = (state: RunFlow) => {
    const run = state.run;
    const explored = state.explorationOnFloor(1);
    if (!run || !explored) throw Error('Missing floor progress');
    return mapPuzzleProgress(
      plan,
      explored,
      run,
      ENCOUNTER_CONTENT_VERSION,
      state.mapFixturesOnFloor(1),
    );
  };
  expect(progress(flow)).toEqual({ completed: 0, total: 3, surveyed: true });
  for (const clue of ['A', 'B', 'C'] as const) flow.collectPressureNote(2, clue);
  for (const [valve, setting] of pressureTarget(seed).entries()) {
    for (let i = 1; i < setting; i++) flow.turnPressureValve(2, valve as 0 | 1 | 2);
  }
  expect(progress(flow).completed).toBe(0);
  expect(flow.primePressure(2)?.doorOpen).toBe(false);
  expect(progress(flow)).toEqual({ completed: 1, total: 3, surveyed: true });
  expect(flow.travelToFloor(2, 0)).toBe(true);
  expect(progress(flow)).toEqual({ completed: 1, total: 3, surveyed: true });
  const restored = make();
  expect(restored.continueRun(validateSnapshot(flow.snapshot()))).toBe(true);
  expect(restored.mapFixturesOnFloor(1)).toEqual(lower);
  expect(progress(restored)).toEqual({ completed: 1, total: 3, surveyed: true });
  expect(restored.mapFixturesOnFloor(2)).toBeUndefined();
});

it('paints each floor percentage with the count of completed objectives', () => {
  const text: string[] = [];
  const context = new Proxy(
    {},
    {
      get: (_, key) => (key === 'fillText' ? (line: string) => text.push(line) : () => undefined),
    },
  ) as CanvasRenderingContext2D;
  const map: LogbookMap = { floor: 2, totalRooms: 3, rooms: [], doors: [] };
  paintMapPage(
    context,
    {
      ...map,
      puzzleProgress: { completed: 2, total: 3, surveyed: true },
    },
    true,
  );
  expect(text).toContain('Puzzles & secrets · 66% (2/3)');
  paintMapPage(
    context,
    {
      ...map,
      puzzleProgress: { completed: 0, total: 0, surveyed: true },
    },
    true,
  );
  expect(text).toContain('No puzzles or secrets');
});

it('separates the left-page marker instruction, door legend and room key', () => {
  const baselines = new Map<string, number>();
  const context = new Proxy(
    {},
    {
      get: (_, key) =>
        key === 'fillText'
          ? (line: string, _x: number, y: number) => baselines.set(line, y)
          : () => undefined,
    },
  ) as CanvasRenderingContext2D;
  const map: LogbookMap = { floor: 1, totalRooms: 1, rooms: [], doors: [] };
  for (const [tool, hint] of [
    [null, 'Choose an icon, then select a spot on the map.'],
    ['star', 'Select a spot in an explored room.'],
    ['erase', 'Select a marker to erase it.'],
  ] as const) {
    baselines.clear();
    paintMapPage(context, map, false, undefined, false, 0, { tool, markers: [] });
    const help = baselines.get(hint) ?? -1;
    const legend = baselines.get('Locked') ?? -1;
    expect(baselines.get('Enemy')).toBe(baselines.get('Puzzle'));
    expect(help).toBeGreaterThan(0);
    expect(legend - help).toBeGreaterThanOrEqual(26);
    expect((baselines.get('Explored room') ?? -1) - legend).toBeGreaterThanOrEqual(34);
  }
});
