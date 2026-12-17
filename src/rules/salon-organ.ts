import { normalizeSeed, Stream } from '../core/rng.ts';

export type OrganNote = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const ORGAN_KEYS: readonly OrganNote[] = [0, 1, 2, 3, 4, 5, 6];
export const ORGAN_PHRASE_LENGTH = 4;
export const ORGAN_REWARD = 12;
export const SALON_MUSIC_BOOK_LOGBOOK_CLUE = 'salon-music-book' as const;

export function organSequence(seed: string): readonly OrganNote[] {
  return Stream.fromKey(`salon-organ:${normalizeSeed(seed)}`)
    .shuffle(ORGAN_KEYS)
    .slice(0, ORGAN_PHRASE_LENGTH);
}

export function pressOrganKey(seed: string, progress: number, note: OrganNote): number {
  if (progress === ORGAN_PHRASE_LENGTH) return progress;
  return organSequence(seed)[progress] === note ? progress + 1 : 0;
}
