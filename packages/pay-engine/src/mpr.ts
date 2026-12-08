/**
 * Minimum Pay Rules, §21.D of the 2025–2028 CBA.
 *
 * - DPM (§21.D.1): minimum 4.0 TFP per duty period.
 * - EOR (§21.D.2): +4.0 TFP for each scheduled/actual period completely free
 *   from duty 1:00 AM–11:00 PM local.
 * - MSM (§21.D.3): minimum 4.0 TFP × number of calendar days in a multiday
 *   sequence with 2+ duty periods and fewer duty periods than calendar days.
 * - ADPG (§21.D.4): minimum 5.0 TFP × number of duty periods in a sequence.
 *
 * MPRs count toward the 240/480 TFP thresholds, reserve guarantee, sick
 * accrual/pay (§21.D.6). Premium pay is NOT paid on MPRs (§21.D.10 / §21.U) —
 * that exclusion is applied in the premium module, not here.
 *
 * There is NO duty rig or trip (TAFB) rig in the ratified CBA (proposed in
 * mediation, not adopted) — this module computes MPRs only.
 */

export interface MprInput {
  /** Flown/credited TFP per duty period, in sequence order. */
  dutyPeriodFlownTfp: number[];
  /** Calendar days in the sequence (for MSM). */
  calendarDays: number;
  /** Number of qualifying EOR overnights (free 1:00 AM–11:00 PM local). */
  eorNights?: number;
}

export interface MprResult {
  /** DPM top-up: sum over duty periods of max(0, 4.0 − duty period TFP). */
  dpm: number;
  /** ADPG top-up: max(0, 5.0 × duty periods − sequence TFP after DPM). */
  adpg: number;
  /** MSM top-up: max(0, 4.0 × calendar days − sequence TFP after DPM/ADPG). */
  msm: number;
  /** EOR: +4.0 TFP per qualifying overnight. */
  eor: number;
  /** Total MPR top-up in TFP. */
  total: number;
}

/**
 * MPR top-up for a sequence. DPM is applied per duty period first; ADPG and
 * MSM are then measured against the post-DPM sequence total (a top-up only
 * fills the gap that remains). EOR is additive.
 *
 * Verified against Trip 011397 (spec): day 1 FDHNN 1.8 → DPM +2.2; day 2
 * 7.1 → no DPM; sequence 11.1 vs ADPG floor 10.0 → no ADPG; MSM does not
 * apply (2 duty periods, 2 calendar days — not fewer duty periods than days).
 * Total MPR top-up = 2.2.
 */
export function computeMprTopUp(input: MprInput): MprResult {
  const { dutyPeriodFlownTfp, calendarDays } = input;
  const eorNights = input.eorNights ?? 0;
  if (dutyPeriodFlownTfp.length === 0) {
    throw new Error('MPR computation needs at least one duty period.');
  }
  if (calendarDays < dutyPeriodFlownTfp.length) {
    throw new Error('Calendar days cannot be fewer than duty periods.');
  }

  let dpm = 0;
  for (const tfp of dutyPeriodFlownTfp) {
    dpm += Math.max(0, 4.0 - tfp);
  }
  dpm = roundTfp1(dpm);

  const afterDpm = sum(dutyPeriodFlownTfp) + dpm;
  const adpg = roundTfp1(Math.max(0, 5.0 * dutyPeriodFlownTfp.length - afterDpm));

  // MSM applies only to a multiday sequence with 2+ duty periods and fewer
  // duty periods than calendar days (§21.D.3).
  let msm = 0;
  if (dutyPeriodFlownTfp.length >= 2 && dutyPeriodFlownTfp.length < calendarDays) {
    msm = roundTfp1(Math.max(0, 4.0 * calendarDays - (afterDpm + adpg)));
  }

  const eor = 4.0 * eorNights;
  return { dpm, adpg, msm, eor, total: roundTfp1(dpm + adpg + msm + eor) };
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function roundTfp1(value: number): number {
  return Math.round((value + 1e-9) * 10) / 10;
}
