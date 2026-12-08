/**
 * Delay, stranded, and surface-deadhead pay — §§21.J, 21.L, 21.N of the
 * 2025–2028 CBA.
 *
 * - §21.J Block and Ground Delays: block delay 1.11 TFP per block hour,
 *   ground delay 0.5 TFP per hour, prorated, rounded UP to the nearest 0.1
 *   TFP. Calculated separately. NOT paid unless the delay is ≥ :11; if ≥ :11,
 *   the first :11 also counts.
 * - §21.N Stranded Pay: 1.0 TFP per 4:00 stranded (over 2:00 counts as full
 *   4:00; ≤2:00 does not count), from block-in/scheduled departure at the
 *   stranded station until block-out.
 * - §21.L Surface deadhead: 0.75 TFP per hour, prorated, minimum 1.0 TFP per
 *   surface-DH segment. The credit belongs in Base TFP (printed roster value
 *   preferred); this helper estimates it only when the printed credit is
 *   unavailable. It is NOT a separate pay line.
 *
 * No worked example covers delay/stranded/surface-DH pay yet (no verified
 * surface-DH example exists in any trip seen). The stranded interpretation
 * below is the engine's reading of §21.N as summarized in the CBA report:
 * stranded time counts in 4-hour blocks, and a partial block counts when it
 * exceeds 2:00. Flag it if a real stranded-pay case contradicts it.
 */

import { roundTfp } from './money.js';

/**
 * Delay TFP for one delay type. Returns 0 when the delay is under 11 minutes.
 * `tfpPerHour` is 1.11 (block) or 0.5 (ground). Rounds UP to the nearest 0.1.
 */
export function delayTfp(delayMinutes: number, tfpPerHour: number): number {
  if (delayMinutes < 11) return 0;
  const raw = (delayMinutes / 60) * tfpPerHour;
  // Round UP to the nearest 0.1 TFP (guard against float dust).
  return Math.ceil((raw - 1e-9) * 10) / 10;
}

/** Block-delay TFP (§21.J): 1.11 TFP per block hour. */
export function blockDelayTfp(blockDelayMinutes: number): number {
  return delayTfp(blockDelayMinutes, 1.11);
}

/** Ground-delay TFP (§21.J): 0.5 TFP per hour. */
export function groundDelayTfp(groundDelayMinutes: number): number {
  return delayTfp(groundDelayMinutes, 0.5);
}

/**
 * Stranded-pay TFP (§21.N). 1.0 TFP per 4:00 stranded; a partial 4-hour
 * block counts when it exceeds 2:00; 2:00 or less counts as nothing.
 * Examples: 120 min → 0; 121 min → 1.0; 240 min → 1.0; 360 min → 1.0;
 * 361 min → 2.0.
 */
export function strandedTfp(strandedMinutes: number): number {
  if (strandedMinutes <= 120) return 0;
  const fullBlocks = Math.floor(strandedMinutes / 240);
  const remainder = strandedMinutes % 240;
  return fullBlocks + (remainder > 120 ? 1 : 0);
}

/**
 * Surface-deadhead credit estimate (§21.L): 0.75 TFP per hour, prorated,
 * minimum 1.0 TFP per segment. Returned in TFP, rounded to the nearest 0.1.
 * Use the roster page's PRINTED credit whenever it exists — this is only the
 * fallback estimate.
 */
export function surfaceDhTfp(surfaceDhMinutes: number): number {
  if (surfaceDhMinutes <= 0) return 0;
  return Math.max(1.0, roundTfp((surfaceDhMinutes / 60) * 0.75));
}
