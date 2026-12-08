/**
 * Numeric helpers shared by the trip and paystub parsers.
 *
 * OCR-noise rule (contract §3): normalize common misreads (O/0, l/1,
 * $/S) ONLY inside numeric fields, and only when the result parses.
 * Flight numbers and station codes are never rewritten.
 */

/** Round dollars to the cent, half-up. Guards against float dust. */
export function roundCents(value: number): number {
  return Math.round((value + 1e-9) * 100) / 100;
}

/** Round TFP to the nearest 0.1 (TFP is credited in tenths). */
export function roundTfp(value: number): number {
  return Math.round((value + 1e-9) * 10) / 10;
}

/** Dollars → integer cents. */
export function toCents(dollars: number): number {
  return Math.round((dollars + 1e-9) * 100);
}

/** Format integer cents as $X.XX (negative as -$X.XX). */
export function fmtCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}$${(abs / 100).toFixed(2)}`;
}

/**
 * Clean one numeric token: strip thousands commas, then — only if the
 * token does not already parse — repair common OCR misreads (O→0,
 * l/I→1, S/$→5). Returns null when the token is not a number even
 * after repair.
 */
export function cleanNumber(raw: string): number | null {
  const stripped = raw.replace(/,/g, '').trim();
  if (stripped === '' || stripped === '-' || stripped === '.') return null;
  const direct = Number(stripped);
  if (Number.isFinite(direct)) return direct;
  const repaired = stripped
    .replace(/[Oo]/g, '0')
    .replace(/[lI|]/g, '1')
    .replace(/[Ss$]/g, '5');
  const value = Number(repaired);
  return Number.isFinite(value) ? value : null;
}

/** "HH:MM" (with OCR-noise tolerance on the digits) → minutes. */
export function parseClock(value: string): number | null {
  const read = (text: string): number | null => {
    const match = text.match(/(\d{1,2})[:.](\d{2})/);
    if (!match) return null;
    const hours = cleanNumber(match[1]);
    const minutes = cleanNumber(match[2]);
    if (hours === null || minutes === null) return null;
    return hours * 60 + minutes;
  };
  const direct = read(value);
  if (direct !== null) return direct;
  // Fallback: repair common misreads inside this numeric field only.
  return read(value.replace(/[Oo]/g, '0').replace(/[lI|]/g, '1'));
}

/** Minutes → "H:MM" (e.g. 148 → "2:28"). */
export function fmtMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

export const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

export function monthName(monthIndex: number): string {
  return [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ][monthIndex] ?? '';
}

/** Absolute minutes since epoch (UTC) for a month/day/time in `year`. */
export function absoluteMinutes(
  year: number,
  monthIndex: number,
  day: number,
  hhmm: string,
): number | null {
  const clock = parseClock(hhmm);
  if (clock === null) return null;
  const ms = Date.UTC(year, monthIndex, day, 0, 0) + clock * 60_000;
  return Math.floor(ms / 60_000);
}

export function isoDate(year: number, monthIndex: number, day: number): string {
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}
