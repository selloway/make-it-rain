/**
 * Trip parser tests — the three worked examples from
 * ~/workspace/fa-pay-app/spec.md, parsed from OCR-shaped text and priced
 * with @make-it-rain/pay-engine at the Nov/Dec 2026 Yr-5 rate ($43.78).
 * All three totals must be exact: $662.84 / $1,004.50 / $620.05.
 */
import { describe, expect, it } from 'vitest';
import { calculateTripPay } from '@make-it-rain/pay-engine';
import { parseTripText, parseTripTexts } from '../trip.js';
import {
  TRIP_011397_FORMAT1,
  TRIP_011397_FORMAT2,
  TRIP_002334_FORMAT1,
  TRIP_002334_FORMAT2,
  TRIP_004659_FORMAT2,
  TRIP_004659_FORMAT2_CLEAN,
  TRIP_30030_FORMAT1,
  TRIP_30030_FORMAT1_OCR_NOISE,
  TRIP_30030_FORMAT2,
  TRIP_40033_FORMAT1,
  TRIP_46071_FORMAT2,
  TRIP_37137_FORMAT1,
} from './fixtures.js';

const RATE_NOV_2026 = 43.78; // Yr 5 step rate, effective 2026-03-02

describe('Trip 30030 — Nov 2–3, 2026 (spec worked example)', () => {
  it('parses format 1 to base 10.0, 1 sit, 3 boardings, TAFB 41:17, headline 12.5, no premium', () => {
    const parsed = parseTripText(TRIP_30030_FORMAT1);
    expect(parsed.tripNumber).toBe('30030');
    expect(parsed.tripDate).toBe('2026-11-02');
    expect(parsed.headlineTfp).toBe(12.5);
    expect(parsed.baseTfp).toBe(10.0);
    expect(parsed.sits).toBe(1);
    expect(parsed.sitTfp).toBe(1.0);
    expect(parsed.boardings).toBe(3);
    expect(parsed.boardingTfp).toBe(1.5);
    expect(parsed.tafbMinutes).toBe(41 * 60 + 17);
    expect(parsed.premiumMultiplier).toBe(1);
    expect(parsed.mprTopUpTfp).toBe(0);
    expect(parsed.aPayTfp).toBe(0);
    // ETD +0:25 on AS 408 with an on-time inbound → 25 min ground-delay
    // estimate (Rainmaker actually paid 24 min; the warning says check).
    expect(parsed.groundDelayMinutes).toBe(25);
    // Only warning: the ground-delay estimate.
    expect(parsed.warnings).toHaveLength(1);
    expect(parsed.warnings[0]).toMatch(/Ground delay 0:25, estimated from the delay badge/);
    // Legs: AS 75, AS 355, AS 423 (DH), AS 408.
    expect(parsed.legs.map((l) => l.flight)).toEqual(['AS 75', 'AS 355', 'AS 423', 'AS 408']);
    const dh = parsed.legs.find((l) => l.flight === 'AS 423')!;
    expect(dh.isDeadhead).toBe(true);
    expect(dh.pos).toBe('DH');
    expect(dh.blockMinutes).toBeNull();
    expect(parsed.legs.find((l) => l.flight === 'AS 75')!.blockMinutes).toBe(225);
    // No leg carries a name; the derivation shows the sit math.
    expect(parsed.derivation.join(' ')).toContain('2:28');
    expect(parsed.derivation.join(' ')).toContain('1:48');
  });

  it('prices to $662.84 + estimated ground delay at $43.78', () => {
    const parsed = parseTripText(TRIP_30030_FORMAT1);
    const result = calculateTripPay({ ...parsed, rate: RATE_NOV_2026 });
    // 25 min estimated → 0.3 TFP after round-up = $13.13. Rainmaker
    // paid 24 min = 0.2 TFP = $8.76 (total $671.60 once corrected).
    expect(result.total).toBe(675.97);
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['Base pay']).toBe(437.8);
    expect(byLabel['Sit pay']).toBe(43.78);
    expect(byLabel['Boarding pay']).toBe(65.67);
    expect(byLabel['Per diem']).toBe(115.59);
    expect(byLabel['Delay pay']).toBe(13.13);
  });

  it('parses format 2 to the same figures, with printed per-leg credits', () => {
    const parsed = parseTripText(TRIP_30030_FORMAT2);
    expect(parsed.tripNumber).toBe('30030');
    expect(parsed.baseTfp).toBe(10.0);
    expect(parsed.sits).toBe(1);
    expect(parsed.boardings).toBe(3);
    expect(parsed.tafbMinutes).toBe(41 * 60 + 17);
    expect(parsed.headlineTfp).toBe(12.5);
    expect(parsed.mprTopUpTfp).toBe(0);
    expect(parsed.premiumBaseTfp).toBe(10.0);
    expect(parsed.legs.map((l) => l.creditedTfp)).toEqual([4.0, 1.0, 1.0, 4.0]);
    const result = calculateTripPay({ ...parsed, rate: RATE_NOV_2026 });
    expect(result.total).toBe(662.84);
  });

  it('tolerates OCR noise inside the headline number (l → 1)', () => {
    const parsed = parseTripText(TRIP_30030_FORMAT1_OCR_NOISE);
    expect(parsed.headlineTfp).toBe(12.5);
    expect(parsed.baseTfp).toBe(10.0);
  });
});

