/**
 * Make It Rain — paystub reconciliation (Phase 2 contract §3, from the
 * paystub brief in ~/workspace/research_notes/paystub-format-dec2026/report.md).
 *
 * Rules:
 * - Trip Pay lines on the stub are FULL rate (TFP × multiplier × step
 *   rate), not base + extra. Compare the sum of stub Trip Pay lines
 *   against the projection's (base pay + premium extras), and compare
 *   TFP by multiplier where tracked.
 * - Payroll itemizes MPR top-ups separately (Duty Period Minimum, ADPG,
 *   MSM, EOR, "N.N times Min Pay Rules"); the projection folds the
 *   top-up into base pay. The MPR row compares them directly: the
 *   projected MPR is derived per premium trip as
 *   (base TFP − premium-base TFP) × rate. MPR inside a straight-time
 *   (1.0x) trip cannot be separated from flown TFP in the projection,
 *   so it stays inside the 1.0x Trip Pay row — the MPR reason says so.
 *   Negative MPR values are adjustments, not errors.
 * - Per diem: stub RON (non-taxable) + DAY (taxable) vs projected
 *   TAFB × rate; flag rate/hour differences.
 * - A-pay ("First FA Pay", $4.00), Boarding, Sit, Block/Delay, Reserve
 *   Guarantee/Premium, Stranded, International Premium vs projected.
 * - Sick/vacation lines vs manual credited-TFP rows.
 * - Airport Parking, incentives, bonuses, cash-outs, imputed income:
 *   listed as non-trip pay, excluded from the trip-pay comparison.
 * - Taxes/deductions/employer benefits: not part of reconciliation.
 * - Reconcile on the Current period only; YTD is a cross-check at most.
 * - Residual = stub Total Gross − projected gross − explained diffs.
 *   A $0 residual with every row "match" is a clean reconciliation.
 *   Every row's diff is an explained diff (each row names its cause);
 *   the residual is therefore the money no row accounts for — usually a
 *   stub line the reader missed, or a stub total that does not match
 *   its own lines.
 */

import { fmtCents, toCents } from './numbers.js';
import type {
  PaystubLine,
  ProjectedMonth,
  Reconciliation,
  ReconciliationRow,
} from './types.js';

type Status = ReconciliationRow['status'];

function makeRow(
  label: string,
  projectedCents: number | null,
  stubCents: number | null,
  reason: string,
): ReconciliationRow | null {
  if (projectedCents === null && stubCents === null) return null;
  if (projectedCents === 0 && stubCents === 0) return null;
  const diffCents = (stubCents ?? 0) - (projectedCents ?? 0);
  let status: Status;
  if (projectedCents !== null && stubCents !== null) {
    status = diffCents === 0 ? 'match' : 'diff';
  } else if (stubCents !== null) {
    status = 'stub-only';
  } else {
    status = 'projected-only';
  }
  return { label, projectedCents, stubCents, diffCents, status, reason };
}

function fmtTfp(tfp: number): string {
  return String(Math.round(tfp * 10) / 10);
}

function fmtMult(mult: number): string {
  return mult.toFixed(1);
}

// --- stub-line classification ------------------------------------------------

const TRIP_PAY_RE = /(\d+(?:\.\d+)?)\s*(?:x|times)?\s*trip pay/i;
const MPR_RES = [
  /duty period minimum/i,
  /avg duty period guarantee/i,
  /multi-day sequence minimum/i,
  /extended overnight rule/i,
  /\d+(?:\.\d+)?\s*times min pay rules/i,
];

function isMprLine(desc: string): boolean {
  return MPR_RES.some((re) => re.test(desc));
}

function isNonTripLine(desc: string): boolean {
  return (
    /airport parking/i.test(desc) ||
    /incentive/i.test(desc) ||
    /\bbonus\b/i.test(desc) ||
    /cash-?out/i.test(desc) ||
    /imputed income/i.test(desc) ||
    /exp\s*-\s*meals/i.test(desc) ||
    /travel pass/i.test(desc)
  );
}

