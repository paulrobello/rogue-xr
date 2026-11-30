import { RETURN_PASSAGES_VERSION } from '../combat/encounter-choice.ts';
import type { FloorPlan } from '../floor/generate.ts';
import type { FloorSnapshot, MapFixtureSites } from '../persist/saves.ts';
import type { RunState } from '../rules/run.ts';

export interface MapPuzzleProgress {
  readonly completed: number;
  readonly total: number;
  readonly surveyed: boolean;
}

export function mapPuzzleProgress(
  plan: FloorPlan,
  explored: FloorSnapshot,
  run: RunState,
  contentVersion: number,
  fixtures?: MapFixtureSites,
): MapPuzzleProgress {
  let total = 0;
  let completed = 0;
  const count = (present: unknown, done: boolean | undefined) => {
    if (!present) return;
    total++;
    if (done) completed++;
  };

  const bookOpened = explored.bookSecretOpenedRooms ?? [];
  const books =
    fixtures?.bookRooms ??
    new Set([
      ...bookOpened,
      ...(explored.bookSecretKeyRooms ?? []),
      ...(explored.bookSecretCabinetRooms ?? []),
    ]);
  for (const room of books) count(true, bookOpened.includes(room));
  if (explored.floorNumber === 1) {
    count(
      fixtures?.windowCache ?? (run.windowCacheRevealed || run.windowCacheOpened),
      run.windowCacheOpened,
    );
    count(plan.pressureWing, explored.pressure?.solved);
    if (plan.brassCache) {
      const { room, socketId } = plan.brassCache;
      const key = `${room}/${socketId}`;
      count(
        true,
        explored.openedLoot?.includes(key) &&
          !explored.pendingLoot?.some((item) => item.key === key),
      );
    }
    count(plan.valvehouse, run.valvehouse === 'open');
    count(plan.floatElevator, explored.floatElevator?.collected);
    count(plan.shadowStencil, explored.shadowStencil?.opened);
  } else if (explored.floorNumber === 2) {
    count(fixtures?.bells ?? run.bellChimes?.clueHeard, run.bellChimes?.solved);
    count(fixtures?.counterweight ?? run.counterweight !== undefined, run.counterweight?.solved);
    count(fixtures?.calibration ?? run.calibration !== undefined, run.calibration?.solved);
    count(plan.hiddenPassage, run.hiddenPanel?.opened);
    count(plan.dispatchRoom, explored.dispatch?.opened);
    count(plan.speakingPipes, explored.speakingPipes === 'open');
    count(plan.reliquary, run.reliquarySeal === 'open');
    count(plan.armoryAlcove, explored.clearedEncounters.includes(String(plan.armoryAlcove?.room)));
    count(plan.springTension, explored.springTension?.open);
    count(plan.darkCircuit, explored.darkCircuit?.open);
  } else if (explored.floorNumber === 3) {
    count(contentVersion >= RETURN_PASSAGES_VERSION, run.alchemy?.opened);
    count(
      plan.connections.some((edge) => edge.puzzleGate === 'archive'),
      run.conservatoryFormula?.opened,
    );
    count(plan.prismAnnex, explored.prismSignal?.progress === 3);
    count(plan.pendulumGallery, explored.pendulumGallery?.open);
    count(plan.borrowedLight, run.borrowedLight?.open);
    count(plan.drumGallery, explored.drumGallery?.open);
  }
  return { completed, total, surveyed: fixtures !== undefined };
}
