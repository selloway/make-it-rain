/**
 * Trip pay calculator — the core of Make It Rain.
 *
 * Per-trip total (verified spreadsheet formula, fixed logic):
 *   Total = calc + premium extra + reserve premium + A-pay + sit
 *         + international override + per diem + boarding pay
 *         + delay pay + stranded pay
 * where:
 *   calc            = baseTfp × rate
 *   premium extra   = premiumBaseTfp × rate × (multiplier − 1), multiplier > 1
 *   reserve premium = reserveFlownTfp × $2.50 (§11.G.2)
 *   A-pay           = aPayTfp × $4.00 (§21.G)
 *   sit             = sits × rate (§21.T, 1.0 TFP per sit)
 *   international   = intlTfp × $1.50 (§21.I)
 *   per diem        = TAFB hours × per-diem rate (§22.A, by trip date)
 *   boarding        = boardings × rate / 2 (§21.A.2, 0.50 TFP per boarding)
 *   delay           = delay TFP × rate (§21.J)
 *   stranded        = stranded TFP × rate (§21.N)
 *
 * Each line is rounded to the cent before summing (see money.ts).
 * Premium base defaults to baseTfp − mprTopUpTfp (§21.U); a reassignment
 * (§10.R.4.g.1) overrides it with max(actual, scheduled) flying at 1.5x.
 */

import { getPerDiemRate, perDiemAmount } from './perDiem.js';
import { premiumBase, premiumExtra, reassignmentPremiumBase } from './premiums.js';
import { blockDelayTfp, groundDelayTfp, strandedTfp } from './delay.js';
import { roundCents } from './money.js';
import type { PayLine, TripInput, TripPayResult } from './types.js';

export function calculateTripPay(input: TripInput): TripPayResult {
  const rate = input.rate;
  if (!(rate > 0)) throw new Error('Rate must be a positive per-TFP dollar amount.');
  if (input.baseTfp < 0) throw new Error('Base TFP cannot be negative.');
  const mprTopUp = input.mprTopUpTfp ?? 0;
  if (mprTopUp < 0 || mprTopUp > input.baseTfp) {
    throw new Error('MPR top-up must be between 0 and base TFP.');
  }

  const perDiemRate = getPerDiemRate(input.tripDate);
  const lines: PayLine[] = [];

  // Base pay — straight time on all credited TFP, including any MPR top-up.
  lines.push({
    label: 'Base pay',
    tfp: input.baseTfp,
    amount: roundCents(input.baseTfp * rate),
  });

  // Premium extra. Reassignment overrides the multiplier and the base.
  // Per-period segments (when present) price each duty period at its
  // own multiplier — see TripInput.premiumSegments.
  const segments = (input.premiumSegments ?? []).filter(
    (s) => s.multiplier > 1 && (s.baseTfp ?? premiumBase(input.baseTfp, mprTopUp)) > 0,
  );
  const multiplier = input.reassignment ? 1.5 : (input.premiumMultiplier ?? 1);
  const baseForPremium = input.reassignment
    ? reassignmentPremiumBase(
        input.reassignment.actualFlyingTfp,
        input.reassignment.scheduledFlyingTfp,
      )
    : (input.premiumBaseTfp ?? premiumBase(input.baseTfp, mprTopUp));
  if (segments.length > 0 && !input.reassignment) {
    for (const seg of segments) {
      const segBase = seg.baseTfp ?? premiumBase(input.baseTfp, mprTopUp);
      lines.push({
        label: `${seg.multiplier}x premium`,
        tfp: segBase,
        amount: premiumExtra(segBase, rate, seg.multiplier),
      });
    }
  } else if (multiplier > 1) {
    lines.push({
      label: `${multiplier}x premium`,
      tfp: baseForPremium,
      amount: premiumExtra(baseForPremium, rate, multiplier),
    });
  }

  // Reserve premium — $2.50 per TFP actually flown and/or on APSB (§11.G.2).
  const reserveTfp = input.reserveFlownTfp ?? 0;
  if (reserveTfp > 0) {
    lines.push({
      label: 'Reserve premium',
      tfp: reserveTfp,
      amount: roundCents(reserveTfp * 2.5),
    });
  }

  // A-pay — $4.00 per TFP flown/credited in the A position (§21.G).
  const aTfp = input.aPayTfp ?? 0;
  if (aTfp > 0) {
    lines.push({ label: 'A pay', tfp: aTfp, amount: roundCents(aTfp * 4.0) });
  }

  // Sit pay — 1.0 TFP per sit (§21.T).
  if (input.sits > 0) {
    lines.push({
      label: 'Sit pay',
      tfp: input.sits,
      amount: roundCents(input.sits * rate),
    });
  }

  // International override — $1.50 per TFP into/out of the US (§21.I).
  const intlTfp = input.intlTfp ?? 0;
  if (intlTfp > 0) {
    lines.push({
      label: 'International override',
      tfp: intlTfp,
      amount: roundCents(intlTfp * 1.5),
    });
  }

  // Per diem — TAFB hours × §22.A rate for the trip date.
  lines.push({
    label: 'Per diem',
    tfp: 0,
    amount: perDiemAmount(input.tafbMinutes, input.tripDate),
  });

  // Boarding pay — 0.50 TFP per boarding (§21.A.2).
  if (input.boardings > 0) {
    lines.push({
      label: 'Boarding pay',
      tfp: input.boardings * 0.5,
      amount: roundCents((input.boardings * rate) / 2),
    });
  }

  // Delay pay (§21.J) — block and ground computed separately.
  const blockTfp = blockDelayTfp(input.blockDelayMinutes ?? 0);
  const groundTfp = groundDelayTfp(input.groundDelayMinutes ?? 0);
  const delayTfpTotal = blockTfp + groundTfp;
  if (delayTfpTotal > 0) {
    lines.push({
      label: 'Delay pay',
      tfp: delayTfpTotal,
      amount: roundCents(delayTfpTotal * rate),
    });
  }

  // Stranded pay (§21.N): 1.0 TFP per 4:00 stranded, less 1.0 TFP per
  // stranding where Sit Pay was already paid for the same wait.
  const stranded = Math.max(
    0,
    strandedTfp(input.strandedMinutes ?? 0) - (input.strandedSitReductionTfp ?? 0),
  );
  if (stranded > 0) {
    lines.push({
      label: 'Stranded pay',
      tfp: stranded,
      amount: roundCents(stranded * rate),
    });
  }

  const total = roundCents(lines.reduce((sum, line) => sum + line.amount, 0));

  return {
    tripNumber: input.tripNumber,
    rate,
    perDiemRate,
    premiumBaseTfp: baseForPremium,
    lines,
    total,
  };
}