function nonTripReason(desc: string): string {
  if (/airport parking/i.test(desc)) {
    return 'Airport Parking is an expense reimbursement, not trip pay — listed separately and excluded from the trip-pay comparison.';
  }
  if (/incentive/i.test(desc)) {
    return 'Incentive pay is not trip pay — listed separately and excluded from the trip-pay comparison.';
  }
  if (/\bbonus\b/i.test(desc)) {
    return 'Bonus pay is not trip pay — listed separately and excluded from the trip-pay comparison.';
  }
  if (/cash-?out/i.test(desc)) {
    return 'A sick-bank cash-out is not trip pay — listed separately and excluded from the trip-pay comparison.';
  }
  if (/imputed income/i.test(desc) || /travel pass/i.test(desc)) {
    return 'Imputed income is a taxable benefit, not pay — listed separately and excluded from the trip-pay comparison.';
  }
  if (/exp\s*-\s*meals/i.test(desc)) {
    return 'A meal expense, not trip pay — listed separately and excluded from the trip-pay comparison.';
  }
  return 'Not trip pay — listed separately and excluded from the trip-pay comparison.';
}

// --- projected-line aggregation ----------------------------------------------

interface TripPayBucket {
  cents: number;
  tfp: number;
}

interface ProjectedParts {
  tripPay: Map<number, TripPayBucket>;
  mprCents: number;
  perDiemCents: number;
  aPayCents: number;
  aPayTfp: number;
  boardingCents: number;
  boardingTfp: number;
  sitCents: number;
  sitTfp: number;
  delayCents: number;
  delayTfp: number;
  reservePremiumCents: number;
  strandedCents: number;
  intlCents: number;
  otherLines: { label: string; cents: number }[];
}

function aggregateProjected(projected: ProjectedMonth): ProjectedParts {
  const parts: ProjectedParts = {
    tripPay: new Map(),
    mprCents: 0,
    perDiemCents: 0,
    aPayCents: 0,
    aPayTfp: 0,
    boardingCents: 0,
    boardingTfp: 0,
    sitCents: 0,
    sitTfp: 0,
    delayCents: 0,
    delayTfp: 0,
    reservePremiumCents: 0,
    strandedCents: 0,
    intlCents: 0,
    otherLines: [],
  };
  for (const trip of projected.trips) {
    let mult = 1;
    let baseCents = 0;
    let baseTfp = 0;
    let premCents = 0;
    let premTfp = 0;
    for (const line of trip.lines) {
      const cents = toCents(line.amount);
      const premMatch = line.label.match(/^(\d+(?:\.\d+)?)x premium/);
      if (premMatch) {
        mult = Number(premMatch[1]);
        premCents += cents;
        premTfp += line.tfp;
      } else if (line.label === 'Base pay') {
        baseCents += cents;
        baseTfp += line.tfp;
      } else if (line.label === 'A pay') {
        parts.aPayCents += cents;
        parts.aPayTfp += line.tfp;
      } else if (line.label === 'Per diem') {
        parts.perDiemCents += cents;
      } else if (line.label === 'Boarding pay') {
        parts.boardingCents += cents;
        parts.boardingTfp += line.tfp;
      } else if (line.label === 'Sit pay') {
        parts.sitCents += cents;
        parts.sitTfp += line.tfp;
      } else if (line.label === 'Delay pay') {
        parts.delayCents += cents;
        parts.delayTfp += line.tfp;
      } else if (line.label === 'Reserve premium') {
        parts.reservePremiumCents += cents;
      } else if (line.label === 'Stranded pay') {
        parts.strandedCents += cents;
      } else if (line.label === 'International override') {
        parts.intlCents += cents;
      } else {
        parts.otherLines.push({ label: `${trip.tripNumber} — ${line.label}`, cents });
      }
    }
    // MPR top-up on a premium trip: base TFP minus premium-base TFP.
    // It is paid at straight rate inside base pay, and payroll itemizes
    // it separately — so it leaves the multiplier bucket for the MPR row.
    // On a straight-time trip it cannot be separated, so it stays here.
    const mprTfp = premTfp > 0 ? Math.max(0, baseTfp - premTfp) : 0;
    const mprCents = toCents(mprTfp * projected.rate);
    parts.mprCents += mprCents;
    // Only trips with base/premium money join a multiplier bucket — a
    // trip with no base pay must not create a $0 bucket (that would
    // surface as a spurious projected-only row).
    if (baseCents !== 0 || premCents !== 0) {
      const bucket = parts.tripPay.get(mult) ?? { cents: 0, tfp: 0 };
      bucket.cents += baseCents + premCents - mprCents;
      bucket.tfp += premTfp > 0 ? premTfp : baseTfp;
      parts.tripPay.set(mult, bucket);
    }
  }
  return parts;
}

