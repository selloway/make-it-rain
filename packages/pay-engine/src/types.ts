/**
 * Make It Rain — pay engine types.
 *
 * Sources of truth:
 * - ~/workspace/fa-pay-app/spec.md (verified spreadsheet formulas, worked examples)
 * - 2025–2028 Alaska Airlines CBA (AFA), TA2 ratified 2025-02-28, effective
 *   2025-03-02. Section numbers cited below are from that agreement.
 *
 * Money is always rounded to the cent, per pay line, half-up.
 */

/** Premium multiplier on a trip. 1 = straight time (no premium). */
export type PremiumMultiplier = 1 | 1.5 | 2 | 2.5 | 3;

/**
 * Everything the pay engine needs to price one trip.
 *
 * The parser (Phase 2+) fills these in from a trip screenshot; the worked
 * examples in the test suite fill them in from the spec's verified derivations.
 *
 * Field rules (all from the spec / CBA):
 * - baseTfp: credited TFP for the trip, INCLUDING any MPR top-up, EXCLUDING
 *   sit TFP and boarding TFP. (Headline CR/TFP − sit TFP − boarding TFP.)
 * - mprTopUpTfp: the portion of baseTfp that is an MPR top-up (§21.D).
 *   Premium never prices an MPR top-up (§21.U), so it is excluded from the
 *   premium base. It IS paid at straight rate (it sits inside baseTfp).
 * - premiumBaseTfp: explicit override for the premium base. Defaults to
 *   baseTfp − mprTopUpTfp. Needed when the premium base cannot be derived
 *   from the headline (e.g. Trip 011397: premium base 8.9, not 11.1).
 * - aPayTfp: TFP flown/credited in the A position (Pos == "FA"). Base INCLUDES
 *   MPR top-ups and EXCLUDES Sit Pay and boarding TFP (§21.G).
 * - reserveFlownTfp: TFP actually flown and/or on APSB on a reserve day
 *   (§11.G.2). NOT the guarantee top-up, MPRs, or sick TFP.
 * - intlTfp: TFP of flights flown into and out of the US (§21.I).
 * - Surface-deadhead credit belongs in baseTfp (printed roster value; the
 *   surfaceDhTfp() helper estimates it only when the printed credit is
 *   unavailable). It is NOT a separate pay line.
 * - Delay (§21.J) and stranded (§21.N) pay are separate lines on top of base.
 */
export interface TripInput {
  /** Trip number, e.g. "30030". */
  tripNumber: string;
  /** Trip start date, ISO YYYY-MM-DD. Drives per-diem rate and pay-scale lookup. */
  tripDate: string;
  /** Per-TFP step rate in dollars (from the pay scale, or a custom rate). */
  rate: number;
  /** Credited TFP incl. MPR top-ups, excl. sit/boarding TFP. */
  baseTfp: number;
  /** Portion of baseTfp that is an MPR top-up (§21.D). Default 0. */
  mprTopUpTfp?: number;
  /** Number of sits (ground time > 2:00 between flights in a duty period, §21.T). */
  sits: number;
  /** Number of boardings as working crew (deadheads excluded, §21.A.2). */
  boardings: number;
  /** TAFB in minutes (header start to header end on the trip page). */
  tafbMinutes: number;
  /** Premium multiplier for the trip. Default 1 (straight time). */
  premiumMultiplier?: PremiumMultiplier;
  /** Explicit premium base in TFP. Defaults to baseTfp − mprTopUpTfp. */
  premiumBaseTfp?: number;
  /** TFP in the A position (Pos == "FA"), §21.G. Default 0. */
  aPayTfp?: number;
  /** TFP of flights into/out of the US, §21.I. Default 0. */
  intlTfp?: number;
  /** TFP actually flown and/or on APSB on a reserve day, §11.G.2. Default 0. */
  reserveFlownTfp?: number;
  /** Block-delay minutes (in-block delay, §21.J). Default 0. */
  blockDelayMinutes?: number;
  /** Ground-delay minutes (§21.J). Default 0. */
  groundDelayMinutes?: number;
  /** Total stranded minutes (§21.N). Default 0. */
  strandedMinutes?: number;
  /**
   * Reassignment (§10.R.4.g.1): 1.5x for the entire sequence on the GREATER of
   * actual or scheduled flying, including surface deadhead, day-for-day.
   * When present, it sets the premium multiplier to 1.5 and the premium base
   * to max(actualFlyingTfp, scheduledFlyingTfp).
   */
  reassignment?: { actualFlyingTfp: number; scheduledFlyingTfp: number };
}

export interface PayLine {
  /** Short label, e.g. "Base pay", "2x premium", "Per diem". */
  label: string;
  /** TFP this line prices (0 when the line is not TFP-based). */
  tfp: number;
  /** Dollars, rounded to the cent. */
  amount: number;
}

export interface TripPayResult {
  tripNumber: string;
  /** Per-TFP step rate used. */
  rate: number;
  /** Per-diem rate in $/hr used (§22.A, by trip date). */
  perDiemRate: number;
  /** Premium base in TFP actually used (after the §21.U MPR exclusion). */
  premiumBaseTfp: number;
  /** Every pay line, each rounded to the cent. */
  lines: PayLine[];
  /** Sum of the lines, in dollars. */
  total: number;
}
