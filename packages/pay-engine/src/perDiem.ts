/**
 * Per diem, §22.A of the 2025–2028 CBA.
 *
 * Hourly per-diem allowance for each hour away from domicile, from required
 * check-in to 15 minutes after arrival of the last flight in the sequence.
 * No separate international per diem exists in §22.
 *
 * Rates: $2.75/hr from 2025-03-02; $2.80/hr from 2026-03-02; $2.85/hr from
 * 2027-03-02. The spreadsheet's flat $2.75 understates per diem by $0.05 per
 * TAFB hour from 2026-03-02 onward.
 *
 * NOTE: "TAFB" is not a defined term in CBA §5, and minute-by-minute proration
 * was not verified in CBA text. This engine prices per diem on the TAFB
 * minutes the trip page reports (header start to header end), as the spec does.
 */

import { roundCents } from './money.js';

export function getPerDiemRate(date: string): number {
  if (date < '2026-03-02') return 2.75;
  if (date < '2027-03-02') return 2.8;
  return 2.85;
}

/** Per-diem dollars for a TAFB window, rounded to the cent. */
export function perDiemAmount(tafbMinutes: number, date: string): number {
  if (tafbMinutes < 0) throw new Error('TAFB minutes cannot be negative.');
  return roundCents((tafbMinutes / 60) * getPerDiemRate(date));
}