describe('Trip 011397 — Nov 23–24, 2026, 2x, declined deadheads (spec)', () => {
  it('parses format 1 to base 11.1, 0 sits, 2 boardings, TAFB 30:24, 2x flag — and warns the premium base cannot be derived', () => {
    const parsed = parseTripText(TRIP_011397_FORMAT1);
    expect(parsed.tripNumber).toBe('011397');
    expect(parsed.tripDate).toBe('2026-11-23');
    expect(parsed.headlineTfp).toBe(12.1);
    expect(parsed.baseTfp).toBe(11.1);
    expect(parsed.sits).toBe(0);
    expect(parsed.boardings).toBe(2);
    expect(parsed.boardingTfp).toBe(1.0);
    expect(parsed.tafbMinutes).toBe(30 * 60 + 24);
    expect(parsed.premiumMultiplier).toBe(2);
    expect(parsed.premiumBaseTfp).toBeUndefined();
    expect(parsed.mprTopUpTfp).toBe(0);
    // Both FDHNN legs are deadheads (no boarding pay) but paid as flown.
    expect(parsed.legs.map((l) => l.flight)).toEqual([
      'FDHNN',
      'AS 60',
      'AS 60',
      'FDHNN',
    ]);
    for (const leg of parsed.legs.filter((l) => l.flight === 'FDHNN')) {
      expect(leg.isDeadhead).toBe(true);
      expect(leg.pos).toBe('DH');
      expect(leg.blockMinutes).toBeNull();
    }
    expect(parsed.warnings.join(' ')).toMatch(/may be a little high/);
    expect(parsed.warnings.join(' ')).toMatch(/Trip Details page/);
  });

  it('derives premiumBase 8.9 from format 2 (DPM top-up 2.2)', () => {
    const parsed = parseTripText(TRIP_011397_FORMAT2);
    expect(parsed.tripNumber).toBe('011397');
    expect(parsed.baseTfp).toBe(11.1);
    expect(parsed.sits).toBe(0);
    expect(parsed.boardings).toBe(2);
    expect(parsed.tafbMinutes).toBe(30 * 60 + 24);
    expect(parsed.headlineTfp).toBe(12.1);
    expect(parsed.mprTopUpTfp).toBe(2.2);
    expect(parsed.premiumBaseTfp).toBe(8.9);
    // Format 2 has no premium flag — multiplier defaults to 1.
    expect(parsed.premiumMultiplier).toBe(1);
    // Per-leg printed credits, incl. the declined deadheads paid as flown.
    expect(parsed.legs.map((l) => l.creditedTfp)).toEqual([1.8, 1.0, 2.1, 4.0]);
    // The "Crews on trip" names never reach the output.
    expect(JSON.stringify(parsed)).not.toContain('Jane Doe');
    expect(JSON.stringify(parsed)).not.toContain('John Smith');
    expect(parsed.derivation.join(' ')).toMatch(/declined deadhead/);
    expect(parsed.derivation.join(' ')).toMatch(/not a surface deadhead/);
    expect(parsed.derivation.join(' ')).toMatch(/paid as flown/);
  });

  it('prices to $1,004.50 at $43.78 once the 2x flag is applied to the format-2 parse', () => {
    const parsed = parseTripText(TRIP_011397_FORMAT2);
    const result = calculateTripPay({ ...parsed, rate: RATE_NOV_2026, premiumMultiplier: 2 });
    expect(result.premiumBaseTfp).toBe(8.9);
    expect(result.total).toBe(1004.5);
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['Base pay']).toBe(485.96);
    expect(byLabel['2x premium']).toBe(389.64);
    expect(byLabel['Per diem']).toBe(85.12);
    expect(byLabel['Boarding pay']).toBe(43.78);
  });

  it('does NOT price to $1,100.82 (the sheet-simple 2x on all 11.1 TFP)', () => {
    const parsed = parseTripText(TRIP_011397_FORMAT2);
    const result = calculateTripPay({ ...parsed, rate: RATE_NOV_2026, premiumMultiplier: 2 });
    expect(result.total).not.toBe(1100.82);
  });
});

