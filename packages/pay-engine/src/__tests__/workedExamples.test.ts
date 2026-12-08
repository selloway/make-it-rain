/**
 * The three verified worked examples from ~/workspace/fa-pay-app/spec.md.
 * These are the acceptance tests for the pay engine: all three must total
 * exactly. Any change to the engine that breaks one of these is a regression.
 */
import { describe, expect, it } from 'vitest';
import { calculateTripPay } from '../trip.js';
import { computeMprTopUp } from '../mpr.js';

const RATE_NOV_2026 = 43.78; // Yr 5 step rate, effective 2026-03-02

describe('Trip 30030 — Nov 2–3, 2026, ANC-based, 2 days (spec)', () => {
  it('totals $662.84', () => {
    // Parsed: base TFP 10.0 (headline 12.5 − sit 1.0 − boarding 1.5),
    // 1 sit (2:28 ground day 2; 1:48 day 1 earns none), 3 boardings,
    // TAFB 41:17. No premiums.
    const result = calculateTripPay({
      tripNumber: '30030',
      tripDate: '2026-11-02',
      rate: RATE_NOV_2026,
      baseTfp: 10.0,
      sits: 1,
      boardings: 3,
      tafbMinutes: 41 * 60 + 17,
    });
    expect(result.total).toBe(662.84);
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['Base pay']).toBe(437.8);
    expect(byLabel['Sit pay']).toBe(43.78);
    expect(byLabel['Boarding pay']).toBe(65.67);
    expect(byLabel['Per diem']).toBe(115.59);
  });
});

describe('Trip 011397 — Nov 23–24, 2026, 2x, declined deadheads (spec)', () => {
  it('totals $1,004.50 with the premium base derived from the MPR exclusion', () => {
    // Parsed: base TFP 11.1 (incl. 2.2 DPM top-up on day 1), sits 0,
    // boardings 2, TAFB 30:24, 2x flag. Premium base = 11.1 − 2.2 = 8.9
    // (§21.U: premium never prices an MPR top-up). Deadheads paid as flown,
    // so the 2x applies to the DH credits (1.8 + 4.0) — base 8.9, not 3.1.
    const result = calculateTripPay({
      tripNumber: '011397',
      tripDate: '2026-11-23',
      rate: RATE_NOV_2026,
      baseTfp: 11.1,
      mprTopUpTfp: 2.2,
      sits: 0,
      boardings: 2,
      tafbMinutes: 30 * 60 + 24,
      premiumMultiplier: 2,
    });
    expect(result.premiumBaseTfp).toBe(8.9);
    expect(result.total).toBe(1004.5);
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['Base pay']).toBe(485.96);
    expect(byLabel['2x premium']).toBe(389.64);
    expect(byLabel['Per diem']).toBe(85.12);
    expect(byLabel['Boarding pay']).toBe(43.78);
  });

  it('totals $1,004.50 with an explicit premium base of 8.9', () => {
    const result = calculateTripPay({
      tripNumber: '011397',
      tripDate: '2026-11-23',
      rate: RATE_NOV_2026,
      baseTfp: 11.1,
      mprTopUpTfp: 2.2,
      sits: 0,
      boardings: 2,
      tafbMinutes: 30 * 60 + 24,
      premiumMultiplier: 2,
      premiumBaseTfp: 8.9,
    });
    expect(result.total).toBe(1004.5);
  });

  it('does NOT total $1,100.82 (the sheet-simple 2x on all 11.1 TFP)', () => {
    const result = calculateTripPay({
      tripNumber: '011397',
      tripDate: '2026-11-23',
      rate: RATE_NOV_2026,
      baseTfp: 11.1,
      mprTopUpTfp: 2.2,
      sits: 0,
      boardings: 2,
      tafbMinutes: 30 * 60 + 24,
      premiumMultiplier: 2,
    });
    expect(result.total).not.toBe(1100.82);
    expect(result.total).toBeLessThan(1100.82);
  });

  it('derives the 2.2 DPM top-up from the per-duty-period flown TFP', () => {
    // Day 1 FDHNN credited 1.8 → DPM top-up +2.2; day 2 legs 7.1 → none.
    // ADPG floor 5.0 × 2 = 10.0 ≤ 11.1 → none. MSM does not apply.
    const mpr = computeMprTopUp({ dutyPeriodFlownTfp: [1.8, 7.1], calendarDays: 2 });
    expect(mpr).toEqual({ dpm: 2.2, adpg: 0, msm: 0, eor: 0, total: 2.2 });
  });
});

describe('Trip 40033 — Dec 16–17, 2026, DH leg miscounted as a boarding (spec)', () => {
  it('totals $620.05 with base 10.0 and 1 sit', () => {
    // Correct parse: 3 boardings (QX 2302 is a deadhead, earns none),
    // TAFB 26:00 exactly. The 2:43 ground before the DH leg may pay a sit.
    const result = calculateTripPay({
      tripNumber: '40033',
      tripDate: '2026-12-16',
      rate: RATE_NOV_2026,
      baseTfp: 10.0,
      sits: 1,
      boardings: 3,
      tafbMinutes: 26 * 60,
    });
    expect(result.total).toBe(620.05);
  });

  it('totals $620.05 with base 11.0 and no sit (invariant to the split)', () => {
    // The total is invariant to the boarding/sit split because headline 12.5
    // is fixed and base/sit/boarding all pay at the same straight rate.
    const result = calculateTripPay({
      tripNumber: '40033',
      tripDate: '2026-12-16',
      rate: RATE_NOV_2026,
      baseTfp: 11.0,
      sits: 0,
      boardings: 3,
      tafbMinutes: 26 * 60,
    });
    expect(result.total).toBe(620.05);
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['Base pay']).toBe(481.58);
    expect(byLabel['Boarding pay']).toBe(65.67);
    expect(byLabel['Per diem']).toBe(72.8);
  });
});
