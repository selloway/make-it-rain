/**
 * Make It Rain — parser package types (Phase 2 contract §3).
 *
 * Shapes are binding: the API prices a ParsedTrip with calculateTripPay
 * (rate from the month row) and the web UI renders ParsedTrip /
 * ParsedPaystub / Reconciliation as defined here. Do not invent a
 * different shape.
 */

import type { PayLine, TripInput } from '@make-it-rain/pay-engine';

export interface ParsedLeg {
  /** e.g. "AS 75", "QX 2302", "FDHNN". */
  flight: string;
  from: string;
  to: string;
  /** "HH:MM" as printed. */
  depart: string;
  /** "HH:MM" as printed. */
  arrive: string;
  /** "FA" | "DH" | "FB" | "FC" | "FD" | ... */
  pos: string;
  blockMinutes: number | null;
  /** Pos == "DH" OR segment code contains "DH". */
  isDeadhead: boolean;
  /** Format 2 only: printed per-leg CR/TFP. */
  creditedTfp: number | null;
}

export interface ParsedTrip extends TripInput {
  legs: ParsedLeg[];
  /** Headline CR/TFP as printed. */
  headlineTfp: number;
  /** Derived sit TFP (sits × 1.0). */
  sitTfp: number;
  /** Derived boarding TFP (boardings × 0.5). */
  boardingTfp: number;
  /** Total duty time in minutes, when derivable (Trip Compare). */
  dutyMinutes: number | null;
  /** Calendar days the trip spans, when known. */
  tripDays: number | null;
  /** Layover stations, when printed. */
  layovers: string[];
  /** Human-readable "how we got here" lines, shown for user correction. */
  derivation: string[];
  /** Things the user must check. */
  warnings: string[];
}

export interface PaystubLine {
  description: string;
  rate: number | null;
  hours: number | null;
  amountCents: number;
}

export interface ParsedPaystub {
  lines: PaystubLine[];
  totalGrossCents: number | null;
  totalNetCents: number | null;
  /** Uniform Current-period step rate, if found. */
  rate: number | null;
}

export interface ProjectedMonth {
  bidMonth: string;
  rate: number;
  trips: { tripNumber: string; totalCents: number; lines: PayLine[] }[];
  credits: { label: string; tfp: number }[];
  projectedGrossCents: number;
}

export interface ReconciliationRow {
  label: string;
  /** null = not in projection. */
  projectedCents: number | null;
  /** null = not on stub. */
  stubCents: number | null;
  /** stub − projected (0 when both null). */
  diffCents: number;
  status: 'match' | 'diff' | 'stub-only' | 'projected-only';
  /** Plain language, CBA-cited where relevant. */
  reason: string;
}

export interface Reconciliation {
  rows: ReconciliationRow[];
  projectedGrossCents: number;
  stubGrossCents: number | null;
  /** stub gross − projected gross − explained diffs. */
  residualCents: number | null;
  summary: string;
}