describe('Trip 002334 — Dec 6–10, 2026, IROPS over-duty (Rainmaker ground truth)', () => {
  it('reads 2 sits (not 20) from decimal-drop roster OCR — then catches a third the roster missed', () => {
    const parsed = parseTripText(TRIP_002334_FORMAT2);
    expect(parsed.tripNumber).toBe('002334');
    expect(parsed.headlineTfp).toBe(38.1);
    expect(parsed.baseTfp).toBe(31.1);
    // The Trip Summary prints 2.0 sits, but the Dec 8 SEA 2:45 ground
    // is a third sit under §21.T (over 2:00 between flights in one
    // duty period, no domicile exception in the contract). The parser
    // prices the contract-correct 3 and flags the missing one.
    expect(parsed.sits).toBe(3);
    expect(parsed.sitTfp).toBe(3);
    expect(parsed.boardings).toBe(10);
    expect(parsed.boardingTfp).toBe(5);
    expect(parsed.legs.length).toBe(10);
    expect(parsed.mprTopUpTfp).toBe(4);
    expect(parsed.derivation.join(' ')).toMatch(/EOR/);
    expect(parsed.warnings.join(' ')).toMatch(/08 Dec SEA 2:45/);
  });

  it('derives every overnight for a multi-night trip (Trip Details and merged)', () => {
    // 002334 is 5 days with three overnights: Dec 6 ends in ANC, Dec 8
    // in SJC, Dec 9 in EWR. The Scout title joins them ("ANC · SJC ·
    // EWR"), same as a 3-overnight trip like 40200 (AUS · DEN · JNU).
    const f2 = parseTripText(TRIP_002334_FORMAT2);
    expect(f2.layovers).toEqual(['ANC', 'SJC', 'EWR']);
    const merged = parseTripTexts([TRIP_002334_FORMAT1, TRIP_002334_FORMAT2]);
    expect(merged.layovers).toEqual(['ANC', 'SJC', 'EWR']);
  });

  it('prices over-duty: Dec 6 duty 19:17, JNU–ANC 1.8 TFP at 3.0x (§8.F)', () => {
    const parsed = parseTripText(TRIP_002334_FORMAT2);
    expect(parsed.premiumMultiplier).toBe(3);
    expect(parsed.premiumBaseTfp).toBe(1.8);
    const result = calculateTripPay({ ...parsed, rate: 61.44 });
    expect(result.total).toBe(3036.98);
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['3x premium']).toBe(221.18);
  });

  it('prices the JNU wait as stranded, not ground delay, when both pages are uploaded', () => {
    const parsed = parseTripTexts([TRIP_002334_FORMAT1, TRIP_002334_FORMAT2]);
    expect(parsed.strandedMinutes).toBe(546);
    expect(parsed.groundDelayMinutes).toBe(0);
    expect(parsed.strandedSitReductionTfp).toBe(1);
    expect(parsed.sits).toBe(3);
    expect(parsed.premiumMultiplier).toBe(3);
    // Exact premium base comes from Trip Details (1.8), not the Crew
    // Access block-time estimate (1.7) — and the stale estimate warning
    // is dropped from the merged warnings.
    expect(parsed.premiumBaseTfp).toBe(1.8);
    expect(parsed.warnings.join(' ')).not.toMatch(/estimated from block time/);
    // Stranded warning names the station and stays plain.
    expect(parsed.warnings.join(' ')).toMatch(/Stranded 9:06 in JNU/);
    // No warning ever says "roster" — the pages are Crew Access and
    // Trip Details, and Rainmaker is where the check happens.
    expect(parsed.warnings.join(' ')).not.toMatch(/roster/i);
    const result = calculateTripPay({ ...parsed, rate: 61.44 });
    expect(result.total).toBe(3098.42);
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['Stranded pay']).toBe(61.44);
    expect(byLabel['Delay pay']).toBeUndefined();
  });

  it('does NOT double-count the delay when the same Crew Access piece is uploaded twice', () => {
    const parsed = parseTripTexts([
      TRIP_002334_FORMAT1,
      TRIP_002334_FORMAT1,
      TRIP_002334_FORMAT2,
    ]);
    expect(parsed.strandedMinutes).toBe(546);
    expect(parsed.groundDelayMinutes).toBe(0);
    expect(parsed.sits).toBe(3);
    expect(parsed.legs.length).toBe(10);
  });

  it('prices a 2x period and a 3x period as two separate lines (§8.F)', () => {
    // Day 1: 19:17 duty → 3x on JNU–ANC 1.8 TFP (as in 002334).
    // Day 2: 13:15 duty → 2x on GEG–SEA 6.5 TFP only. The 2x legs
    // must NOT be repriced at 3x, and the 3x legs must NOT be
    // repriced at 2x.
    const mixed = `Roster Trip Information Alaska
Trip Id: 009999
Operates: Only on Sun 06Dec2026 Duty Summary Trip Summary
Day Flight Departure-Arrival Start End Block A/C Cnx PNR CR/TFP
Duty start 06:00 Duty: 19:17 Pos: FA
06Dec 065 SEA-KTN 06:52 07:51 01:59 73W 01:00 2.1/2.1A Block: 05:32 Homebase: SEA
06Dec 065 KTN-WRG 08:51 09:45 00:54 73W 00:32 1.0/1.0A Rest: 24:39 Duty Time: 32:32
06Dec 065 WRG-PSG 10:17 10:37 00:20 73W 01:02 1.0/1.0A Subtotal CR/TFP: 6.9/6.9A Block Time: 17:33
06Dec 065 PSG-JNU 11:39 12:17 00:38 73W 10:04 1.0/1.0A Sit Pay: 1.0/1.0 Subtotal CR/TFP: 18.5/18.5A
06Dec 065 JNU-ANC 22:21 00:02 01:41 73W 1.8/1.8A Boarding Pay: 0.0/2.5 Sit Pay: 1.0/1.0
Duty end 00:17 Total CR/TFP: 7.9/10.4 Boarding Pay: 0.0/4.5
Total CR/TFP: 24.0/24.0
Trip Days: 2
TAFB: 37:15
Duty start 06:00 Duty: 13:15
07Dec 065 ANC-SEA 06:52 07:51 01:59 73W 01:00 2.1/2.1A Block: 11:53
07Dec 065 SEA-PDX 08:51 09:45 00:54 73W 00:32 1.0/1.0A Rest: 24:39
07Dec 065 PDX-GEG 10:17 12:17 02:00 73W 00:43 2.0/2.0A Subtotal CR/TFP: 11.6/11.6A
07Dec 065 GEG-SEA 13:00 19:00 06:00 73W 6.5/6.5A
Duty end 19:15 Subtotal CR/TFP: 11.6/11.6A
Sit Pay: 0.0/0.0
Boarding Pay: 0.0/2.0
Total CR/TFP: 11.6/13.6
Created 07Dec2026 15:48 (SEA) by 1055201 1(2)`;
    const parsed = parseTripText(mixed);
    expect(parsed.premiumSegments).toEqual([
      { multiplier: 3, baseTfp: 1.8 },
      { multiplier: 2, baseTfp: 6.5 },
    ]);
    const result = calculateTripPay({ ...parsed, rate: 61.44 });
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['3x premium']).toBe(221.18);
    expect(byLabel['2x premium']).toBe(399.36);
    expect(result.total).toBe(2273.4);
  });
});

