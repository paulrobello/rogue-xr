import { IDBFactory } from 'fake-indexeddb';
import { expect, it } from 'vitest';
import { RunFlow } from '../src/flow/flow.ts';
import { activePuzzlePages } from '../src/flow/logbook-puzzles.ts';
import { bindFlowPersistence } from '../src/flow/persist.ts';
import { closeDb, openDb } from '../src/persist/db.ts';
import { loadRunSnapshot, validateSnapshot } from '../src/persist/saves.ts';
import { ORGAN_REWARD, organSequence } from '../src/rules/salon-organ.ts';
import { createWorkshop } from '../src/rules/workshop.ts';

const game = () =>
  new RunFlow({ workshop: createWorkshop(), starterDeck: ['strike'], rewardPool: ['defend'] });

it('files the discovered score before playing any key and retains it across Continue', () => {
  const flow = game();
  flow.newRun('PAT00000');
  const score = {
    id: 'salon-music-book',
    title: 'Salon Air',
    body: '7 · 5 · 3 · 1',
    origin: 'Music Salon',
  } as const;
  expect(activePuzzlePages(flow).some((p) => p.puzzle === 'Music Salon')).toBe(false);
  expect(flow.saveWorldClue(score)).toBe('added');
  expect(flow.saveWorldClue(score)).toBe('present');
  const resume = game();
  expect(resume.continueRun(validateSnapshot(flow.snapshot()))).toBe(true);
  expect(activePuzzlePages(resume).filter((p) => p.puzzle === 'Music Salon')).toMatchObject([
    { text: score.body, resolved: false },
  ]);
});

it('uses the run seed for four distinct notes', () => {
  const phrase = organSequence('SP1R-E001');
  expect(phrase).toEqual(organSequence('SP1RE001'));
  expect(new Set(phrase).size).toBe(4);
  expect(phrase).not.toEqual(organSequence('SP1RE002'));
});

it('resets on a mistake, resumes the phrase and awards cogs only on first completion', async () => {
  const db = await openDb(new IDBFactory());
  let flow = game();
  const seed = 'DNGS80EC';
  const [a, b, c, d] = organSequence(seed);
  expect(flow.playOrganNote(a)).toBe(false);
  const save = bindFlowPersistence(flow, db);
  try {
    flow.newRun(seed);
    flow.enterRoom(17);
    const start = flow.run?.cogs ?? 0;
    flow.playOrganNote(a);
    flow.playOrganNote(c);
    expect(flow.run?.organProgress).toBe(0);
    flow.playOrganNote(a);
    flow.playOrganNote(b);
    await save.flushed();
    const snap = await loadRunSnapshot(db);
    if (!snap) throw Error('No organ save');
    expect(snap.run.organProgress).toBe(2);
    expect(() => validateSnapshot({ ...snap, run: { ...snap.run, organProgress: 5 } })).toThrow();
    flow = game();
    expect(flow.continueRun(snap)).toBe(true);
    flow.playOrganNote(c);
    expect(flow.run?.cogs).toBe(start);
    flow.playOrganNote(d);
    expect(flow.run?.organProgress).toBe(4);
    expect(flow.travelToFloor(2, 0)).toBe(true);
    expect(flow.playOrganNote(a)).toBe(false);
    expect(flow.travelToFloor(1, 17)).toBe(true);
    const restored = game();
    expect(restored.continueRun(validateSnapshot(flow.snapshot()))).toBe(true);
    for (const note of [a, b, c, d]) expect(restored.playOrganNote(note)).toBe(true);
    expect(restored.run?.cogs).toBe(start + ORGAN_REWARD);
    expect(restored.run?.organProgress).toBe(4);
  } finally {
    save.dispose();
    closeDb(db);
  }
});
