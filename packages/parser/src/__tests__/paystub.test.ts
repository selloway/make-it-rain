/**
 * Paystub parser tests — the October sample stub (pay = September trips).
 * Figures from ~/workspace/research_notes/paystub-format-dec2026/report.md:
 * 14 Current lines, gross $6,733.20, net $3,841.68.
 */
import { describe, expect, it } from 'vitest';
import { parsePaystubText } from '../paystub.js';
import { OCTOBER_PAYSTUB, PAYSTUB_NEGATIVE_MPR } from './fixtures.js';

describe('October sample stub', () => {
  it('parses all 14 Current lines', () => {
    const parsed = parsePaystubText(OCTOBER_PAYSTUB);
    expect(parsed.lines).toHaveLength(14);
    const byDesc = new Map(parsed.lines.map((l) => [l.description, l]));
    expect(byDesc.get('FA - 1.0 Trip Pay ($)')).toMatchObject({
      rate: 43.78,
      hours: 6.0,
      amountCents: 26268,
    });
    expect(byDesc.get('FA - 1.5 Trip Pay ($)')).toMatchObject({
      rate: 65.67,
      hours: 2.1,
      amountCents: 13791,
    });
    expect(byDesc.get('FA - 2.0 Trip Pay ($)')).toMatchObject({
      rate: 87.56,
      hours: 42.0,
      amountCents: 367752,
    });
    expect(byDesc.get('FA - First FA Pay ($)')).toMatchObject({
      rate: 4.0,
      hours: 17.6,
      amountCents: 7040,
    });
    expect(byDesc.get('FA - RON PerDiem (non-taxable)')).toMatchObject({
      rate: 2.8,
      hours: 95.77,
      amountCents: 26816,
    });
    expect(byDesc.get('FA - DAY Per Diem (taxable)')).toMatchObject({
      rate: null,
      hours: 0.0,
      amountCents: 0,
    });
    expect(byDesc.get('FA - Boarding Pay ($)')).toMatchObject({
      rate: 43.78,
      hours: 2.0,
      amountCents: 8756,
    });
    expect(byDesc.get('Sit Pay ($)')).toMatchObject({
      rate: 43.78,
      hours: 1.0,
      amountCents: 4378,
    });
    expect(byDesc.get('FA - Block Delay ($)')).toMatchObject({
      rate: 43.78,
      hours: 0.3,
      amountCents: 1313,
    });
    expect(byDesc.get('FA - Delay Pay ($)')).toMatchObject({
      rate: 43.78,
      hours: 0.8,
      amountCents: 3502,
    });
    expect(byDesc.get('Duty Period Minimum ($)')).toMatchObject({
      rate: 43.78,
      hours: 3.9,
      amountCents: 17074,
    });
    expect(byDesc.get('Off - State Sick (Flight) ($)')).toMatchObject({
      rate: 43.78,
      hours: 15.2,
      amountCents: 66546,
    });
    expect(byDesc.get('Off - Vacation (Flight) ($)')).toMatchObject({
      rate: 43.78,
      hours: 28.0,
      amountCents: 122584,
    });
    // Amount-only line: no rate, no hours.
    expect(byDesc.get('Airport Parking')).toMatchObject({
      rate: null,
      hours: null,
      amountCents: 7500,
    });
  });

  it('sums the Current lines to the stub gross $6,733.20 and net $3,841.68', () => {
    const parsed = parsePaystubText(OCTOBER_PAYSTUB);
    const sum = parsed.lines.reduce((s, l) => s + l.amountCents, 0);
    expect(sum).toBe(673320);
    expect(parsed.totalGrossCents).toBe(673320);
    expect(parsed.totalNetCents).toBe(384168);
  });

  it('reads the uniform Current-period step rate $43.78', () => {
    const parsed = parsePaystubText(OCTOBER_PAYSTUB);
    expect(parsed.rate).toBe(43.78);
  });

  it('never parses tax lines as earnings', () => {
    const parsed = parsePaystubText(OCTOBER_PAYSTUB);
    const descs = parsed.lines.map((l) => l.description);
    expect(descs).not.toContain('Fed Withholding');
    expect(descs).not.toContain('Fed MED/EE');
  });
});

describe('negative MPR adjustments', () => {
  it('parses negative YTD values without error and keeps Current at $0', () => {
    const parsed = parsePaystubText(PAYSTUB_NEGATIVE_MPR);
    expect(parsed.lines).toHaveLength(2);
    // Current amounts are $0; the YTD negatives are not Current money.
    expect(parsed.lines[0].amountCents).toBe(0);
    expect(parsed.lines[1].amountCents).toBe(0);
  });
});

describe('parsePaystubText errors', () => {
  it('throws a readable error when the earnings section is missing', () => {
    expect(() => parsePaystubText('nothing here')).toThrow(/HOURS AND EARNINGS/);
  });
});
