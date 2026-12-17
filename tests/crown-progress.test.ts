import { describe, expect, it } from 'vitest';
import { ENCOUNTER_CONTENT_VERSION } from '../src/combat/encounter-choice.ts';
import { STARTER_DECK } from '../src/content/cards.ts';
import { REWARD_POOL } from '../src/content/rewards.ts';
import { RunFlow } from '../src/flow/flow.ts';
import { snapshotRun, validateSnapshot } from '../src/persist/saves.ts';
import { dispatchDestination } from '../src/rules/dispatch.ts';
import { prismOrder } from '../src/rules/prism-signal.ts';
import { createRun } from '../src/rules/run.ts';
import { pipeTarget } from '../src/rules/speaking-pipes.ts';
import { createWorkshop } from '../src/rules/workshop.ts';

const flow = (): RunFlow =>
  new RunFlow({ workshop: createWorkshop(), starterDeck: STARTER_DECK, rewardPool: REWARD_POOL });

describe('crown route progress', () => {
  it('collects the run-global Crown Key once and round-trips it through a save', () => {
    const game = flow();
    const seed = 'SP1RE002';
    expect(game.newRun(seed)).toBe(true);
    expect(game.collectCrownKey()).toBe(false);
    game.travelToFloor(2, 0);
    game.travelToFloor(3, 0);
    expect(game.collectCrownKey()).toBe(false);
    for (const channel of prismOrder(seed)) {
      for (let i = 0; i < 3 && game.prismSignal.orientation !== channel; i++) game.turnPrism();
      expect(game.latchPrismReceiver(channel)).toBeTruthy();
    }
    expect(game.collectCrownKey()).toBe(true);
    expect(game.collectCrownKey()).toBe(false);
    expect(game.crownKey).toBe(true);
    expect(game.canEnterPuzzleGate('guardian')).toBe(false);
    expect(game.unlockGuardianVault()).toBe(false);
    const resumed = flow();
    expect(resumed.continueRun(validateSnapshot(JSON.parse(JSON.stringify(game.snapshot()))))).toBe(
      true,
    );
    expect(resumed.crownKey).toBe(true);
    resumed.travelToFloor(2, 0);
    resumed.travelToFloor(1, 0);
    expect(resumed.unlockGuardianVault()).toBe(true);
    expect(resumed.unlockGuardianVault()).toBe(false);
    const opened = flow();
    opened.continueRun(validateSnapshot(JSON.parse(JSON.stringify(resumed.snapshot()))));
    expect(opened.canEnterPuzzleGate('guardian')).toBe(true);
  });

  it('keeps Crown Key and guardian defeat across floor travel', () => {
    const game = flow();
    const seed = 'SP1RE001';
    game.newRun(seed);
    game.travelToFloor(2, 0);
    game.travelToFloor(3, 0);
    for (const channel of prismOrder(seed)) {
      for (let i = 0; i < 3 && game.prismSignal.orientation !== channel; i++) game.turnPrism();
      game.latchPrismReceiver(channel);
    }
    expect(game.collectCrownKey()).toBe(true);
    expect(game.travelToFloor(2, 0)).toBe(true);
    expect(game.unlockGuardianVault()).toBe(true);
    expect(game.crownKey).toBe(true);
    expect(game.fightStarted(1)).toBe(true);
    expect(game.fightEnded({ room: 1, outcome: 'win', tier: 'guardian' })).toBe(true);
    expect(game.pickReward(game.offer?.cards[0] ?? '')).toBe(true);
    expect(game.exploreAfterGuardian()).toBe(true);
    expect(game.travelToFloor(3, 0)).toBe(true);
    expect(game.guardianDefeated).toBe(true);
    const resumed = flow();
    resumed.continueRun(validateSnapshot(JSON.parse(JSON.stringify(game.snapshot()))));
    expect(resumed.finishVictory()).toBe(true);
  });

  it('requires both dispatch and speaking pipes to claim a cistern key', () => {
    const seed = 'PAT00007';
    const game = flow();
    game.newRun(seed);
    game.travelToFloor(2, 0);
    game.primeSpeakingPipes();
    expect(game.selectSpeakingPipe(pipeTarget(seed))).toBe('opened');
    expect(game.collectCrownKey()).toBe(false);
    for (let i = 0; i < dispatchDestination(seed); i++) game.turnDispatch();
    expect(game.sendDispatch()).toBe('sent');
    expect(game.openDispatch()).toBe(true);
    expect(game.collectCrownKey()).toBe(true);
    game.travelToFloor(3, 0);
    expect(game.unlockGuardianVault()).toBe(true);
  });

  it('does not add Crown Key to legacy saves', () => {
    const run = createRun('LEGACY01', STARTER_DECK);
    const save = snapshotRun(
      run,
      {
        phase: 'explore',
        floorSeed: run.seed,
        roomIndex: 0,
        clearedEncounters: [],
        guardianDefeated: false,
        contentVersion: ENCOUNTER_CONTENT_VERSION - 1,
      },
      1,
    );
    const restored = validateSnapshot(JSON.parse(JSON.stringify(save)));
    expect(restored.run.crownKey).toBeUndefined();
    expect(restored.contentVersion).toBe(ENCOUNTER_CONTENT_VERSION - 1);
  });
});
