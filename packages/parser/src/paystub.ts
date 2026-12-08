/**
 * Make It Rain — paystub parser (Phase 2 contract §3).
 *
 * Reads the "HOURS AND EARNINGS" table (Current period) plus the bottom
 * summary bar (Total Gross / Net Pay) from OCR-shaped paystub text.
 *
 * Layout (Alaska Airlines FA stub, sample Oct 2026):
 *   Description | Rate | Current Hours | Current Earnings | YTD Hours | YTD Earnings
 * Only the Current columns are parsed into lines; YTD is ignored (it
 * mixes multiple step rates — the paystub brief says reconcile on the
 * Current period only). Taxes, deductions and employer benefits are not
 * part of reconciliation and are never parsed as earnings lines.
 *
 * A line row is: description + trailing numbers. Column counts vary:
 *   5 numbers → rate, current hours, current earnings, YTD hours, YTD earnings
 *   4 numbers → current hours, current earnings, YTD hours, YTD earnings (no rate)
 *   2 numbers → current earnings, YTD earnings (amount-only lines, e.g. Airport Parking)
 *   3 numbers → current hours, current earnings, YTD earnings (best-effort)
 * Zero-value lines are kept (they are printed lines); the reconciler
 * treats a $0 stub line as absent. Negative amounts (adjustments /
 * reversals, e.g. "2.0 times Min Pay Rules" YTD -$385.00) parse as
 * negative numbers, never as errors.
 *
 * OCR noise is normalized only inside numeric fields (see numbers.ts).
 */

import { cleanNumber, toCents } from './numbers.js';
import type { ParsedPaystub, PaystubLine } from './types.js';

/** A numeric token as OCR may render it (digits, commas, dots, minus, OCR noise letters). */
const NUM = '(-?[0-9OolI$Ss,.]+)';

const ROW_5 = new RegExp(`^(.+?)\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s*$`);
const ROW_4 = new RegExp(`^(.+?)\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s*$`);
const ROW_3 = new RegExp(`^(.+?)\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s*$`);
const ROW_2 = new RegExp(`^(.+?)\\s+${NUM}\\s+${NUM}\\s*$`);

function cleanDescription(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** Parse one earnings-table row. Returns null when the line is not a row. */
function parseRow(line: string): PaystubLine | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (/^total:/i.test(trimmed)) return null;
  if (/^(description|rate|current|hours|earnings|ytd)\b/i.test(trimmed)) return null;

  let m = trimmed.match(ROW_5);
  if (m) {
    const rate = cleanNumber(m[2]);
    const hours = cleanNumber(m[3]);
    const amount = cleanNumber(m[4]);
    if (rate === null || hours === null || amount === null) return null;
    return { description: cleanDescription(m[1]), rate, hours, amountCents: toCents(amount) };
  }
  m = trimmed.match(ROW_4);
  if (m) {
    const hours = cleanNumber(m[2]);
    const amount = cleanNumber(m[3]);
    if (hours === null || amount === null) return null;
    return { description: cleanDescription(m[1]), rate: null, hours, amountCents: toCents(amount) };
  }
  m = trimmed.match(ROW_3);
  if (m) {
    const hours = cleanNumber(m[2]);
    const amount = cleanNumber(m[3]);
    if (hours === null || amount === null) return null;
    return { description: cleanDescription(m[1]), rate: null, hours, amountCents: toCents(amount) };
  }
  m = trimmed.match(ROW_2);
  if (m) {
    const amount = cleanNumber(m[2]);
    if (amount === null) return null;
    return { description: cleanDescription(m[1]), rate: null, hours: null, amountCents: toCents(amount) };
  }
  return null;
}

export function parsePaystubText(text: string): ParsedPaystub {
  const lines = text.split('\n');

  // Earnings block: from "HOURS AND EARNINGS" to the first "TOTAL:" row.
  // Everything after that (taxes, deductions, employer benefits) is out
  // of scope for reconciliation and is never parsed as earnings lines.
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (start < 0 && /hours and earnings/i.test(lines[i])) start = i;
    else if (start >= 0 && /^\s*total:/i.test(lines[i])) {
      end = i;
      break;
    }
  }
  if (start < 0) {
    throw new Error('Could not read this paystub: "HOURS AND EARNINGS" section not found.');
  }

  const parsedLines: PaystubLine[] = [];
  let totalRowGrossCents: number | null = null;
  for (let i = start + 1; i < end; i++) {
    const row = parseRow(lines[i]);
    if (row) parsedLines.push(row);
  }
  // The earnings TOTAL row (first "TOTAL:" after the block) cross-checks
  // the gross: "TOTAL: <cur hrs> <cur earnings> <ytd hrs> <ytd earnings>".
  if (end < lines.length) {
    const totalMatch = lines[end].match(
      new RegExp(`^\\s*total:\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s*$`, 'i'),
    );
    if (totalMatch) {
      // "TOTAL: <current hours> <current earnings> <YTD hours> <YTD earnings>"
      const gross = cleanNumber(totalMatch[2]);
      if (gross !== null) totalRowGrossCents = toCents(gross);
    }
  }

  // Summary bar: "TOTAL GROSS ... NET PAY" header, then a "Current"
  // row with gross, fed taxable gross, taxes, deductions, net pay.
  let totalGrossCents: number | null = null;
  let totalNetCents: number | null = null;
  const summaryIdx = lines.findIndex((l) => /total gross/i.test(l) && /net pay/i.test(l));
  if (summaryIdx >= 0) {
    for (let i = summaryIdx + 1; i < Math.min(lines.length, summaryIdx + 4); i++) {
      const current = lines[i].match(
        new RegExp(`^\\s*current\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s*$`, 'i'),
      );
      if (current) {
        const gross = cleanNumber(current[1]);
        const net = cleanNumber(current[5]);
        if (gross !== null) totalGrossCents = toCents(gross);
        if (net !== null) totalNetCents = toCents(net);
        break;
      }
    }
  }
  // Fall back to the earnings TOTAL row for the gross when the summary
  // bar did not read.
  if (totalGrossCents === null) totalGrossCents = totalRowGrossCents;

  // Uniform Current-period step rate: the rate shared by the TFP-based
  // lines (Trip Pay, Boarding, Sit, Delay, DPM, sick, vacation). Per-diem
  // ($2.80) and First FA Pay ($4.00) lines carry their own rates, so take
  // the most frequent rate above $10.
  const rateCounts = new Map<number, number>();
  for (const line of parsedLines) {
    if (line.rate !== null && line.rate > 10) {
      rateCounts.set(line.rate, (rateCounts.get(line.rate) ?? 0) + 1);
    }
  }
  let rate: number | null = null;
  let best = 0;
  for (const [value, count] of rateCounts) {
    if (count > best) {
      best = count;
      rate = value;
    }
  }

  return { lines: parsedLines, totalGrossCents, totalNetCents, rate };
}
