import { describe, expect, it } from 'vitest';
import { premiumBase, premiumExtra, reassignmentPremiumBase } from '../premiums.js';
import { blockDelayTfp, groundDelayTfp, strandedTfp, surfaceDhTfp } from '../delay.js';
import { calculateTripPay } from '../trip.js';

describe('§21.U premium base', () => {
  it('excludes the MPR top-up from the premium base', () => {
    expect(premiumBase(11.1, 2.2)).toBe(8.9);
    expect(premiumBase(10.0, 0)).toBe(10.0);
  });

  it('prices the 2x extra on the premium base, not the headline TFP', () => {
    // Trip 011397: 8.9 × $43.78 × 1.0 = $389.64 (not $485.96 on 11.1).
    expect(premiumExtra(8.9, 43.78, 2)).toBe(389.64);
    expect(premiumExtra(11.1, 43.78, 2)).toBe(485.96);
  });

  it('prices 1.5x as the extra 0.5x', () => {
    expect(premiumExtra(10.0, 43.78, 1.5)).toBe(218.9);
    expect(premiumExtra(10.0, 43.78, 1)).toBe(0);
  });

  it('reassignment uses the greater of actual or scheduled flying', () => {
    expect(reassignmentPremiumBase(12.0, 14.0)).toBe(14.0);
    expect(reassignmentPremiumBase(14.0, 12.0)).toBe(14.0);
  });

  it('reassignment prices 1.5x on the greater flying TFP', () => {
    const result = calculateTripPay({
      tripNumber: 'REASSIGN',
      tripDate: '2026-11-10',
      rate: 43.78,
      baseTfp: 12.0,
      sits: 0,
      boardings: 2,
      tafbMinutes: 30 * 60,
      reassignment: { actualFlyingTfp: 12.0, scheduledFlyingTfp: 14.0 },
    });
    // Premium base 14.0 (scheduled wins); 1.5x extra = 14.0 × 43.78 × 0.5.
    expect(result.premiumBaseTfp).toBe(14.0);
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['1.5x premium']).toBe(306.46);
  });
});

describe('§11.G.2 reserve premium and §21.G A-pay', () => {
  it('prices reserve premium at $2.50 on flown/APSB TFP only', () => {
    // Spec verification note: reserve premium on 011397 is 8.9 × $2.50 = $22.25,
    // not 11.1 × $2.50.
    const result = calculateTripPay({
      tripNumber: 'RSV',
      tripDate: '2026-11-10',
      rate: 43.78,
      baseTfp: 11.1,
      mprTopUpTfp: 2.2,
      sits: 0,
      boardings: 0,
      tafbMinutes: 0,
      reserveFlownTfp: 8.9,
    });
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['Reserve premium']).toBe(22.25);
  });

  it('prices A-pay at $4.00 on A-position TFP, including MPR top-ups', () => {
    // Spec: A on Trip 011397 would add 11.1 × $4 = $44.40.
    const result = calculateTripPay({
      tripNumber: 'APAY',
      tripDate: '2026-11-23',
      rate: 43.78,
      baseTfp: 11.1,
      mprTopUpTfp: 2.2,
      sits: 0,
      boardings: 2,
      tafbMinutes: 30 * 60 + 24,
      premiumMultiplier: 2,
      aPayTfp: 11.1,
    });
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['A pay']).toBe(44.4);
    expect(result.total).toBe(1048.9); // 1004.50 + 44.40
  });
});

describe('§21.J delay pay', () => {
  it('pays nothing under 11 minutes', () => {
    expect(blockDelayTfp(10)).toBe(0);
    expect(groundDelayTfp(10)).toBe(0);
  });

  it('counts the first 11 minutes once the threshold is met', () => {
    // 11 min block: 11/60 × 1.11 = 0.2035 → rounds UP to 0.3 TFP.
    expect(blockDelayTfp(11)).toBe(0.3);
    // 11 min ground: 11/60 × 0.5 = 0.0917 → rounds UP to 0.1 TFP.
    expect(groundDelayTfp(11)).toBe(0.1);
  });

  it('rounds block delay UP to the nearest 0.1 TFP', () => {
    expect(blockDelayTfp(60)).toBe(1.2); // 1.11 → 1.2
    expect(blockDelayTfp(120)).toBe(2.3); // 2.22 → 2.3
  });

  it('matches the sample paystub’s 0.30 TFP block-delay line', () => {
    // The Oct paystub shows FA - Block Delay 0.30 TFP / $13.13.
    // 0.30 × $43.78 = $13.134 → $13.13, consistent with an 11-minute block delay.
    expect(blockDelayTfp(11) * 43.78).toBeCloseTo(13.13, 2);
  });
});

describe('§21.N stranded pay', () => {
  it('pays nothing at or under 2:00 stranded', () => {
    expect(strandedTfp(0)).toBe(0);
    expect(strandedTfp(120)).toBe(0);
  });

  it('counts a partial block over 2:00 as a full 4:00', () => {
    expect(strandedTfp(121)).toBe(1);
    expect(strandedTfp(240)).toBe(1);
    expect(strandedTfp(360)).toBe(1);
    expect(strandedTfp(361)).toBe(2);
    expect(strandedTfp(480)).toBe(2);
  });

  it('nets 1.0 TFP for Trip 002334: 546 mins stranded less the 1.0 sit (§21.N)', () => {
    // JNU +9:06 = 546 mins → 2.0 TFP stranded, minus 1.0 for the sit
    // already paid for the same JNU wait.
    expect(strandedTfp(546)).toBe(2);
    const result = calculateTripPay({
      tripNumber: '002334',
      tripDate: '2026-12-06',
      rate: 61.44,
      baseTfp: 31.1,
      mprTopUpTfp: 4,
      sits: 2,
      boardings: 10,
      tafbMinutes: 103 * 60 + 15,
      premiumMultiplier: 3,
      premiumBaseTfp: 1.8,
      aPayTfp: 31.1,
      strandedMinutes: 546,
      strandedSitReductionTfp: 1,
    });
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['Stranded pay']).toBe(61.44);
    expect(byLabel['Delay pay']).toBeUndefined();
    expect(result.total).toBe(3036.98);
  });
});

describe('§21.L surface deadhead', () => {
  it('pays 0.75 TFP/hr with a 1.0 TFP minimum per segment', () => {
    expect(surfaceDhTfp(60)).toBe(1.0); // 0.75 → floored at the 1.0 minimum
    expect(surfaceDhTfp(120)).toBe(1.5);
    expect(surfaceDhTfp(90)).toBe(1.1); // 1.125 → 1.1
    expect(surfaceDhTfp(0)).toBe(0);
  });
});
