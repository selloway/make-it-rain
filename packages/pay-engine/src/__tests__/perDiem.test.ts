import { describe, expect, it } from 'vitest';
import { getPerDiemRate, perDiemAmount } from '../perDiem.js';

describe('§22.A per diem', () => {
  it('steps $2.75 → $2.80 on 2026-03-02 and $2.85 on 2027-03-02', () => {
    expect(getPerDiemRate('2025-03-02')).toBe(2.75);
    expect(getPerDiemRate('2026-03-01')).toBe(2.75);
    expect(getPerDiemRate('2026-03-02')).toBe(2.8);
    expect(getPerDiemRate('2027-03-01')).toBe(2.8);
    expect(getPerDiemRate('2027-03-02')).toBe(2.85);
  });

  it('prices the worked-example TAFB windows', () => {
    expect(perDiemAmount(41 * 60 + 17, '2026-11-02')).toBe(115.59); // Trip 30030
    expect(perDiemAmount(30 * 60 + 24, '2026-11-23')).toBe(85.12); // Trip 011397
    expect(perDiemAmount(26 * 60, '2026-12-16')).toBe(72.8); // Trip 40033
  });

  it('uses the flat $2.75 only before 2026-03-02', () => {
    // A 26:00 TAFB in Feb 2026 prices at $2.75; the same window in Nov 2026 at $2.80.
    expect(perDiemAmount(26 * 60, '2026-02-15')).toBe(71.5);
    expect(perDiemAmount(26 * 60, '2026-11-15')).toBe(72.8);
  });
});
