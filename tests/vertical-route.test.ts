import { describe, expect, it } from 'vitest';
import { generateFloor } from '../src/floor/generate.ts';
import { placeStairEntry } from '../src/floor/stairs.ts';
import { withVerticalRoute } from '../src/floor/vertical-route.ts';

describe('vertical route placement', () => {
  it('is deterministic and leaves showcase plans unchanged', () => {
    const first = withVerticalRoute(generateFloor('ABCDEFGH'), 1);
    const second = withVerticalRoute(generateFloor('ABCDEFGH'), 1);
    expect(second).toEqual(first);
    expect(withVerticalRoute(generateFloor('MAPTEST2'), 1)).toEqual(generateFloor('MAPTEST2'));
  });

  it('mounts stairs on a real sealed doorway without consuming a fixture door', () => {
    const plan = withVerticalRoute(generateFloor('ABCDEFGH'), 1);
    expect(plan.routeStair).toBeDefined();
    expect(plan.routeStair && placeStairEntry(plan)).toMatchObject({ room: plan.routeStair?.room });
    expect(
      plan.sealed.some(
        (door) => door.room === plan.routeStair?.room && door.door === plan.routeStair?.door,
      ),
    ).toBe(true);
  });

  it('always places the third-floor lift at the entry', () => {
    const plan = withVerticalRoute(generateFloor('ABCDEFGH'), 3);
    expect(plan.liftRoom).toBe(0);
    expect(plan.routeStair).toBeUndefined();
  });

  it('does not place an upper lift in the crown-key room', () => {
    const plan = withVerticalRoute(generateFloor('ABCDEFGH'), 2);
    expect(plan.liftRoom).not.toBe(plan.crownKeyRoom);
  });
});
