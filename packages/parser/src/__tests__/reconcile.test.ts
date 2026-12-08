/**
 * Reconciliation tests — synthetic September trip months against the
 * October sample stub (pay = September trips, per the spec).
 *
 * The synthetic month is built from the stub's own figures, so the
 * matching case must reconcile clean: every reconcilable row "match",
 * residual $0. The one row that can never be "match" is Airport Parking:
 * it is non-trip pay, listed separately by design (contract §3) and
 * never projected — its stub-only status is correct, and the residual
 * still comes out $0 because the row explains its $75.00.
 */
import { describe, expect, it } from 'vitest';
import { parsePaystubText } from '../paystub.js';
import { reconcilePaystub } from '../reconcile.js';
import type { ProjectedMonth } from '../types.js';
import { OCTOBER_PAYSTUB } from './fixtures.js';

/** Dollars rounded to the cent, half-up (same rule as the pay engine). */
function dollars(value: number): number {
  return Math.round((value + 1e-9) * 100) / 100;
}

/** TFP × rate in integer cents. */
function tfpCents(tfp: number, rate: number): number {
  return Math.round(tfp * rate * 100);
}

/**
 * Synthetic September month whose figures reproduce the October stub:
 * - 1.0x trip: 6.00 TFP base, A-pay 17.60 TFP, per diem $100.00
 * - 1.5x trip: 2.10 TFP base, 4 boardings, 1 sit, per diem $100.00
 * - 2.0x trip: 45.90 TFP base (42.00 premium base + 3.90 DPM top-up),
 *   delay 1.10 TFP, per diem $68.16
 * - Credits: State Sick 15.20 TFP, Vacation 28.00 TFP
 * Per diem across the trips is $268.16 (95.77 TAFB hrs × $2.80).
 *
 * NOTE on the delay line: payroll rounds block delay (0.30 TFP → $13.13)
 * and ground delay (0.80 TFP → $35.02) separately, totalling $48.15,
 * while the pay engine rounds the combined 1.10 TFP once ($48.16). The
 * builder mirrors payroll's split rounding here; a real engine-priced
 * month can show a genuine 1-cent delay diff.
 */
function buildSeptemberMonth(rate: number): ProjectedMonth {
  const delayAmount =
    dollars(0.3 * rate) + dollars(0.8 * rate);
  const trips: ProjectedMonth['trips'] = [
    {
      tripNumber: 'SEP-1',
      totalCents:
        tfpCents(6.0, rate) + tfpCents(17.6, 4.0) + 10000,
      lines: [
        { label: 'Base pay', tfp: 6.0, amount: dollars(6.0 * rate) },
        { label: 'A pay', tfp: 17.6, amount: dollars(17.6 * 4.0) },
        { label: 'Per diem', tfp: 0, amount: 100.0 },
      ],
    },
    {
      tripNumber: 'SEP-2',
      totalCents:
        tfpCents(2.1, rate) +
        tfpCents(2.1 * 0.5, rate) +
        tfpCents(2.0, rate) +
        tfpCents(1.0, rate) +
        10000,
      lines: [
        { label: 'Base pay', tfp: 2.1, amount: dollars(2.1 * rate) },
        { label: '1.5x premium', tfp: 2.1, amount: dollars(2.1 * rate * 0.5) },
        { label: 'Boarding pay', tfp: 2.0, amount: dollars(2.0 * rate) },
        { label: 'Sit pay', tfp: 1.0, amount: dollars(1.0 * rate) },
        { label: 'Per diem', tfp: 0, amount: 100.0 },
      ],
    },
    {
      tripNumber: 'SEP-3',
      totalCents:
        tfpCents(45.9, rate) +
        tfpCents(42.0, rate) +
        Math.round(delayAmount * 100) +
        6816,
      lines: [
        { label: 'Base pay', tfp: 45.9, amount: dollars(45.9 * rate) },
        { label: '2x premium', tfp: 42.0, amount: dollars(42.0 * rate) },
        { label: 'Delay pay', tfp: 1.1, amount: delayAmount },
        { label: 'Per diem', tfp: 0, amount: 68.16 },
      ],
    },
  ];
  const credits: ProjectedMonth['credits'] = [
    { label: 'State Sick', tfp: 15.2 },
    { label: 'Vacation', tfp: 28.0 },
  ];
  const projectedGrossCents =
    trips.reduce((s, t) => s + t.totalCents, 0) +
    credits.reduce((s, c) => s + tfpCents(c.tfp, rate), 0);
  return { bidMonth: '2026-09', rate, trips, credits, projectedGrossCents };
}

