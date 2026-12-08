/**
 * Premium pay, §21.U and §5 of the 2025–2028 CBA.
 *
 * Arithmetic: Trip Rate = TFP × Step Rate × pay type (§5). A 1.5x trip rate
 * is base + 0.5 × TFP × rate; 2.0x is base + 1.0 × TFP × rate; and so on.
 * This module prices only the EXTRA above straight time — the base pay line
 * is computed separately in trip.ts.
 *
 * Scope (§21.U): "Premium pay ... applies only to flights flown including
 * surface deadhead, training pay and other pay as specifically provided for
 * elsewhere in the Agreement. Premium pay is not paid on MPRs (21.D) or Sit
 * Pay (21.T)." Boarding Pay is likewise not included in premium pay
 * (§21.A.2.e). So the premium base is base TFP MINUS the MPR top-up — never
 * the headline TFP, never sit/boarding TFP.
 *
 * Deadheads are "paid as flown" (Sera, Dec 7): declined-deadhead credits
 * (FDHNN) DO earn premium — Trip 011397's 2x applies to the DH credits
 * (1.8 + 4.0), so its premium base is 8.9, not 11.1 and not 3.1.
 *
 * Triggers (selected, §4 of the CBA report): 1.5x — Premium Open Time,
 * reassignment (entire sequence, §10.R.4.g.1), Reserve 4k, APSB rules;
 * 2.0x — holiday flying/APSB (§21.H.1), over-duty >12:30 (§8.F.1);
 * 2.5x — Junior Assignment (§9.D.1.a), flying into a day off (§10.E.1);
 * 3.0x — duty ≥16:00, flying into/above 12:30 (§8.F.2).
 * Stacking is trigger-dependent: some combos are expressly additive
 * (§9.D.1.e), others expressly do not pyramid (§10.R.4.g.7–8). This engine
 * prices ONE multiplier per trip (the trip's premium flag); multi-trigger
 * stacking is a caller-level decision, not silently assumed.
 *
 * Reserves below guarantee split premiums (1.0x toward guarantee + remainder
 * above, §11.G.8) — a month-level concern, handled by the caller, not here.
 */

import { roundCents, roundTfp } from './money.js';
import type { PremiumMultiplier } from './types.js';

/** Premium base: base TFP minus the MPR top-up (§21.U). Never below 0. */
export function premiumBase(baseTfp: number, mprTopUpTfp: number): number {
  // TFP is credited in tenths — round so 11.1 − 2.2 is 8.9, not 8.8999…9.
  return Math.max(0, roundTfp(baseTfp - mprTopUpTfp));
}

/** Extra dollars above straight time for a premium multiplier on a base. */
export function premiumExtra(
  premiumBaseTfp: number,
  rate: number,
  multiplier: PremiumMultiplier,
): number {
  if (multiplier <= 1) return 0;
  return roundCents(premiumBaseTfp * rate * (multiplier - 1));
}

/**
 * Reassignment (§10.R.4.g.1): 1.5x for the entire sequence on the GREATER of
 * actual or scheduled flying, including surface deadhead, day-for-day.
 * Returns the premium base to use (the greater value).
 */
export function reassignmentPremiumBase(
  actualFlyingTfp: number,
  scheduledFlyingTfp: number,
): number {
  return Math.max(actualFlyingTfp, scheduledFlyingTfp);
}
