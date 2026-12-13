// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { canFlee, fleeCost } from '../src/rules/index.ts';

describe('canFlee', () => {
  it('lets the player flee a regular fight only', () => {
    expect(canFlee('regular')).toBe(true);
    expect(canFlee('elite')).toBe(false);
    expect(canFlee('guardian')).toBe(false);
  });
});

describe('fleeCost', () => {
  it('charges up to five carried cogs and never a negative cost', () => {
    expect(fleeCost(10)).toBe(5);
    expect(fleeCost(3)).toBe(3);
    expect(fleeCost(0)).toBe(0);
    expect(fleeCost(-4)).toBe(0);
  });
});
