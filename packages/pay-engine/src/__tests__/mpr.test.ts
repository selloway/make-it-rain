import { describe, expect, it } from 'vitest';
import { computeMprTopUp } from '../mpr.js';

describe('§21.D Minimum Pay Rules', () => {
  it('tops a short duty period up to the 4.0 DPM', () => {
    const mpr = computeMprTopUp({ dutyPeriodFlownTfp: [1.8, 7.1], calendarDays: 2 });
    expect(mpr.dpm).toBe(2.2);
    expect(mpr.total).toBe(2.2);
  });

  it('tops a sequence up to the 5.0 × duty-period ADPG', () => {
    // Two 4.0-TFP duty periods: DPM is met, but ADPG floor is 10.0 vs 8.0.
    const mpr = computeMprTopUp({ dutyPeriodFlownTfp: [4.0, 4.0], calendarDays: 2 });
    expect(mpr).toEqual({ dpm: 0, adpg: 2.0, msm: 0, eor: 0, total: 2.0 });
  });

  it('applies MSM only when duty periods are fewer than calendar days', () => {
    // Two duty periods over three calendar days: MSM floor 12.0.
    // After DPM (0) and ADPG (10.0 floor → +2.0), MSM adds the last 2.0.
    const mpr = computeMprTopUp({ dutyPeriodFlownTfp: [4.0, 4.0], calendarDays: 3 });
    expect(mpr).toEqual({ dpm: 0, adpg: 2.0, msm: 2.0, eor: 0, total: 4.0 });
  });

  it('does not apply MSM when duty periods equal calendar days', () => {
    const mpr = computeMprTopUp({ dutyPeriodFlownTfp: [4.0, 4.0], calendarDays: 2 });
    expect(mpr.msm).toBe(0);
  });

  it('adds +4.0 TFP per qualifying EOR overnight', () => {
    const mpr = computeMprTopUp({
      dutyPeriodFlownTfp: [10.0],
      calendarDays: 2,
      eorNights: 1,
    });
    expect(mpr.eor).toBe(4.0);
    expect(mpr.total).toBe(4.0);
  });

  it('pays no top-up when every minimum is already met', () => {
    const mpr = computeMprTopUp({ dutyPeriodFlownTfp: [6.0, 7.0], calendarDays: 2 });
    expect(mpr.total).toBe(0);
  });
});
