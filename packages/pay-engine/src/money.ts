/**
 * Money helpers. Every pay line is rounded to the cent, half-up, before it is
 * summed — that is how the three worked examples reproduce exactly.
 */

/** Round dollars to the cent, half-up. Guards against float dust (e.g. 485.958). */
export function roundCents(value: number): number {
  return Math.round((value + 1e-9) * 100) / 100;
}

/** Round TFP to the nearest 0.1 (TFP is credited in tenths). */
export function roundTfp(value: number): number {
  return Math.round((value + 1e-9) * 10) / 10;
}