describe('Trip 46071 — Dec 6–8, 2026, "Sched. / Pay" totals variant', () => {
  it('reads the totals when the page says Sched. / Pay instead of CR/TFP', () => {
    const parsed = parseTripText(TRIP_46071_FORMAT2);
    expect(parsed.tripNumber).toBe('46071');
    expect(parsed.headlineTfp).toBe(17.9);
    expect(parsed.baseTfp).toBe(14.9);
    expect(parsed.legs.length).toBe(6);
    expect(parsed.mprTopUpTfp).toBe(4);
    expect(parsed.tafbMinutes).toBe(48 * 60 + 24);
    // Dec 8 boarding "00/05" is 0.5 with the decimal dropped — not 5.
    expect(parsed.boardingTfp).toBe(3);
    expect(parsed.boardings).toBe(6);
    // The page prints 0 sits, but the Dec 6 JNU 10:04 ground is a sit
    // under §21.T — same as 002334's missed Dec 8 sit. Price it and flag it.
    expect(parsed.sits).toBe(1);
    expect(parsed.sitTfp).toBe(1);
    expect(parsed.warnings.join(' ')).toMatch(/06 Dec JNU 10:04/);
  });

  it('prices over-duty: Dec 6 duty 19:17, JNU–ANC 1.8 TFP at 3.0x (§8.F)', () => {
    const parsed = parseTripText(TRIP_46071_FORMAT2);
    expect(parsed.premiumMultiplier).toBe(3);
    expect(parsed.premiumBaseTfp).toBe(1.8);
  });

  it('refuses to merge with 002334 — same Dec 6 legs, different trip', () => {
    expect(() => parseTripTexts([TRIP_46071_FORMAT2, TRIP_002334_FORMAT1])).toThrow(
      /different trips \((46071 and 002334|002334 and 46071)\)/,
    );
  });

  it('flags separate trips instead of "could not read" when the Trip Details page is unreadable', () => {
    // Sera's Dec 10 upload: 46071 Trip Details (unreadable totals) +
    // 002334 Crew Access. The totals error must not hide the real
    // problem — the screenshots are for different trips.
    const unreadable46071 = TRIP_46071_FORMAT2.replace(/Total Sched\. \/ Pay:[^\n]*\n/g, '');
    expect(() => parseTripTexts([unreadable46071, TRIP_002334_FORMAT1])).toThrow(
      /different trips \(46071 and 002334\)/,
    );
  });

  it('still surfaces the parse error when the unreadable page is the same trip', () => {
    // Same trip on both sides: the pre-pass must not swallow a real
    // read failure — the totals error is the useful message here.
    const unreadable002334 = TRIP_002334_FORMAT2.replace(/Total CR\/TFP:[^\n]*\n/g, '');
    expect(() => parseTripTexts([unreadable002334, TRIP_002334_FORMAT1])).toThrow(
      /Trip Summary totals not found/,
    );
  });
});