// --- stub aggregation --------------------------------------------------------

interface StubParts {
  tripPay: Map<number, TripPayBucket>;
  mprCents: number;
  perDiemCents: number;
  perDiemHours: number;
  perDiemRate: number | null;
  aPayCents: number;
  aPayTfp: number;
  boardingCents: number;
  boardingTfp: number;
  sitCents: number;
  sitTfp: number;
  delayCents: number;
  delayTfp: number;
  reserveGuaranteeCents: number;
  reservePremiumCents: number;
  strandedCents: number;
  intlCents: number;
  sickCents: number;
  sickTfp: number;
  vacationCents: number;
  vacationTfp: number;
  trainingCents: number;
  trainingTfp: number;
  nonTrip: PaystubLine[];
  other: PaystubLine[];
}

function aggregateStub(lines: PaystubLine[]): StubParts {
  const parts: StubParts = {
    tripPay: new Map(),
    mprCents: 0,
    perDiemCents: 0,
    perDiemHours: 0,
    perDiemRate: null,
    aPayCents: 0,
    aPayTfp: 0,
    boardingCents: 0,
    boardingTfp: 0,
    sitCents: 0,
    sitTfp: 0,
    delayCents: 0,
    delayTfp: 0,
    reserveGuaranteeCents: 0,
    reservePremiumCents: 0,
    strandedCents: 0,
    intlCents: 0,
    sickCents: 0,
    sickTfp: 0,
    vacationCents: 0,
    vacationTfp: 0,
    trainingCents: 0,
    trainingTfp: 0,
    nonTrip: [],
    other: [],
  };
  // A $0 stub line is a printed line with nothing paid — it carries no
  // money, so it creates no row.
  for (const line of lines) {
    if (line.amountCents === 0) continue;
    const desc = line.description;
    const hours = line.hours ?? 0;
    const tripPay = desc.match(TRIP_PAY_RE);
    if (tripPay) {
      const mult = Number(tripPay[1]);
      const bucket = parts.tripPay.get(mult) ?? { cents: 0, tfp: 0 };
      bucket.cents += line.amountCents;
      bucket.tfp += hours;
      parts.tripPay.set(mult, bucket);
    } else if (isMprLine(desc)) {
      parts.mprCents += line.amountCents;
    } else if (/ron perdiem/i.test(desc)) {
      parts.perDiemCents += line.amountCents;
      parts.perDiemHours += hours;
      if (line.rate !== null) parts.perDiemRate = line.rate;
    } else if (/day per diem/i.test(desc)) {
      parts.perDiemCents += line.amountCents;
      parts.perDiemHours += hours;
    } else if (/first fa pay/i.test(desc)) {
      parts.aPayCents += line.amountCents;
      parts.aPayTfp += hours;
    } else if (/boarding pay/i.test(desc)) {
      parts.boardingCents += line.amountCents;
      parts.boardingTfp += hours;
    } else if (/sit pay/i.test(desc)) {
      parts.sitCents += line.amountCents;
      parts.sitTfp += hours;
    } else if (/block delay/i.test(desc) || /delay pay/i.test(desc)) {
      parts.delayCents += line.amountCents;
      parts.delayTfp += hours;
    } else if (/reserve guarantee/i.test(desc)) {
      parts.reserveGuaranteeCents += line.amountCents;
    } else if (/reserve premium/i.test(desc)) {
      parts.reservePremiumCents += line.amountCents;
    } else if (/stranded pay/i.test(desc)) {
      parts.strandedCents += line.amountCents;
    } else if (/international premium/i.test(desc)) {
      parts.intlCents += line.amountCents;
    } else if (/sick/i.test(desc)) {
      parts.sickCents += line.amountCents;
      parts.sickTfp += hours;
    } else if (/vacation/i.test(desc)) {
      parts.vacationCents += line.amountCents;
      parts.vacationTfp += hours;
    } else if (/non-fly pay/i.test(desc) || /computer based training/i.test(desc) || /recurrent/i.test(desc)) {
      parts.trainingCents += line.amountCents;
      parts.trainingTfp += hours;
    } else if (isNonTripLine(desc)) {
      parts.nonTrip.push(line);
    } else {
      parts.other.push(line);
    }
  }
  return parts;
}