describe('reconciliation against the October stub', () => {
  it('matching month: every reconcilable row matches, residual $0', () => {
    const stub = parsePaystubText(OCTOBER_PAYSTUB);
    const projected = buildSeptemberMonth(43.78);
    expect(projected.projectedGrossCents).toBe(665820);
    const result = reconcilePaystub(projected, stub);

    expect(result.stubGrossCents).toBe(673320);
    expect(result.residualCents).toBe(0);
    expect(result.summary).toContain('Residual $0.00');

    const parking = result.rows.find((r) => r.label.includes('Airport Parking'))!;
    expect(parking.status).toBe('stub-only');
    expect(parking.reason).toMatch(/expense reimbursement, not trip pay/);

    for (const row of result.rows) {
      if (row === parking) continue;
      expect(row.status, `${row.label}: ${row.reason}`).toBe('match');
      expect(row.diffCents).toBe(0);
    }

    // Spot-check the rows that carry the interesting rules.
    const byLabel = new Map(result.rows.map((r) => [r.label, r]));
    expect(byLabel.get('Trip Pay — 2.0x')).toMatchObject({
      projectedCents: 367752,
      stubCents: 367752,
      status: 'match',
    });
    expect(byLabel.get('Minimum pay rules (DPM / ADPG / MSM / EOR)')).toMatchObject({
      projectedCents: 17074,
      stubCents: 17074,
      status: 'match',
    });
    expect(byLabel.get('Per diem (RON + DAY)')).toMatchObject({
      projectedCents: 26816,
      stubCents: 26816,
      status: 'match',
    });
    expect(byLabel.get('First FA pay (A position)')).toMatchObject({
      projectedCents: 7040,
      stubCents: 7040,
      status: 'match',
    });
  });

  it('month missing one trip: the 2.0x trip pay shows as a stub-only diff with a plain reason', () => {
    const stub = parsePaystubText(OCTOBER_PAYSTUB);
    const projected = buildSeptemberMonth(43.78);
    projected.trips = projected.trips.filter((t) => t.tripNumber !== 'SEP-3');
    projected.projectedGrossCents =
      projected.trips.reduce((s, t) => s + t.totalCents, 0) +
      projected.credits.reduce((s, c) => s + tfpCents(c.tfp, projected.rate), 0);

    const result = reconcilePaystub(projected, stub);
    const twoX = result.rows.find((r) => r.label === 'Trip Pay — 2.0x')!;
    expect(twoX.status).toBe('stub-only');
    expect(twoX.projectedCents).toBeNull();
    expect(twoX.stubCents).toBe(367752);
    expect(twoX.diffCents).toBe(367752);
    expect(twoX.reason).toMatch(/may be missing from this month/);

    // The missing trip's other pieces flag too (MPR and delay are
    // stub-only now; per diem differs because two trips still project it).
    expect(result.rows.find((r) => r.label.startsWith('Minimum pay rules'))!.status).toBe('stub-only');
    expect(result.rows.find((r) => r.label.startsWith('Per diem'))!.status).toBe('diff');
    expect(result.rows.find((r) => r.label.startsWith('Delay pay'))!.status).toBe('stub-only');
    // Everything is still explained: residual $0.
    expect(result.residualCents).toBe(0);
  });

  it('rate mismatch: flagged on the step-rate row and the trip-pay rows', () => {
    const stub = parsePaystubText(OCTOBER_PAYSTUB);
    const projected = buildSeptemberMonth(42.0);
    const result = reconcilePaystub(projected, stub);

    const rateRow = result.rows.find((r) => r.label === 'Step rate')!;
    expect(rateRow).toBeDefined();
    expect(rateRow.status).toBe('diff');
    expect(rateRow.reason).toMatch(/\$43\.78/);
    expect(rateRow.reason).toMatch(/\$42\.00/);

    const oneX = result.rows.find((r) => r.label === 'Trip Pay — 1.0x')!;
    expect(oneX.status).toBe('diff');
    expect(oneX.projectedCents).toBe(25200);
    expect(oneX.stubCents).toBe(26268);
    expect(result.summary).toMatch(/step rates differ/);
    // The rate gap is fully explained by the rows: residual $0.
    expect(result.residualCents).toBe(0);
  });

  it('empty projection: every stub line is stub-only, residual $0 (nothing unaccounted for)', () => {
    const stub = parsePaystubText(OCTOBER_PAYSTUB);
    const empty: ProjectedMonth = {
      bidMonth: '2026-09',
      rate: 43.78,
      trips: [],
      credits: [],
      projectedGrossCents: 0,
    };
    const result = reconcilePaystub(empty, stub);
    expect(result.residualCents).toBe(0);
    expect(result.rows.every((r) => r.status === 'stub-only')).toBe(true);
    expect(result.rows.find((r) => r.label === 'Trip Pay — 2.0x')!.stubCents).toBe(367752);
  });

  it('unrecognized stub line and unmatched credit surface as their own rows', () => {
    const stub = parsePaystubText(OCTOBER_PAYSTUB);
    stub.lines.push({
      description: 'FA - Mystery Pay ($)',
      rate: 43.78,
      hours: 1.0,
      amountCents: 4378,
    });
    // The mystery line is real stub money, so it belongs in the stub total.
    stub.totalGrossCents = (stub.totalGrossCents ?? 0) + 4378;
    const projected = buildSeptemberMonth(43.78);
    projected.credits.push({ label: 'Pay protected', tfp: 15.0 });
    projected.projectedGrossCents += tfpCents(15.0, projected.rate);

    const result = reconcilePaystub(projected, stub);
    const mystery = result.rows.find((r) => r.label === 'FA - Mystery Pay ($)')!;
    expect(mystery.status).toBe('stub-only');
    expect(mystery.reason).toMatch(/not recognized/);
    const protectedRow = result.rows.find((r) => r.label === 'Credited TFP — Pay protected')!;
    expect(protectedRow.status).toBe('projected-only');
    expect(protectedRow.projectedCents).toBe(tfpCents(15.0, 43.78));
    // Both are explained diffs, so the residual stays $0.
    expect(result.residualCents).toBe(0);
  });

  it('stub without a Total Gross: residual is null', () => {
    const stub = parsePaystubText(OCTOBER_PAYSTUB);
    const noTotal = { ...stub, totalGrossCents: null };
    const result = reconcilePaystub(buildSeptemberMonth(43.78), noTotal);
    expect(result.residualCents).toBeNull();
    expect(result.summary).toMatch(/no residual could be computed/);
  });
});
