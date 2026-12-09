/**
 * Base TFP step rates, §21.A.1 of the 2025–2028 CBA (TA2, ratified 2025-02-28,
 * effective 2025-03-02, amendable 2028-02-28).
 *
 * Rates are per TFP, NOT hourly. Block-hour equivalents (rate × 1.11, §21.A.3)
 * are for industry comparison only — Alaska FAs are not paid in block hours.
 * Sit and boarding pay match the spreadsheet only on the per-TFP reading.
 *
 * The scale has 14 steps. Step advances on the Occupational Seniority
 * anniversary (§21.B). Raises: +3% on 2026-03-02, +3% on 2027-03-02.
 *
 * Verified against the spreadsheet's four rates: Yr 3 $36.25 (2025-03-02),
 * Yr 4 $38.50 (2025-03-02), Yr 4 $39.66 (2026-03-02), Yr 5 $43.78 (2026-03-02).
 */

export type PayScaleDate = '2025-03-02' | '2026-03-02' | '2027-03-02';

/** Step rates indexed by seniority year (1–14) for each effective date. */
export const PAY_SCALE: Record<PayScaleDate, Record<number, number>> = {
  '2025-03-02': {
    1: 32.0, 2: 34.0, 3: 36.25, 4: 38.5, 5: 42.5, 6: 48.0, 7: 52.5,
    8: 54.25, 9: 56.0, 10: 58.0, 11: 59.65, 12: 62.25, 13: 72.0, 14: 74.25,
  },
  '2026-03-02': {
    1: 32.96, 2: 35.02, 3: 37.34, 4: 39.66, 5: 43.78, 6: 49.44, 7: 54.08,
    8: 55.88, 9: 57.68, 10: 59.74, 11: 61.44, 12: 64.12, 13: 74.16, 14: 76.48,
  },
  '2027-03-02': {
    1: 33.95, 2: 36.07, 3: 38.46, 4: 40.85, 5: 45.09, 6: 50.92, 7: 55.7,
    8: 57.56, 9: 59.41, 10: 61.53, 11: 63.28, 12: 66.04, 13: 76.38, 14: 78.77,
  },
};

export const PAY_SCALE_DATES: PayScaleDate[] = ['2025-03-02', '2026-03-02', '2027-03-02'];

/**
 * Step rate for a seniority year on a given date (ISO YYYY-MM-DD).
 * Uses the latest effective date on or before the date.
 * Throws on an invalid year (outside 1–14) or a date before 2025-03-02,
 * for which the 2025–2028 CBA has no rates.
 */
export function getStepRate(seniorityYear: number, date: string): number {
  if (!Number.isInteger(seniorityYear) || seniorityYear < 1 || seniorityYear > 14) {
    throw new Error(`Invalid step ${seniorityYear}: the §21.A.1 scale has 14 steps (1–14).`);
  }
  let effective: PayScaleDate | undefined;
  for (const d of PAY_SCALE_DATES) {
    if (date >= d) effective = d;
  }
  if (!effective) {
    throw new Error(`No §21.A.1 rate for ${date}: the 2025–2028 CBA scale starts 2025-03-02.`);
  }
  return PAY_SCALE[effective][seniorityYear];
}

/**
 * Step in effect for a date, given the current step and the month of
 * the occupational-seniority (DOR) anniversary (§21.B: advance on the
 * anniversary). The selected step is anchored at the most recent
 * anniversary on or before today; each anniversary after that adds a
 * step, each one before subtracts. Capped at 1–14.
 */
export function stepForDate(
  currentStep: number,
  anniversaryDate: string | null,
  today: string,
  date: string,
): number {
  if (anniversaryDate && /^\d{4}-\d{2}-\d{2}$/.test(anniversaryDate)) {
    // Full DOR: step 1 from hire, +1 each anniversary (§21.B).
    const years =
      Number(date.slice(0, 4)) -
      Number(anniversaryDate.slice(0, 4)) -
      (date.slice(5) < anniversaryDate.slice(5) ? 1 : 0);
    return Math.min(14, Math.max(1, years + 1));
  }
  if (!anniversaryDate || !/^\d{2}-\d{2}$/.test(anniversaryDate)) return currentStep;
  const ty = Number(today.slice(0, 4));
  const dy = Number(date.slice(0, 4));
  // Anchor year: most recent anniversary on or before today.
  const anchorYear = today.slice(5) >= anniversaryDate ? ty : ty - 1;
  const years = dy - anchorYear - (date.slice(5) < anniversaryDate ? 1 : 0);
  return Math.min(14, Math.max(1, currentStep + years));
}