describe('Trip 37137 — Dec 11–12, 2026, jammed leg date range', () => {
  it('parses the leg even when OCR jams day and time ("Dec 1112:12")', () => {
    const parsed = parseTripText(TRIP_37137_FORMAT1);
    expect(parsed.tripNumber).toBe('37137');
    expect(parsed.tripDate).toBe('2026-12-11');
    expect(parsed.headlineTfp).toBe(15.2);
    expect(parsed.legs).toHaveLength(1);
    expect(parsed.legs[0].flight).toBe('AS 626');
    expect(parsed.legs[0].from).toBe('SEA');
    expect(parsed.legs[0].to).toBe('HNL');
    expect(parsed.legs[0].pos).toBe('FD');
    expect(parsed.legs[0].blockMinutes).toBe(395);
    expect(parsed.boardings).toBe(1);
    expect(parsed.baseTfp).toBe(14.7);
    expect(parsed.dutyMinutes).toBe(470); // 5:50 local-clock + 2:00 SEA→HNL time-zone correction = true 7:50 duty
    expect(parsed.tafbMinutes).toBe(2159);
    expect(parsed.tripDays).toBe(2);
  });

  it('derives the layover from the legs so Scout titles HNL, not the trip number', () => {
    const parsed = parseTripText(TRIP_37137_FORMAT1);
    expect(parsed.layovers).toEqual(['HNL']);
  });

  it('prices the same total as before the fix — only the split changes', () => {
    // Headline 15.2 = base 14.7 + boarding 0.5; the total is unchanged,
    // but duty/block/boardings now exist for Scout's per-duty stats.
    const parsed = parseTripText(TRIP_37137_FORMAT1);
    expect(calculateTripPay({ ...parsed, rate: 43.78 }).total).toBe(766.21);
  });
});

describe('Duty time-zone correction — Crew Access local-clock duty', () => {
  it('corrects 002334 Dec 6 duty to Rainmaker 19:17 (SEA→ANC +1:00)', () => {
    // The fixture ends after the Dec 8 ANC→SEA leg, so the total is
    // Dec 6 (19:17, matches Rainmaker DTYHR) + truncated Dec 8 (4:28,
    // ANC→SEA only — the SEA→SJC leg is not in the fixture).
    const parsed = parseTripText(TRIP_002334_FORMAT1);
    expect(parsed.dutyMinutes).toBe(1425);
  });

  it('leaves same-time-zone duty untouched (40033 ANC/FAI)', () => {
    const parsed = parseTripText(TRIP_40033_FORMAT1);
    expect(parsed.dutyMinutes).toBe(645);
  });
});

