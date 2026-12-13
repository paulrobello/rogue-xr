import { describe, expect, it } from 'vitest';
import {
  KnockSequence,
  SERVICE_KNOCK_GAP_MS,
  SERVICE_KNOCK_QUIET_MS,
} from '../src/world/service-panels.ts';

describe('service-panel knock timing', () => {
  it('rejects an overlong burst even if its suffix would be correct', () => {
    const sequence = new KnockSequence(3);
    for (let i = 0; i < 6; i++) expect(sequence.knock(i * 200)).toBe(i + 1);
    expect(sequence.check(4000)).toBe(false);
    expect(sequence.knock(4100)).toBe(1);
    sequence.knock(4400);
    sequence.knock(4700);
    expect(sequence.check(7700)).toBe(true);
  });
  it('accepts a seeded count only after the quiet period', () => {
    const sequence = new KnockSequence(4);
    expect(sequence.knock(0)).toBe(1);
    expect(sequence.knock(999)).toBe(2);
    expect(sequence.knock(1999)).toBe(3);
    expect(sequence.knock(2999)).toBe(4);
    expect(sequence.check(2999 + SERVICE_KNOCK_QUIET_MS - 1)).toBe(false);
    expect(sequence.check(2999 + SERVICE_KNOCK_QUIET_MS)).toBe(true);
  });

  it('restarts an incomplete series after a gap longer than one second', () => {
    const sequence = new KnockSequence(3);
    expect(sequence.knock(100)).toBe(1);
    expect(sequence.knock(100 + SERVICE_KNOCK_GAP_MS + 1)).toBe(1);
  });

  it('cancels a completed series when an extra knock arrives too soon', () => {
    const sequence = new KnockSequence(2);
    expect(sequence.knock(0)).toBe(1);
    expect(sequence.knock(500)).toBe(2);
    expect(sequence.knock(500 + SERVICE_KNOCK_QUIET_MS - 1)).toBe(3);
    expect(sequence.check(500 + SERVICE_KNOCK_QUIET_MS)).toBe(false);
    expect(sequence.knock(500 + SERVICE_KNOCK_QUIET_MS + SERVICE_KNOCK_GAP_MS + 1)).toBe(1);
  });
});
