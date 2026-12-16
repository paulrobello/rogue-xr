import { Stream } from '../core/rng.ts';
import type { RunState } from './run.ts';
import type { CircuitTile, DarkCircuitState } from './types.ts';

export type { CircuitTile, DarkCircuitState } from './types.ts';
export type DarkCircuitOutcome = 'turned' | 'opened' | 'ignored';

export const CIRCUIT_COLUMNS = 4;
export const CIRCUIT_RECEIVERS = [3, 7, 11] as const;
export const CIRCUIT_SOURCE = 4;
export const CIRCUIT_SIZE = CIRCUIT_COLUMNS * CIRCUIT_RECEIVERS.length;

// Clockwise from north. Each solved board is a tree with one inlet and three outlets.
const N = 1,
  E = 2,
  S = 4,
  W = 8;
const ports: Record<string, number> = {
  '┌': S | E,
  '┐': S | W,
  '└': N | E,
  '┘': N | W,
  '─': E | W,
  '┤': N | W | S,
  '┬': W | E | S,
  '┴': W | E | N,
};
const networks = [
  ['┌───', '┤┌┬─', '└┘└─'],
  ['┌┬──', '┤└──', '└───'],
  ['┌┐┌─', '┤└┴─', '└───'],
  ['┌───', '┤┌──', '└┴──'],
];

export function circuitLayout(seed: string): number[] {
  const rows = Stream.fromKey(`${seed}:dark-circuit:network`).pick(networks);
  return Array.from(rows.join(''), (tile) => ports[tile]);
}

export function readDarkCircuit(run: Pick<RunState, 'seed' | 'darkCircuit'>): DarkCircuitState {
  if (run.darkCircuit) return run.darkCircuit;
  const random = Stream.fromKey(`${run.seed}:dark-circuit:turns`);
  const turns = circuitLayout(run.seed).map((ports, i) =>
    i === CIRCUIT_SOURCE ? 0 : random.int(0, ports === (E | W) ? 1 : 3),
  );
  // Leave a live fork to follow. At least two receiver contacts start broken.
  const aligned = random.pick(CIRCUIT_RECEIVERS);
  for (const i of CIRCUIT_RECEIVERS) turns[i] = i === aligned ? 0 : 1;
  return { turns, open: false };
}

export function circuitPower(layout: readonly number[], turns: readonly number[]) {
  const masks = layout.map((mask, i) => ((mask << turns[i]) | (mask >> (4 - turns[i]))) & 15);
  const live = new Set<number>();
  if (masks[CIRCUIT_SOURCE] & W) live.add(CIRCUIT_SOURCE);
  for (const i of live) {
    const connect = (j: number, from: number, to: number): void => {
      if (masks[i] & from && masks[j] & to) live.add(j);
    };
    if (i >= CIRCUIT_COLUMNS) connect(i - CIRCUIT_COLUMNS, N, S);
    if (i % CIRCUIT_COLUMNS !== CIRCUIT_COLUMNS - 1) connect(i + 1, E, W);
    if (i + CIRCUIT_COLUMNS < CIRCUIT_SIZE) connect(i + CIRCUIT_COLUMNS, S, N);
    if (i % CIRCUIT_COLUMNS !== 0) connect(i - 1, W, E);
  }
  const receivers = CIRCUIT_RECEIVERS.map((i) => live.has(i) && !!(masks[i] & E));
  return { live, receivers, open: receivers.every(Boolean) };
}

export function turnCircuitTile(
  seed: string,
  state: DarkCircuitState,
  tile: CircuitTile,
): { state: DarkCircuitState; outcome: DarkCircuitOutcome } {
  if (state.open) return { state, outcome: 'ignored' };
  const turns = [...state.turns];
  turns[tile] = (turns[tile] + 1) % 4;
  const { open } = circuitPower(circuitLayout(seed), turns);
  return { state: { turns, open }, outcome: open ? 'opened' : 'turned' };
}
