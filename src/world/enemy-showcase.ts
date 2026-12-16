import type { EnemyKind } from '../content/enemies.ts';
import { templateById } from '../content/rooms.ts';
import { type FloorPlan, generateFloor } from '../floor/generate.ts';

export const ENEMY_SHOWCASE_SEED = 'ENEMY186';

export const ENEMY_DISPLAYS = [
  ['chime-heron', 'copper-scorpion'],
  ['coil-snail', 'vesper-owl'],
  ['clockwork-owl', 'trellis-keeper'],
  ['mortar-scarab', 'lantern-bailiff'],
  ['waking-armor', 'bellows-golem'],
  ['glasswing-scrivener', 'furnace-mite'],
  ['cog-sentry', 'spring-hound'],
  ['orrery-warden', 'null-crown-auditor'],
  ['grand-escapement'],
] as const satisfies readonly (readonly EnemyKind[])[];

export function enemyShowcasePlan(): FloorPlan {
  const plan = generateFloor(ENEMY_SHOWCASE_SEED, {
    minRooms: ENEMY_DISPLAYS.length,
    maxRooms: ENEMY_DISPLAYS.length,
    minWings: 1,
    maxWings: 1,
    templates: [templateById('hall'), templateById('guardian-vault')],
  });
  return {
    ...plan,
    rooms: plan.rooms.map((room) => ({ ...room, encounter: null, loot: [] })),
  };
}
