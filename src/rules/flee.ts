import type { RewardTier } from './run.ts';

/**
 * Whether the player may flee a fight of `tier`: regular fights only. An elite or the guardian holds
 * the player until the fight is decided.
 */
export function canFlee(tier: RewardTier): boolean {
  return tier === 'regular';
}

/** The cogs paid when fleeing, capped at five cogs carried and never below zero. */
export function fleeCost(cogs: number): number {
  return Number.isFinite(cogs) ? Math.min(5, Math.max(0, cogs)) : 0;
}
