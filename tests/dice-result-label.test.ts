import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Stream } from '../src/core/rng.ts';
import { DicePresenter } from '../src/dice/presenter.ts';

const DT = 1 / 60;
const TRAY = { halfX: 0.2, halfZ: 0.11 };

/** A do-nothing 2D context, so the result label's canvas exists in happy-dom, which has no canvas. */
function stubCanvas2d(): void {
  const handler: ProxyHandler<object> = {
    get: () => () => new Proxy({}, handler),
    set: () => true,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => new Proxy({}, handler) as unknown as CanvasRenderingContext2D,
  );
}

describe('dice result label', () => {
  afterEach(() => vi.restoreAllMocks());

  it('depth-tests, so a held card or the tray rim in front of it hides the number', async () => {
    stubCanvas2d();
    const presenter = await DicePresenter.create(Stream.fromKey('TEST0001:dice-label'), TRAY);
    const id = presenter.throw('d6', 3, 4);
    const labels = () =>
      presenter.root.children.filter((c): c is THREE.Sprite => c.type === 'Sprite');
    for (let i = 0; i < 900 && labels().length === 0; i++) presenter.update(DT);
    const [label] = labels();
    expect(presenter.mesh(id)).toBeDefined();
    expect(label).toBeDefined();
    expect(label.material.depthTest).toBe(true);
    presenter.dispose();
  });
});
