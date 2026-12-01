import { Stream } from '../core/rng.ts';
import type { RunState } from './run.ts';
import type { ShadowStencilDetent, ShadowStencilState, ShadowStencilTile } from './types.ts';

export type { ShadowStencilDetent, ShadowStencilState, ShadowStencilTile } from './types.ts';
export type ShadowStencilControl =
  | { readonly kind: 'take-plate' }
  | { readonly kind: 'insert-plate' }
  | { readonly kind: 'slide'; readonly detent: ShadowStencilDetent }
  | { readonly kind: 'pitch'; readonly pitch: 0 | 1 | 2 | 3 }
  | { readonly kind: 'tile'; readonly tile: ShadowStencilTile };

export function shadowStencilTarget(seed: string): {
  readonly detent: Exclude<ShadowStencilDetent, 0>;
  readonly tile: ShadowStencilTile;
  readonly pitch: 0 | 1 | 2 | 3;
  readonly code: readonly [ShadowStencilTile, ShadowStencilTile, ShadowStencilTile];
} {
  const stream = Stream.fromKey(`${seed}:shadow-stencil`);
  const detent = stream.int(1, 4) as Exclude<ShadowStencilDetent, 0>;
  const tile = stream.int(0, 2) as ShadowStencilTile;
  const pitch = stream.int(0, 3) as 0 | 1 | 2 | 3;
  const middle = ((tile + stream.int(1, 2)) % 3) as ShadowStencilTile;
  const last = stream.int(0, 2) as ShadowStencilTile;
  return { detent, tile, pitch, code: [tile, middle, last] };
}

export function readShadowStencil(run: Pick<RunState, 'shadowStencil'>): ShadowStencilState {
  const stored = run.shadowStencil ?? { detent: 0, opened: false };
  return {
    ...stored,
    pitch: stored.pitch ?? 0,
    plate: stored.plate ?? (stored.opened ? 'installed' : 'missing'),
    entry: stored.entry ?? [],
  };
}

export function operateShadowStencil(
  seed: string,
  state: ShadowStencilState,
  control: ShadowStencilControl,
): ShadowStencilState {
  if (state.opened) return state;
  if (control.kind === 'take-plate')
    return state.plate === undefined || state.plate === 'missing'
      ? { ...state, plate: 'held' }
      : state;
  if (control.kind === 'insert-plate')
    return state.plate === 'held' ? { ...state, plate: 'installed' } : state;
  if (state.plate !== 'installed') return state;
  if (control.kind === 'slide') {
    const detent = control.detent;
    return !Number.isInteger(detent) || detent < 0 || detent > 4 || detent === state.detent
      ? state
      : { ...state, detent, entry: [] };
  }
  if (control.kind === 'pitch')
    return control.pitch === state.pitch ? state : { ...state, pitch: control.pitch, entry: [] };
  const target = shadowStencilTarget(seed);
  if (state.detent !== target.detent || (state.pitch ?? 0) !== target.pitch) return state;
  const entry = state.entry ?? [];
  if (control.tile !== target.code[entry.length])
    return entry.length ? { ...state, entry: [] } : state;
  const next = [...entry, control.tile];
  return { ...state, entry: next, opened: next.length === target.code.length };
}
