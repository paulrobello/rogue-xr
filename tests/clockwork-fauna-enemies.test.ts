import { describe, expect, it } from 'vitest';
import {
  CLOCKWORK_FAUNA_VERSION,
  chooseEncounter,
  ENCOUNTER_CONTENT_VERSION,
} from '../src/combat/encounter-choice.ts';
import {
  CHIME_HERON,
  COIL_SNAIL,
  COPPER_SCORPION,
  DUNGEON_ENCOUNTERS,
  encounterSetups,
  VESPER_OWL,
} from '../src/content/enemies.ts';
import { RunRng } from '../src/core/rng.ts';
import { apply, startCombat } from '../src/rules/index.ts';
import { floorSeedFor } from '../src/rules/run.ts';

function enemyTurn(state: ReturnType<typeof startCombat>['state']) {
  return apply(apply(state, { type: 'start-turn' }).state, { type: 'end-turn' }).state;
}

function begin(encounter: Parameters<typeof encounterSetups>[0], alternate = false) {
  const setup = encounterSetups(encounter)[0];
  if (!setup) throw new Error(`Missing setup for ${encounter.id}`);
  return startCombat({
    player: { hp: 70, maxHp: 70 },
    deck: [],
    enemies: [{ ...setup, moves: alternate ? setup.moves.slice(2) : setup.moves.slice(0, 2) }],
    rng: new RunRng('GEAR0035').snapshot(),
  }).state;
}

describe('clockwork fauna encounters', () => {
  it('gates new solo encounters to v42 while preserving earlier pools and MAPTEST2', () => {
    const upper = floorSeedFor('GEAR0001', 2);
    const conservatory = floorSeedFor('GEAR0001', 3);
    expect(chooseEncounter(upper, 1, 'regular', 1, CLOCKWORK_FAUNA_VERSION, 2, true)).toBe(
      COPPER_SCORPION,
    );
    expect(chooseEncounter(conservatory, 4, 'regular', 1, CLOCKWORK_FAUNA_VERSION, 3)).toBe(
      CHIME_HERON,
    );
    expect(DUNGEON_ENCOUNTERS.map(({ id }) => id)).toContain(
      chooseEncounter(upper, 1, 'regular', 1, CLOCKWORK_FAUNA_VERSION - 1, 2, true).id,
    );
    expect(
      chooseEncounter(conservatory, 4, 'regular', 1, CLOCKWORK_FAUNA_VERSION - 1, 3).id,
    ).toMatch(/^(conservatory-owl|trellis-keeper)$/);
    expect(chooseEncounter('MAPTEST2', 0, 'regular', 1, ENCOUNTER_CONTENT_VERSION, 3).id).toBe(
      'conservatory-owl',
    );
    expect(
      chooseEncounter(floorSeedFor('MAPTEST2', 3), 0, 'regular', 1, ENCOUNTER_CONTENT_VERSION, 3)
        .id,
    ).toBe('conservatory-owl');
  });

  it.each([
    ['R0ST0023', 2, 5, COIL_SNAIL, COPPER_SCORPION],
    ['R0ST0001', 3, 4, VESPER_OWL, CHIME_HERON],
  ] as const)(
    'adds a new solo opponent to %s without changing a resumed v42 encounter',
    (seed, floor, room, opponent, previous) => {
      const key = floorSeedFor(seed, floor);
      expect(
        chooseEncounter(key, room, 'regular', 1, CLOCKWORK_FAUNA_VERSION, floor, floor === 2),
      ).toBe(previous);
      expect(
        chooseEncounter(key, room, 'regular', 1, ENCOUNTER_CONTENT_VERSION, floor, floor === 2),
      ).toBe(opponent);
      const guard = apply(enemyTurn(begin(opponent, true)), { type: 'enemy-act' }).state;
      expect(guard.enemies[0]?.block).toBeGreaterThan(0);
      const setup = encounterSetups(opponent)[0];
      expect(setup.moves[0].followUp).toBe(setup.moves[1].id);
    },
  );

  it('winds the scorpion before an exposed tail strike and resolves the double pincer snap', () => {
    const state = begin(COPPER_SCORPION);
    expect(state.enemies[0]?.intent).toMatchObject({ id: 'spring-coil', stance: 'guarded' });
    const afterCoil = apply(enemyTurn(state), { type: 'enemy-act' }).state;
    expect(afterCoil.enemies[0]?.statuses).toEqual({ 'wound-up': 1 });
    expect(afterCoil.enemies[0]?.intent).toMatchObject({ id: 'tail-strike', stance: 'exposed' });
    expect(apply(enemyTurn(afterCoil), { type: 'enemy-act' }).state.player.hp).toBe(55);
    const snap = apply(enemyTurn(begin(COPPER_SCORPION, true)), { type: 'enemy-act' });
    expect(snap.state.player.hp).toBe(62);
    expect(snap.events.filter((e) => e.type === 'damage-dealt')).toHaveLength(2);
  });

  it('guards with bell-guard before the exposed beak lunge and debuffs with chime-peal', () => {
    const state = begin(CHIME_HERON);
    expect(state.enemies[0]?.intent).toMatchObject({ id: 'bell-guard', stance: 'guarded' });
    const afterGuard = apply(enemyTurn(state), { type: 'enemy-act' }).state;
    expect(afterGuard.enemies[0]?.block).toBe(12);
    expect(afterGuard.enemies[0]?.intent).toMatchObject({ id: 'beak-lunge', stance: 'exposed' });
    expect(apply(enemyTurn(afterGuard), { type: 'enemy-act' }).state.player.hp).toBe(59);
    const peal = apply(enemyTurn(begin(CHIME_HERON, true)), { type: 'enemy-act' });
    expect(peal.state.player.hp).toBe(65);
    expect(peal.state.player.statuses.vulnerable).toBe(2);
  });
});
