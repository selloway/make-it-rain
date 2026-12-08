import { describe, expect, it } from 'vitest';
import { getStepRate, stepForDate } from '../payScale.js';

describe('§21.A.1 pay scale', () => {
  it('matches the spreadsheet’s four rates exactly', () => {
    expect(getStepRate(3, '2025-03-15')).toBe(36.25); // Mar–Apr 2025
    expect(getStepRate(4, '2025-07-01')).toBe(38.5); // Jul 2025–Feb 2026
    expect(getStepRate(4, '2026-03-02')).toBe(39.66); // Mar 2026
    expect(getStepRate(5, '2026-06-01')).toBe(43.78); // Jun–Nov 2026
  });

  it('steps up on the raise dates, not before', () => {
    expect(getStepRate(4, '2026-03-01')).toBe(38.5);
    expect(getStepRate(4, '2026-03-02')).toBe(39.66);
    expect(getStepRate(5, '2027-03-01')).toBe(43.78);
    expect(getStepRate(5, '2027-03-02')).toBe(45.09);
  });

  it('covers all 14 steps at each effective date', () => {
    expect(getStepRate(1, '2025-03-02')).toBe(32.0);
    expect(getStepRate(14, '2025-03-02')).toBe(74.25);
    expect(getStepRate(14, '2026-03-02')).toBe(76.48);
    expect(getStepRate(14, '2027-03-02')).toBe(78.77);
  });

  it('rejects invalid years and pre-CBA dates', () => {
    expect(() => getStepRate(0, '2026-01-01')).toThrow();
    expect(() => getStepRate(15, '2026-01-01')).toThrow();
    expect(() => getStepRate(5, '2025-03-01')).toThrow();
  });
});

describe('stepForDate', () => {
  it('advances on the mid-month anniversary date', () => {
    expect(stepForDate(5, '06-15', '2026-12-08', '2026-11-01')).toBe(5);
    expect(stepForDate(5, '06-15', '2026-12-08', '2027-06-14')).toBe(5);
    expect(stepForDate(5, '06-15', '2026-12-08', '2027-06-15')).toBe(6);
    expect(stepForDate(5, '06-15', '2026-12-08', '2026-06-14')).toBe(4);
    expect(stepForDate(5, null, '2026-12-08', '2027-06-15')).toBe(5);
  });
});
