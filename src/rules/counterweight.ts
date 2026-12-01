import { normalizeSeed, Stream } from '../core/rng.ts';
import type { RunState } from './run.ts';
import type { CounterweightId, StoredCounterweightState } from './types.ts';

export type { CounterweightId, StoredCounterweightState } from './types.ts';

export interface CounterweightPuzzle {
  readonly weights: readonly [number, number, number];
  readonly target: number;
  readonly missing: CounterweightId;
  readonly solution: readonly [CounterweightId, CounterweightId];
}

export interface CounterweightResult {
  readonly run: RunState;
  readonly state: StoredCounterweightState;
  readonly solved: boolean;
  readonly correct: boolean;
}

/** A seeded target has exactly one solution among the three differently sized weights. */
export function counterweightPuzzle(seed: string): CounterweightPuzzle {
  const stream = Stream.fromKey(`${normalizeSeed(seed)}:counterweight-target-v2`);
  const weights = [2, 3, 4] as const;
  const solution = stream.pick([
    [0, 1],
    [0, 2],
    [1, 2],
  ] as const);
  return {
    weights,
    target: weights[solution[0]] + weights[solution[1]],
    solution,
    missing: stream.pick(solution),
  };
}

/** Original target for validating an already-open shortcut in older saves. */
export function legacyCounterweightTarget(seed: string): 0 | 1 {
  const stream = Stream.fromKey(`${normalizeSeed(seed)}:counterweight-target-v1`);
  const left = stream.int(1, 9);
  let right = stream.int(1, 9);
  if (right === left) right = right === 9 ? 1 : right + 1;
  return left > right ? 0 : 1;
}

export function readCounterweight(run: Pick<RunState, 'counterweight'>): StoredCounterweightState {
  return run.counterweight ?? { selected: [], solved: false };
}

/** Hanging anything except the exact seeded pair is recoverable and leaves the lock unsolved. */
export function hangCounterweight(
  run: RunState,
  selection: readonly CounterweightId[],
): CounterweightResult | null {
  const current = readCounterweight(run);
  if (current.solved) return null;
  const selected = [...selection];
  const solution = counterweightPuzzle(run.seed).solution;
  const solved =
    current.found === true &&
    selected.length === 2 &&
    solution.every((id) => selected.includes(id));
  const state: StoredCounterweightState = {
    ...current,
    selected,
    solved,
  };
  return { run: { ...run, counterweight: state }, state, solved, correct: solved };
}