// --- credits -----------------------------------------------------------------

function creditCents(
  projected: ProjectedMonth,
  pattern: RegExp,
): { cents: number; tfp: number; labels: string[] } {
  let cents = 0;
  let tfp = 0;
  const labels: string[] = [];
  for (const credit of projected.credits) {
    if (pattern.test(credit.label)) {
      cents += toCents(credit.tfp * projected.rate);
      tfp += credit.tfp;
      labels.push(credit.label);
    }
  }
  return { cents, tfp, labels };
}

function unmatchedCredits(
  projected: ProjectedMonth,
): { label: string; tfp: number; cents: number }[] {
  const known = /sick|vacation|training|recurrent|non-fly|cbt/i;
  return projected.credits
    .filter((c) => !known.test(c.label))
    .map((c) => ({ label: c.label, tfp: c.tfp, cents: toCents(c.tfp * projected.rate) }));
}

// --- main --------------------------------------------------------------------

export function reconcilePaystub(
  projected: ProjectedMonth,
  stub: { lines: PaystubLine[]; totalGrossCents: number | null; totalNetCents: number | null; rate: number | null },
): Reconciliation {
  const rows: ReconciliationRow[] = [];
  const push = (row: ReconciliationRow | null) => {
    if (row) rows.push(row);
  };

  const proj = aggregateProjected(projected);
  const st = aggregateStub(stub.lines);

  // Trip Pay, by multiplier. Stub lines are FULL rate (TFP × multiplier ×
  // step rate); the projection's bucket is base pay + premium extra with
  // the MPR top-up moved to the MPR row.
  const mults = [...new Set([...proj.tripPay.keys(), ...st.tripPay.keys()])].sort((a, b) => a - b);
  for (const mult of mults) {
    const p = proj.tripPay.get(mult);
    const s = st.tripPay.get(mult);
    const label = `Trip Pay — ${fmtMult(mult)}x`;
    let reason: string;
    if (p && s && p.cents === s.cents) {
      reason =
        `Match — the stub pays ${fmtTfp(s.tfp)} TFP at ${fmtMult(mult)}x (${fmtCents(s.cents)}); ` +
        `the projection has ${fmtTfp(p.tfp)} TFP at ${fmtMult(mult)}x (${fmtCents(p.cents)}). ` +
        `Trip Pay on the stub is full rate (TFP × multiplier × step rate).`;
    } else if (p && s) {
      reason =
        `The stub pays ${fmtTfp(s.tfp)} TFP at ${fmtMult(mult)}x (${fmtCents(s.cents)}) but the projection has ` +
        `${fmtTfp(p.tfp)} TFP (${fmtCents(p.cents)}) — a ${fmtMult(mult)}x trip may be missing or extra, ` +
        `or a trip's premium flag is wrong. If a duty period started in another month, the pay follows the month it began (§21.F).`;
    } else if (s) {
      reason =
        `The stub pays ${fmtTfp(s.tfp)} TFP at ${fmtMult(mult)}x (${fmtCents(s.cents)}) but no ${fmtMult(mult)}x trip ` +
        `is in the projection — a trip may be missing from this month, or it belongs to another trip month (§21.F).`;
    } else {
      reason =
        `The projection has ${fmtTfp(p!.tfp)} TFP at ${fmtMult(mult)}x (${fmtCents(p!.cents)}) but the stub pays ` +
        `nothing at ${fmtMult(mult)}x — the trip may have been paid in another pay month (§21.F), or its premium flag is wrong.`;
    }
    push(makeRow(label, p ? p.cents : null, s ? s.cents : null, reason));
  }

  // MPR lines. Negative values are adjustments, not errors.
  push(
    makeRow(
      'Minimum pay rules (DPM / ADPG / MSM / EOR)',
      proj.mprCents === 0 ? null : proj.mprCents,
      st.mprCents === 0 ? null : st.mprCents,
      proj.mprCents === st.mprCents
        ? `Match — payroll itemizes the MPR top-up separately (${fmtCents(st.mprCents)}) while the projection folds it into base pay; both agree at ${fmtCents(st.mprCents)}. ` +
          `Note: the projected figure is derived from premium trips only (base TFP − premium-base TFP). An MPR top-up inside a straight-time (1.0x) trip cannot be separated from flown TFP, so it stays inside the 1.0x Trip Pay row.`
        : `Payroll itemizes MPR top-ups separately (Duty Period Minimum, ADPG, MSM, EOR — ${fmtCents(st.mprCents)} on the stub) while the projection folds them into base pay (${fmtCents(proj.mprCents)} projected). ` +
          `A negative MPR line is an adjustment/reversal, not an error. The projected figure is derived from premium trips only; an MPR top-up inside a straight-time (1.0x) trip stays inside the 1.0x Trip Pay row — check the trip rosters if this row differs.`,
    ),
  );

  // Per diem.
  push(
    makeRow(
      'Per diem (RON + DAY)',
      proj.perDiemCents === 0 ? null : proj.perDiemCents,
      st.perDiemCents === 0 ? null : st.perDiemCents,
      proj.perDiemCents === st.perDiemCents
        ? `Match — stub RON + DAY per diem ${fmtCents(st.perDiemCents)} on ${fmtTfp(st.perDiemHours)} hrs` +
          (st.perDiemRate !== null ? ` at $${st.perDiemRate.toFixed(2)}/hr` : '') +
          `; projection ${fmtCents(proj.perDiemCents)} (TAFB × §22.A rate).`
        : `The stub pays ${fmtCents(st.perDiemCents)} of per diem on ${fmtTfp(st.perDiemHours)} hrs` +
          (st.perDiemRate !== null ? ` at $${st.perDiemRate.toFixed(2)}/hr` : '') +
          ` (RON non-taxable + DAY taxable); the projection has ${fmtCents(proj.perDiemCents)}. ` +
          `Per diem is TAFB × the §22.A rate — check the trips' TAFB hours, the per-diem rate for the trip month, and whether a trip belongs to another month.`,
    ),
  );

  // A-pay.
  push(
    makeRow(
      'First FA pay (A position)',
      proj.aPayCents === 0 ? null : proj.aPayCents,
      st.aPayCents === 0 ? null : st.aPayCents,
      proj.aPayCents === st.aPayCents
        ? `Match — ${fmtTfp(st.aPayTfp)} TFP in the A position at $4.00/TFP (${fmtCents(st.aPayCents)}, §21.G).`
        : `The stub pays First FA Pay of ${fmtCents(st.aPayCents)} on ${fmtTfp(st.aPayTfp)} TFP at $4.00/TFP; the projection has ${fmtCents(proj.aPayCents)} on ${fmtTfp(proj.aPayTfp)} TFP. ` +
          `A-pay is $4.00 per TFP flown or credited in the A position (§21.G) — check the Pos on each trip (A shows as FA).`,
    ),
  );

  // Boarding.
  push(
    makeRow(
      'Boarding pay',
      proj.boardingCents === 0 ? null : proj.boardingCents,
      st.boardingCents === 0 ? null : st.boardingCents,
      proj.boardingCents === st.boardingCents
        ? `Match — ${fmtTfp(st.boardingTfp)} TFP of boarding pay (${fmtCents(st.boardingCents)}), 0.50 TFP per boarding as working crew (§21.A.2).`
        : `The stub pays boarding pay of ${fmtCents(st.boardingCents)} (${fmtTfp(st.boardingTfp)} TFP); the projection has ${fmtCents(proj.boardingCents)} (${fmtTfp(proj.boardingTfp)} TFP). ` +
          `Boarding is 0.50 TFP per boarding, working crew only — deadheads earn none (§21.A.2).`,
    ),
  );

  // Sit.
  push(
    makeRow(
      'Sit pay',
      proj.sitCents === 0 ? null : proj.sitCents,
      st.sitCents === 0 ? null : st.sitCents,
      proj.sitCents === st.sitCents
        ? `Match — ${fmtTfp(st.sitTfp)} sit(s) at 1.0 TFP each (${fmtCents(st.sitCents)}, §21.T).`
        : `The stub pays sit pay of ${fmtCents(st.sitCents)} (${fmtTfp(st.sitTfp)} TFP); the projection has ${fmtCents(proj.sitCents)} (${fmtTfp(proj.sitTfp)} TFP). ` +
          `A sit pays 1.0 TFP for ground time over 2:00 between flights in a duty period (§21.T).`,
    ),
  );

  // Delay (stub splits block vs ground; the projection combines them).
  push(
    makeRow(
      'Delay pay (block + ground)',
      proj.delayCents === 0 ? null : proj.delayCents,
      st.delayCents === 0 ? null : st.delayCents,
      proj.delayCents === st.delayCents
        ? `Match — ${fmtCents(st.delayCents)} (${fmtTfp(st.delayTfp)} TFP). The stub splits block delay from ground delay; the projection combines them (§21.J, pays only when delay is :11 or more).`
        : `The stub pays delay pay of ${fmtCents(st.delayCents)} (${fmtTfp(st.delayTfp)} TFP) across its Block Delay and Delay Pay lines; the projection has ${fmtCents(proj.delayCents)} (${fmtTfp(proj.delayTfp)} TFP). ` +
          `Delay pays only when it reaches :11 (§21.J) — check the delay minutes on each trip.`,
    ),
  );

  // Reserve guarantee — the projection prices trips, not the guarantee.
  if (st.reserveGuaranteeCents !== 0) {
    push(
      makeRow(
        'Reserve Guarantee',
        null,
        st.reserveGuaranteeCents,
        `The stub pays a Reserve Guarantee top-up of ${fmtCents(st.reserveGuaranteeCents)} (§11.G.1: the greater of 5.0 TFP per day of reserve availability or actual flown/credited). ` +
          `The projection prices trips only, so the guarantee is not projected — check it against your reserve days.`,
      ),
    );
  }

  // Reserve premium.
  push(
    makeRow(
      'Reserve Premium',
      proj.reservePremiumCents === 0 ? null : proj.reservePremiumCents,
      st.reservePremiumCents === 0 ? null : st.reservePremiumCents,
      proj.reservePremiumCents === st.reservePremiumCents
        ? `Match — reserve premium ${fmtCents(st.reservePremiumCents)} at $2.50 per TFP actually flown and/or on APSB (§11.G.2).`
        : `The stub pays reserve premium of ${fmtCents(st.reservePremiumCents)}; the projection has ${fmtCents(proj.reservePremiumCents)}. ` +
          `Reserve premium is $2.50 per TFP actually flown and/or on APSB only — not on the guarantee top-up, MPRs, or sick TFP (§11.G.2).`,
    ),
  );

  // Stranded.
  push(
    makeRow(
      'Stranded pay',
      proj.strandedCents === 0 ? null : proj.strandedCents,
      st.strandedCents === 0 ? null : st.strandedCents,
      proj.strandedCents === st.strandedCents
        ? `Match — stranded pay ${fmtCents(st.strandedCents)} (1.0 TFP per 4:00 stranded, §21.N).`
        : `The stub pays stranded pay of ${fmtCents(st.strandedCents)}; the projection has ${fmtCents(proj.strandedCents)}. ` +
          `Stranded pay is 1.0 TFP per 4:00 stranded (§21.N) — check whether the trip was stranded or pay-protected (they pay differently).`,
    ),
  );

  // International.
  push(
    makeRow(
      'International Premium',
      proj.intlCents === 0 ? null : proj.intlCents,
      st.intlCents === 0 ? null : st.intlCents,
      proj.intlCents === st.intlCents
        ? `Match — international premium ${fmtCents(st.intlCents)} at $1.50 per TFP into/out of the US (§21.I).`
        : `The stub pays international premium of ${fmtCents(st.intlCents)}; the projection has ${fmtCents(proj.intlCents)}. ` +
          `International premium is $1.50 per TFP flown into or out of the US (§21.I).`,
    ),
  );

  // Sick / vacation / training credits vs stub lines.
  const sick = creditCents(projected, /sick/i);
  push(
    makeRow(
      'Sick pay',
      sick.cents === 0 ? null : sick.cents,
      st.sickCents === 0 ? null : st.sickCents,
      sick.cents === st.sickCents
        ? `Match — sick credit ${fmtTfp(sick.tfp)} TFP (${fmtCents(st.sickCents)}) against the stub's sick lines.`
        : `The stub pays sick lines of ${fmtCents(st.sickCents)} (${fmtTfp(st.sickTfp)} TFP); the projection has a ${fmtTfp(sick.tfp)} TFP sick credit (${fmtCents(sick.cents)}). ` +
          `Sick pay is 100% of trip rate (§16) — check the credited-TFP rows for this month.`,
    ),
  );
  const vacation = creditCents(projected, /vacation/i);
  push(
    makeRow(
      'Vacation pay',
      vacation.cents === 0 ? null : vacation.cents,
      st.vacationCents === 0 ? null : st.vacationCents,
      vacation.cents === st.vacationCents
        ? `Match — vacation credit ${fmtTfp(vacation.tfp)} TFP (${fmtCents(st.vacationCents)}), 4.0 TFP per vacation day (§14).`
        : `The stub pays vacation of ${fmtCents(st.vacationCents)} (${fmtTfp(st.vacationTfp)} TFP); the projection has a ${fmtTfp(vacation.tfp)} TFP vacation credit (${fmtCents(vacation.cents)}). ` +
          `Vacation pays 4.0 TFP per day (§14) — check the credited-TFP rows for this month.`,
    ),
  );
  const training = creditCents(projected, /training|recurrent|non-fly|cbt/i);
  push(
    makeRow(
      'Training / non-fly pay',
      training.cents === 0 ? null : training.cents,
      st.trainingCents === 0 ? null : st.trainingCents,
      training.cents === st.trainingCents
        ? `Match — training/non-fly credit ${fmtTfp(training.tfp)} TFP (${fmtCents(st.trainingCents)}).`
        : `The stub pays training/non-fly lines of ${fmtCents(st.trainingCents)} (${fmtTfp(st.trainingTfp)} TFP); the projection has a ${fmtTfp(training.tfp)} TFP credit (${fmtCents(training.cents)}). ` +
          `Recurrent training pays 6.0 TFP per day (§30.C) — check the credited-TFP rows for this month.`,
    ),
  );

  // Non-trip pay: listed separately, excluded from the trip-pay comparison.
  for (const line of st.nonTrip) {
    push(
      makeRow(
        `${line.description} (non-trip pay)`,
        null,
        line.amountCents,
        nonTripReason(line.description),
      ),
    );
  }

  // Unrecognized stub lines.
  for (const line of st.other) {
    push(
      makeRow(
        line.description,
        null,
        line.amountCents,
        `On the stub (${fmtCents(line.amountCents)}) but not recognized as a trip-pay line — check whether it belongs to this trip month (§21.F month-overlap) or is non-trip pay.`,
      ),
    );
  }

  // Unrecognized projected lines and credits.
  for (const other of proj.otherLines) {
    push(
      makeRow(
        other.label,
        other.cents,
        null,
        `In the projection (${fmtCents(other.cents)}) but not on the stub — it may have been paid in another pay month (§21.F), or the stub line was misread.`,
      ),
    );
  }
  for (const credit of unmatchedCredits(projected)) {
    push(
      makeRow(
        `Credited TFP — ${credit.label}`,
        credit.cents,
        null,
        `A ${fmtTfp(credit.tfp)} TFP credit ("${credit.label}", ${fmtCents(credit.cents)}) is in the projection but has no matching stub line — check whether it was paid in another pay month (§21.F).`,
      ),
    );
  }

  // Step-rate check: the stub's uniform Current rate vs the projection's.
  const rateMismatch =
    stub.rate !== null && Math.abs(stub.rate - projected.rate) > 0.005;
  if (rateMismatch) {
    rows.push({
      label: 'Step rate',
      projectedCents: null,
      stubCents: null,
      diffCents: 0,
      status: 'diff',
      reason:
        `The stub pays at $${stub.rate!.toFixed(2)} per TFP but the projection uses $${projected.rate.toFixed(2)} per TFP — ` +
        `re-check the seniority step for this period before chasing trip differences. Every TFP-based line will be off by the rate gap.`,
    });
  }

  // Residual: money no row accounts for.
  const explainedDiffs = rows.reduce((sum, r) => sum + r.diffCents, 0);
  const residualCents =
    stub.totalGrossCents === null
      ? null
      : stub.totalGrossCents - projected.projectedGrossCents - explainedDiffs;

  const nMatch = rows.filter((r) => r.status === 'match').length;
  const nDiff = rows.filter((r) => r.status === 'diff').length;
  const nStubOnly = rows.filter((r) => r.status === 'stub-only').length;
  const nProjOnly = rows.filter((r) => r.status === 'projected-only').length;

  let summary: string;
  if (rows.length > 0 && nDiff === 0 && nStubOnly === 0 && nProjOnly === 0 && residualCents === 0) {
    summary =
      `Clean reconciliation: all ${rows.length} row${rows.length === 1 ? '' : 's'} match and the residual is $0.00 — ` +
      `the stub's Total Gross (${fmtCents(stub.totalGrossCents!)}) is fully explained by the projection (${fmtCents(projected.projectedGrossCents)}).`;
  } else {
    const parts: string[] = [];
    if (nMatch > 0) parts.push(`${nMatch} match`);
    if (nDiff > 0) parts.push(`${nDiff} differ`);
    if (nStubOnly > 0) parts.push(`${nStubOnly} stub-only`);
    if (nProjOnly > 0) parts.push(`${nProjOnly} projected-only`);
    summary = `${rows.length} row${rows.length === 1 ? '' : 's'}: ${parts.join(', ')}. `;
    if (residualCents === null) {
      summary += `The stub's Total Gross was not found, so no residual could be computed.`;
    } else if (residualCents === 0) {
      summary += `Residual $0.00 — every dollar of the gap between the stub gross (${fmtCents(stub.totalGrossCents!)}) and the projected gross (${fmtCents(projected.projectedGrossCents)}) is explained by the rows above.`;
    } else {
      summary +=
        `Residual ${fmtCents(residualCents)} is money on the stub (or in the projection) that no row accounts for — ` +
        `usually a stub line the reader missed, or a stub total that does not match its own lines.`;
    }
    if (rateMismatch) {
      summary += ` The step rates differ (stub $${stub.rate!.toFixed(2)} vs projection $${projected.rate.toFixed(2)}) — fix the rate first.`;
    }
  }

  return {
    rows,
    projectedGrossCents: projected.projectedGrossCents,
    stubGrossCents: stub.totalGrossCents,
    residualCents,
    summary,
  };
}