describe('Trip 004659 — Dec 11–12, 2026, garbled Trip Details OCR', () => {
  it('parses both legs despite dropped route separators, garbled days and colon-less times', () => {
    const parsed = parseTripText(TRIP_004659_FORMAT2);
    expect(parsed.tripNumber).toBe('004659');
    expect(parsed.tripDate).toBe('2026-12-11');
    expect(parsed.legs).toHaveLength(2);
    expect(parsed.legs[0].flight).toContain('1430');
    expect(parsed.legs[0].from).toBe('SEA');
    expect(parsed.legs[0].to).toBe('PVR');
    expect(parsed.legs[0].blockMinutes).toBe(285);
    expect(parsed.legs[0].creditedTfp).toBe(5.6);
    expect(parsed.legs[1].flight).toContain('1506');
    expect(parsed.legs[1].from).toBe('PVR');
    expect(parsed.legs[1].to).toBe('SEA');
    expect(parsed.legs[1].blockMinutes).toBe(318);
    expect(parsed.legs[1].creditedTfp).toBe(5.6);
  });

  it('recovers the corrupt trip subtotal from the leg credits and prices international pay', () => {
    // Trip subtotal OCR'd as "12/12" (1.2) — below the leg-credit sum
    // 11.2, so the base uses the credits. Intl is 11.2 TFP of PVR
    // flying at $1.50 (§21.I).
    const parsed = parseTripText(TRIP_004659_FORMAT2);
    expect(parsed.headlineTfp).toBe(12.2);
    expect(parsed.baseTfp).toBe(11.2);
    expect(parsed.sitTfp).toBe(0);
    expect(parsed.boardingTfp).toBe(1);
    expect(parsed.boardings).toBe(2);
    expect(parsed.intlTfp).toBe(11.2);
    expect(parsed.dutyMinutes).toBe(738); // printed Duty Time 12:18
    expect(parsed.tafbMinutes).toBe(2049); // "TAB: 34:09"
    expect(parsed.tripDays).toBe(2);
    // Layover derived from the duty periods: the Dec 11 duty ends in
    // PVR, so the card title is PVR, not the trip number.
    expect(parsed.layovers).toEqual(['PVR']);
    // Step 4 ($39.66): base 444.19 + boarding 39.66 + per diem 95.62
    // + intl 16.80 = 596.27. The old card showed 579.47 — the $16.80
    // international pay was missing.
    expect(calculateTripPay({ ...parsed, rate: 39.66 }).total).toBe(596.27);
  });
  it('parses the clean 2x-upscale OCR too (TAFB with no colon)', () => {
    // The site's first OCR pass upscales 2x and reads this page cleanly
    // — except "Rest TAFB 34:09" has no colon, which used to throw
    // "TAFB not found" and send the upload to the garbled second pass.
    const parsed = parseTripText(TRIP_004659_FORMAT2_CLEAN);
    expect(parsed.tripNumber).toBe('004659');
    expect(parsed.legs).toHaveLength(2);
    expect(parsed.legs[0].from).toBe('SEA');
    expect(parsed.legs[0].to).toBe('PVR');
    expect(parsed.legs[0].blockMinutes).toBe(285);
    expect(parsed.legs[1].from).toBe('PVR');
    expect(parsed.legs[1].to).toBe('SEA');
    expect(parsed.legs[1].blockMinutes).toBe(318);
    expect(parsed.headlineTfp).toBe(12.2);
    expect(parsed.baseTfp).toBe(11.2);
    expect(parsed.intlTfp).toBe(11.2);
    expect(parsed.dutyMinutes).toBe(738);
    expect(parsed.tafbMinutes).toBe(2049);
    expect(calculateTripPay({ ...parsed, rate: 39.66 }).total).toBe(596.27);
  });
});

describe('Trip 40033 — Dec 16–17, 2026, DH leg (spec)', () => {
  it('parses to 3 boardings (QX 2302 DH excluded), TAFB 26:00', () => {
    const parsed = parseTripText(TRIP_40033_FORMAT1);
    expect(parsed.tripNumber).toBe('40033');
    expect(parsed.tripDate).toBe('2026-12-16');
    expect(parsed.headlineTfp).toBe(12.5);
    expect(parsed.boardings).toBe(3);
    expect(parsed.boardingTfp).toBe(1.5);
    expect(parsed.tafbMinutes).toBe(26 * 60);
    expect(parsed.legs.map((l) => l.flight)).toEqual(['AS 55', 'AS 55', 'QX 2302', 'AS 216']);
    const dh = parsed.legs.find((l) => l.flight === 'QX 2302')!;
    expect(dh.isDeadhead).toBe(true);
    expect(dh.pos).toBe('DH');
    // 2:43 ground before the DH leg is a sit (confirmed by Sera,
    // Dec 8, 2026) — counted, no disclaimer.
    expect(parsed.sits).toBe(1);
    expect(parsed.baseTfp).toBe(10.0);
    expect(parsed.warnings.join(' ')).not.toMatch(/deadhead leg/);
  });

  it('prices to $620.05 at $43.78', () => {
    const parsed = parseTripText(TRIP_40033_FORMAT1);
    const result = calculateTripPay({ ...parsed, rate: RATE_NOV_2026 });
    expect(result.total).toBe(620.05);
    const byLabel = Object.fromEntries(result.lines.map((l) => [l.label, l.amount]));
    expect(byLabel['Base pay']).toBe(437.8);
    expect(byLabel['Sit pay']).toBe(43.78);
    expect(byLabel['Boarding pay']).toBe(65.67);
    expect(byLabel['Per diem']).toBe(72.8);
  });
});

