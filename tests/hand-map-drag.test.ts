import { expect, it } from 'vitest';
import { createHandMapDrag } from '../src/xr/hand-map-drag.ts';

it('keeps a fingertip tap unmoved until hand motion crosses the drag threshold', () => {
  const source = 'right';
  const drag = createHandMapDrag();

  drag.start(source, [100, 50]);
  expect(drag.source).toBe(source);
  expect(drag.moved).toBe(false);
  expect(drag.move([105, 52])).toBeNull();
  expect(drag.moved).toBe(false);
  expect(drag.move([106, 53])).toEqual([6, 3]);
  expect(drag.moved).toBe(true);
});

it('returns incremental movement and resets the active hand', () => {
  const source = 'right';
  const drag = createHandMapDrag();

  drag.start(source, [0, 0]);
  expect(drag.move([0, 6])).toEqual([0, 6]);
  expect(drag.move([2, 9])).toEqual([2, 3]);
  drag.reset();
  expect(drag.source).toBeNull();
  expect(drag.moved).toBe(false);
  expect(drag.move([20, 20])).toBeNull();
});

it('tracks a hand side as the drag source without requiring a controller ray', () => {
  const drag = createHandMapDrag();

  drag.start('left', [10, 20]);
  expect(drag.source).toBe('left');
  expect(drag.move([20, 20])).toEqual([10, 0]);
  drag.reset();
  expect(drag.source).toBeNull();
});