describe('parseTripText errors', () => {
  it('throws a readable error when no trip range is found', () => {
    expect(() => parseTripText('hello world')).toThrow(/doesn.t look like a trip/);
  });

  it('parses with a prompt when the headline CR/TFP is unreadable', () => {
    const parsed = parseTripText('Nov 02 05:45 - Nov 03 23:02 (2d)\nTrip\n30030\n');
    expect(parsed.tripNumber).toBe('30030');
    expect(parsed.headlineTfp).toBe(0);
    expect(parsed.warnings.join(' ')).toMatch(/Could not read the CR\/TFP headline/);
  });
});

describe('Two screenshots, one trip — merge (Dec 8, 2026)', () => {
  it('merges Trip 011397 Crew Access + Trip Details to the verified $1,004.50', () => {
    const parsed = parseTripTexts([TRIP_011397_FORMAT1, TRIP_011397_FORMAT2]);
    expect(parsed.tripNumber).toBe('011397');
    expect(parsed.premiumMultiplier).toBe(2); // flag from Crew Access
    expect(parsed.baseTfp).toBe(11.1); // subtotal from Trip Details
    expect(parsed.mprTopUpTfp).toBe(2.2);
    expect(parsed.premiumBaseTfp).toBe(8.9); // §21.U exclusion, from Trip Details
    expect(parsed.boardings).toBe(2);
    expect(parsed.tafbMinutes).toBe(30 * 60 + 24);
    // The Crew Access premium-base warning is resolved by Trip Details.
    // No warnings remain on the merged parse.
    expect(parsed.warnings.join(' ')).not.toMatch(/may be a little high/);
    expect(parsed.warnings).toHaveLength(0);
    const result = calculateTripPay({ ...parsed, rate: RATE_NOV_2026 });
    expect(result.total).toBe(1004.5);
  });

  it('merges in either upload order', () => {
    const parsed = parseTripTexts([TRIP_011397_FORMAT2, TRIP_011397_FORMAT1]);
    expect(parsed.premiumMultiplier).toBe(2);
    expect(parsed.premiumBaseTfp).toBe(8.9);
    expect(calculateTripPay({ ...parsed, rate: RATE_NOV_2026 }).total).toBe(1004.5);
  });

  it('merges Trip 30030 pair with printed sit and badge delay estimate', () => {
    const parsed = parseTripTexts([TRIP_30030_FORMAT1, TRIP_30030_FORMAT2]);
    expect(parsed.baseTfp).toBe(10.0);
    expect(parsed.sits).toBe(1);
    expect(parsed.boardings).toBe(3);
    expect(parsed.premiumMultiplier).toBe(1);
    expect(parsed.groundDelayMinutes).toBe(25); // carried from Crew Access badges
    expect(calculateTripPay({ ...parsed, rate: RATE_NOV_2026 }).total).toBe(675.97);
  });

  it('rejects screenshots of different trips', () => {
    expect(() => parseTripTexts([TRIP_30030_FORMAT1, TRIP_011397_FORMAT2])).toThrow(
      /different trips/,
    );
  });

  it('single screenshot still parses as before', () => {
    const parsed = parseTripTexts([TRIP_30030_FORMAT1]);
    expect(parsed.baseTfp).toBe(10.0);
  });
});

describe('Two trips uploaded together — error, not a silent pick', () => {
  it('rejects two Crew Access screenshots of different trips', () => {
    expect(() => parseTripTexts([TRIP_30030_FORMAT1, TRIP_011397_FORMAT1])).toThrow(
      /different trips \(30030 and 011397\)/,
    );
  });

  it('rejects two Trip Details pages of different trips', () => {
    expect(() => parseTripTexts([TRIP_30030_FORMAT2, TRIP_011397_FORMAT2])).toThrow(
      /different trips/,
    );
  });
});

describe('Roster screenshot with neighbors peeking in (Dec 8, 2026)', () => {
  it('parses the expanded trip, ignoring FWP above and next trip below', () => {
    const text = `Roster
1057340
Dec 09 08:07 - Dec 12 11:59
FWP Stn
75:52h ANC
${TRIP_40033_FORMAT1}
Dec 19 15:12 - Dec 20 14:59 (2d)
Trip
40339
Pos Stn Layovers
FC ANC SEA
12:01h`;
    const parsed = parseTripText(text);
    expect(parsed.tripNumber).toBe('40033');
    expect(parsed.tripDate).toBe('2026-12-16');
    expect(parsed.headlineTfp).toBe(12.5);
    expect(parsed.boardings).toBe(3);
    expect(parsed.legs.map((l) => l.flight)).toEqual(['AS 55', 'AS 55', 'QX 2302', 'AS 216']);
    expect(calculateTripPay({ ...parsed, rate: RATE_NOV_2026 }).total).toBe(620.05);
  });
});

describe('Real dark-mode OCR, Trip 40033 roster screenshot (Dec 8, 2026)', () => {
  // Verbatim Tesseract output on Sera's screenshot (phone redacted):
  // CR/TFP label lost ("(1225)"), "AS 55" → "ASIES", Pos glued to routes.
  const ocr = `Dec 09 08:07 - Dec 12 11:59
&® FWP Stn Vv
75:52h ANC
Dec 16 04:46 - Dec 17 06:46 (2d)
a Trip Pos Stn Layovers
A
40033 |FB ANC FAI =N
14:11 <>
(1225) 5:03h
DIVES Trade Offers
Start early end early! Just one tiny leg on 2nd day.
Dec 16 05:46 - Dec 16 07:39
&@ AS 55 Pos AC Block Vv
ANC - SCC|FB 73W 1:53h
Dec 16 08:23 - Dec 16 10:12
&@ ASIES Pos AC Block Vv
SCC - ANC|FB 73W 1:49h
Dec 16 12:55 - Dec 16 13:59
iY QX 2302 |Pos AC Vv
ANC - FAI|DH E75
Dec 16 14:14 - Dec 17 04:25
= FAI - Westmark Fairbanks Hotel Vv
14:11h
Dec 17 05:10 - Dec 17 06:31
Ea) AS 216 Pos AC Block Vv
FAI - ANC|FB 73W 1:21h
Dec 19 15:12 - Dec 20 14:59 (2d)
- Trip Pos Stn Layovers
v
40339 |FC ANC SEA 123
12:01h LO)`;

  it('finds the trip, legs, deadhead, and boardings; headline prompts', () => {
    const parsed = parseTripText(ocr);
    expect(parsed.tripNumber).toBe('40033');
    expect(parsed.tripDate).toBe('2026-12-16');
    expect(parsed.boardings).toBe(3);
    expect(parsed.legs.filter((l) => l.isDeadhead)).toHaveLength(1);
    expect(parsed.headlineTfp).toBe(0);
    expect(parsed.warnings.join(' ')).toMatch(/Could not read the CR\/TFP headline/);
  });

  it('recovers a bare headline value before the FAR block time', () => {
    const parsed = parseTripText(ocr.replace('(1225) 5:03h', '12.6 5:03'));
    expect(parsed.headlineTfp).toBe(12.6);
  });
});

describe('Trip Compare fields', () => {
  it('format 1 carries duty minutes, trip days, layovers', () => {
    const p = parseTripText(TRIP_40033_FORMAT1);
    expect(p.tripDays).toBe(2);
    expect(p.layovers).toEqual(['FAI']);
    // Report to last arrival each day (header/layover-end report times).
    expect(p.dutyMinutes).toBe(645); // report-release minus DH
  });
});

describe('ETD badge recovery', () => {
  it('assigns appended badge lines to legs in order', () => {
    const text = `Nov 13 22:50 - Nov 14 20:37 (2d)
Trip Pos Stn Layovers
48054 FC SEA LAS
CR/TFP 11.0 FAR block time 4:40h
Nov 14 02:27 - Nov 14 04:40
AS 704 Pos AC Block
SEA - LAS FC 9CN 2:13h
Nov 14 04:55 - Nov 14 17:01
LAS - The Signature at MGM Grand
12:06h
Nov 14 17:41 - Nov 14 20:22
AS 743 Pos AC Block
LAS - SEA FC 39M 2:41h
ETD: +6:22`;
    const p = parseTripText(text);
    expect(p.groundDelayMinutes).toBe(382);
  });
});
