/**
 * Make It Rain — trip screenshot parser (Phase 2 contract §3).
 *
 * Format 1 (app view) is primary: header date range, Trip number, Pos,
 * headline CR/TFP, per-leg times/flights/routes/Pos/block, layover rows.
 * Format 2 (roster PDF text) is detected by "Roster Trip Information" /
 * "Trip Summary" (or "Duty Summary") and parsed instead: it prints
 * per-leg CR/TFP plus per-day duty summaries and a trip summary, so its
 * printed totals win over format-1 derivation.
 *
 * Rules (from ~/workspace/fa-pay-app/spec.md — implemented, not re-derived):
 * - Headline CR/TFP includes sit + boarding TFP.
 *   Base = headline − sit TFP − boarding TFP.
 * - Boardings = working legs only; a leg is a deadhead when Pos == "DH"
 *   or its segment code contains "DH" (FDHNN included). FDHNN is a
 *   DECLINED deadhead ("deadhead not needed"), still paid as flown: its
 *   credited TFP goes into base TFP. Never estimate an FDHNN leg from
 *   hours. Never label it a surface deadhead. The hours estimate
 *   (§21.L 0.75 TFP/hr) is ONLY for a true surface deadhead whose
 *   printed credit is unavailable.
 * - Sits = ground time > 2:00 between flights in a duty period (§21.T).
 * - TAFB = header start to header end.
 * - Premium flag: green digit top-right in format 1 ("2" = 2x); format 2
 *   has no flag — premium multiplier defaults to 1 unless the user sets it.
 * - A-pay: Pos == "FA" per leg; A-pay base = TFP of legs where Pos is FA.
 * - The parser ignores a "Crews on trip" section (names) and any name/ID
 *   text. It returns pay fields only — never names.
 * - OCR noise is normalized only inside numeric fields (see numbers.ts).
 */

import {
  absoluteMinutes,
  cleanNumber,
  fmtMinutes,
  isoDate,
  MONTHS,
  monthName,
  parseClock,
  roundTfp,
} from './numbers.js';
import type { ParsedLeg, ParsedTrip } from './types.js';
import { utcOffsetMinutes } from './timezones.js';

const MONTH_RE = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
/** Any route shape in a Crew Access leg block: dashed (spaces optional
 * around the dash), dotted, spaced, or a bare 6-letter token split
 * 3/3. Mirrors the extraction in parseF1Leg — the two must stay in
 * sync or the mangled-flight fallback drops real legs. */
const HAS_ROUTE_RE =
  /\b[A-Z]{3}\s*-\s*[A-Z]{3}\b|\b[A-Z]{3}\.[A-Z]{3}\b|\b[A-Z]{3} [A-Z]{3}\b|(?:^|\s)[A-Z]{6}(?:\s|$)/;
const TIME_RANGE_RE = new RegExp(
  // Day and time may be jammed by OCR ("Dec 1112:12") — the space
  // between them is optional. Trip 37137, Dec 10, 2026: the jammed
  // leg range matched nothing, so the leg never parsed and Scout lost
  // duty minutes, block time, boardings — and the layover title.
  `${MONTH_RE}\\s+(\\d{1,2})\\s*(\\d{1,2}:\\d{2})\\s*-\\s*${MONTH_RE}\\s+(\\d{1,2})\\s*(\\d{1,2}:\\d{2})`,
  'g',
);

export function parseTripText(rawText: string): ParsedTrip {
  let text = rawText
    .split('\n')
    .filter((l) => !/Trip Pool|activities\)/i.test(l))
    .join('\n');
  // Privacy: never parse names. The roster's "Crews on trip" section is
  // names only — drop it (and anything after it) before parsing.
  const cutAt = text.search(/crews on trip/i);
  const clean = (cutAt >= 0 ? text.slice(0, cutAt) : text).trim();

  if (/roster trip information/i.test(clean) || /trip summary/i.test(clean) || /duty summary/i.test(clean)) {
    return parseFormat2(clean);
  }
  return parseFormat1(clean);
}

// ---------------------------------------------------------------------------
// Shared assembly
// ---------------------------------------------------------------------------

interface TripParts {
  tripNumber: string;
  tripDate: string;
  headlineTfp: number;
  sitTfp: number;
  boardingTfp: number;
  sits: number;
  boardings: number;
  tafbMinutes: number;
  baseTfp: number;
  mprTopUpTfp: number;
  intlTfp?: number;
  premiumMultiplier: 1 | 1.5 | 2 | 2.5 | 3;
  /**
   * Explicit premium base, when derivable. `undefined` means "not
   * derivable from this screenshot" — the engine then defaults to
   * base − MPR top-up (TripInput's type is `number | undefined`, so
   * null is not representable here; the API maps undefined → null
   * when storing a TripRecord).
   */
  premiumBaseTfp: number | undefined;
  /** Per-duty-period premium segments (§8.F). */
  premiumSegments?: { multiplier: 1 | 1.5 | 2 | 2.5 | 3; baseTfp?: number }[];
  aPayTfp: number;
  /** Estimated from ETD badges (format 1); 0 when none qualify. */
  groundDelayMinutes: number;
  /** Stranded minutes from ETD badges (format 1); 0 when none qualify. */
  strandedMinutes: number;
  /** 1.0 TFP per stranding where Sit Pay was already paid (§21.N). */
  strandedSitReductionTfp: number;
  dutyMinutes: number | null;
  tripDays: number | null;
  layovers: string[];
  legs: ParsedLeg[];
  derivation: string[];
  warnings: string[];
}

function assemble(parts: TripParts): ParsedTrip {
  return {
    tripNumber: parts.tripNumber,
    tripDate: parts.tripDate,
    // The rate is NOT printed on a trip screenshot. The caller (API/UI)
    // sets it from the month's rate before pricing with calculateTripPay;
    // 0 fails loud in the engine instead of silently pricing at $0.
    rate: 0,
    baseTfp: parts.baseTfp,
    mprTopUpTfp: parts.mprTopUpTfp,
    sits: parts.sits,
    boardings: parts.boardings,
    tafbMinutes: parts.tafbMinutes,
    premiumMultiplier: parts.premiumMultiplier,
    premiumBaseTfp: parts.premiumBaseTfp,
    premiumSegments: parts.premiumSegments,
    aPayTfp: parts.aPayTfp,
    // International pay (§21.I) was computed by both formats but never
    // copied here, so the engine always saw undefined and priced $0 —
    // every intl trip (46655 BZE, 004659 PVR) was underpaid until this
    // line (Dec 10, 2026).
    intlTfp: parts.intlTfp,
    groundDelayMinutes: parts.groundDelayMinutes,
    strandedMinutes: parts.strandedMinutes,
    strandedSitReductionTfp: parts.strandedSitReductionTfp,
    legs: parts.legs,
    headlineTfp: parts.headlineTfp,
    sitTfp: parts.sitTfp,
    boardingTfp: parts.boardingTfp,
    dutyMinutes: parts.dutyMinutes,
    tripDays: parts.tripDays,
    layovers: parts.layovers,
    derivation: parts.derivation,
    warnings: parts.warnings,
  };
}

/** Year printed anywhere in the text, else the current year. */
function pickYear(text: string): { year: number; assumed: boolean } {
  const match = text.match(/\b(20\d{2})\b/);
  if (match) return { year: Number(match[1]), assumed: false };
  return { year: new Date().getFullYear(), assumed: true };
}

// ---------------------------------------------------------------------------
// Format 1 — app view
// ---------------------------------------------------------------------------

interface F1Block {
  /** Absolute start/end of the segment, when parseable. */
  startAbs: number | null;
  endAbs: number | null;
  startMon: string;
  startDay: number;
  startHhmm: string;
  endHhmm: string;
  body: string;
}

function parseFormat1(text: string): ParsedTrip {
  const derivation: string[] = [];
  const warnings: string[] = [];
  const { year } = pickYear(text);
  // Header date range cut off in screenshot but trip number visible:
  // synthesize range from first/last leg ranges.
  if (/Trip[^0-9]{0,40}?\d{5}/.test(text) && !/\(\d+d\)/.test(text.split('Details')[0])) {
    const legRanges = [...text.matchAll(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\s*\d{1,2}:\d{2} - (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\s*\d{1,2}:\d{2}/g)];
    if (legRanges.length > 1) {
      const first = legRanges[0][0].split(' - ')[0];
      const last = legRanges[legRanges.length - 1][0].split(' - ')[1];
      text = `${first} - ${last} (9d)\n` + text;
    }
  }

  // Header range + leg/layover ranges, in order. The first range is the
  // trip header; every later range starts a leg or layover block.
  const ranges: { match: RegExpExecArray; index: number }[] = [];
  TIME_RANGE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TIME_RANGE_RE.exec(text)) !== null) {
    ranges.push({ match: m, index: m.index });
  }
  if (ranges.length === 0) {
    throw new Error("That doesn't look like a trip screenshot. Try a Crew Access or Trip Details screenshot.");
  }

  // The expanded trip's header block carries "Trip" + its number, and
  // usually CR/TFP. A roster screenshot can show other items above
  // (FWP, another trip) and the next trip's header below — anchor on
  // the expanded trip, not simply the first range on screen. CR/TFP
  // is small gray text and OCR often loses it entirely, so it only
  // breaks ties between trip headers.
  const blockText = (i: number) =>
    text.slice(ranges[i].index, i + 1 < ranges.length ? ranges[i + 1].index : text.length);
  const tripHeaders = ranges
    .map((_, i) => i)
    .filter(
      (i) =>
        /Trip(?!\s*Pool)[^0-9]{0,40}?\d{4,6}/.test(blockText(i)) ||
        // "Trip" label garbled by OCR: CR/TFP plus a bare trip number.
        (/CR\s*\/\s*TFP/i.test(blockText(i)) && /\b\d{5}\b/.test(blockText(i))),
    );
  let headerIdx = tripHeaders.find((i) => /CR\s*\/\s*TFP/i.test(blockText(i)));
  // Duplicate header (crop + full): use the later one with legs after it.
  const dup = tripHeaders.filter((i) => ranges[i].match[0] === ranges[headerIdx ?? tripHeaders[0]]?.match[0]);
  if (dup.length > 1) headerIdx = dup[dup.length - 1];
  if (headerIdx === undefined) headerIdx = tripHeaders[0] ?? 0;

  const header = ranges[headerIdx].match;
  const startMonth = MONTHS[header[1].toLowerCase()];
  const startDay = Number(header[2]);
  const startHhmm = header[3];
  const endMonth = MONTHS[header[4].toLowerCase()];
  const endDay = Number(header[5]);
  const endHhmm = header[6];
  const startAbs = absoluteMinutes(year, startMonth, startDay, startHhmm);
  const endAbs = absoluteMinutes(year, endMonth, endDay, endHhmm);
  if (startAbs === null || endAbs === null || endAbs <= startAbs) {
    throw new Error("Couldn't read the dates on that screenshot. Try a clearer one.");
  }
  const tafbMinutes = endAbs - startAbs;
  derivation.push(
    `Away ${fmtMinutes(tafbMinutes)} — report ${header[1]} ${startDay} ${startHhmm}, release ${header[4]} ${endDay} ${endHhmm}.`,
  );

  // Header block: from the header range to the first leg range.
  const headerEnd = headerIdx + 1 < ranges.length ? ranges[headerIdx + 1].index : text.length;
  const headerText = text.slice(ranges[headerIdx].index, headerEnd);

  const tripMatch =
    headerText.match(/Trip(?!\s*Pool)[^0-9]{0,40}?(\d{4,6})/) ??
    // "Trip" label garbled: a bare 5-digit number in the header block
    // that isn't part of a time or date.
    headerText.match(/(?<![\d:])(\d{5})(?![\d:])/);
  if (!tripMatch) {
    throw new Error(
      "Couldn't find the trip number. If the trip card is small in the image, crop tighter to it and try again.",
    );
  }
  const tripNumber = tripMatch[1];

  const headlineMatch = headerText.match(/CR\s*\/\s*TFP\s*([0-9OolI$Ss,]+\.?[0-9OolI$Ss]*)/i);
  let headlineTfp = headlineMatch ? cleanNumber(headlineMatch[1]) : null;
  if (headlineTfp !== null && headlineTfp > 60) headlineTfp = headlineTfp / 10;
  if (headlineTfp === null || headlineTfp < 2) {
    // CR/TFP label lost to OCR (small gray text): the value still sits
    // just before the FAR block time. Recover it, but flag it — a
    // misread digit here is silent money.
    const bare = headerText.match(/(\d{1,2}\.\d|\d{3})\s+(?:FAR\s+block\s+time\s+)?\d{1,2}:\d{2}\s*h?/i) ??
      headerText.match(/(?<![\d:])(\d{1,2}[.,]\d)(?![\d:])/);
    const garbledAll = [...headerText.matchAll(/([A-Za-z0-9.,]{2,5})\s+(?:block\s+time\s+)?\d{1,2}:\d{2}h/gi)];
    const garbled = garbledAll[garbledAll.length - 1];
    if (!bare && garbled) {
      const repaired = garbled[1].replace(/B/g, '1').replace(/[lI|]/gi, '1').replace(/[Ss]/g, '5').replace(/[Oo]/g, '0').replace(',', '.');
      const v = Number(repaired);
      if (Number.isFinite(v) && v > 0) headlineTfp = roundTfp(v >= 400 ? v / 100 : v >= 40 ? v / 10 : v);
    }
    if (bare) {
      headlineTfp = Number(bare[1].replace(',', '.')) >= 40 ? Number(bare[1].replace(',', '.')) / 10 : Number(bare[1].replace(',', '.'));
    }
  }
  if (headlineTfp === null) {
    headlineTfp = 0;
    warnings.push(
      'Could not read the CR/TFP headline from this screenshot — type the base TFP from the screenshot into the form below (headline minus sit and boarding TFP), or add the Trip Details page.',
    );
  } else {
    derivation.push(`${headlineTfp} TFP printed on the trip (that number already includes sit and boarding pay).`);
  }

  // Header Pos: "FD ANC GEG" — two-letter position + home + layover station.
  const posMatch = headerText.match(/\b([A-Z]{2})\s+([A-Z]{3})\s+[A-Z]{3}\b/);
  const headerPos = posMatch ? posMatch[1] : '';
  const homebase = posMatch ? posMatch[2] : '';

  // Premium flag: a bare digit line (1.5 / 2 / 2.5 / 3) in the header
  // region — the green digit top-right on the app view. The trip number
  // itself is 4–6 digits, so it can never match this pattern.
  let premiumMultiplier: 1 | 1.5 | 2 | 2.5 | 3 = 1;
  for (const line of headerText.split('\n')) {
    const flag =
      line.match(/^\s*(1\.5|2|2\.5|3)\s*x?\s*$/) ??
      // Small green flag OCRs without its dot, trailing the layover
      // durations line: "17:39h 12:59h 15" = 1.5x.
      (() => {
        const m = line.match(/\d{1,2}:\d{2}h(?:\s+\d{1,2}:\d{2}h)*\s+(15|25|2|3|4)\s*$/);
        return m ? [m[0], m[1] === '15' ? '1.5' : m[1] === '25' ? '2.5' : m[1] === '4' ? '2' : m[1]] : null;
      })();
    if (flag) {
      premiumMultiplier = Number(flag[1]) as 1.5 | 2 | 2.5 | 3;
      derivation.push(`This trip pays ${premiumMultiplier}x premium.`);
      break;
    }
  }
  if (premiumMultiplier === 1) {
    derivation.push('No premium on this trip.');
  }

  // Leg / layover blocks after the header. Stop at the next roster
  // item's header row (contains "Stn", no flight leg) — e.g. the next
  // trip peeking in at the bottom of the screenshot.
  const blocks: F1Block[] = [];
  for (let i = headerIdx + 1; i < ranges.length; i++) {
    const r = ranges[i].match;
    const bodyStart = r.index + r[0].length;
    const bodyEnd = i + 1 < ranges.length ? ranges[i + 1].index : text.length;
    const body = text.slice(bodyStart, bodyEnd);
    if (/\bStn\b/.test(body) && !/\b(?:AS|QX|OO|QX|DH|FDHNN)\s*\d/.test(body)) break;
    const sm = MONTHS[r[1].toLowerCase()];
    const sd = Number(r[2]);
    blocks.push({
      startAbs: absoluteMinutes(year, sm, sd, r[3]),
      endAbs: absoluteMinutes(year, MONTHS[r[4].toLowerCase()], Number(r[5]), r[6]),
      startMon: r[1],
      startDay: sd,
      startHhmm: r[3],
      endHhmm: r[6],
      body,
    });
  }

  const legs: ParsedLeg[] = [];
  // Duty periods: consecutive flight legs split by layover blocks.
  // Sits are ground time > 2:00 between flights within one duty period.
  interface TimedLeg {
    leg: ParsedLeg;
    startAbs: number | null;
    endAbs: number | null;
    startMon: string;
    startDay: number;
    /** ETD badge delay in minutes, when printed on the leg. */
    etdMinutes: number | null;
  }
  let dutyLegs: TimedLeg[] = [];
  const dutyGroups: TimedLeg[][] = [];
  const sitNotes: string[] = [];
  let sits = 0;

  const flushDuty = () => {
    if (dutyLegs.length > 0) dutyGroups.push(dutyLegs);
    for (let i = 1; i < dutyLegs.length; i++) {
      const prev = dutyLegs[i - 1];
      const next = dutyLegs[i];
      if (prev.endAbs === null || next.startAbs === null) continue;
      const ground = next.startAbs - prev.endAbs;
      if (ground > 120) {
        sits += 1;
        sitNotes.push(
          `ground ${fmtMinutes(ground)} between ${prev.leg.flight} (arr. ${prev.leg.arrive}) and ${next.leg.flight} (dep. ${next.leg.depart}) on ${next.startMon} ${next.startDay} is over 2:00 — 1 sit (§21.T)`,
        );
      } else {
        sitNotes.push(
          `ground ${fmtMinutes(ground)} between ${prev.leg.flight} and ${next.leg.flight} on ${next.startMon} ${next.startDay} is under 2:00 — no sit`,
        );
      }
    }
    dutyLegs = [];
  };

  const layovers: string[] = [];
  // Report time: first number in the header line (duty start). Later
  // duty periods report at the layover block's end time.
  let dutyStartAbs: number | null = startAbs;
  const groupStarts: (number | null)[] = [];
  for (const block of blocks) {
    const parsed = parseF1Leg(block, headerPos);
    if (!parsed) {
      // No flight code in the block: a layover (hotel) row ends the duty
      // period. The long layover ground time is never a sit.
      const hotel = block.body.match(/\b([A-Z]{3})\s*-\s*[A-Z]/);
      if (hotel) layovers.push(hotel[1]);
      flushDuty();
      dutyStartAbs = block.endAbs;
      continue;
    }
    if (dutyLegs.length === 0) groupStarts.push(dutyStartAbs);
    legs.push(parsed.leg);
    dutyLegs.push(parsed);
  }
  flushDuty();
  // Overlapping pieces repeat legs — dedupe identical ones.
  const seenLegs = new Set<string>();
  for (let i = legs.length - 1; i >= 0; i--) {
    const k = `${legs[i].flight}|${legs[i].depart}|${legs[i].arrive}`;
    if (seenLegs.has(k)) legs.splice(i, 1);
    else seenLegs.add(k);
  }
  // Overlapping scrolled pieces also repeat whole duty groups — the
  // legs above are deduped but dutyGroups still holds the repeats, so
  // sits and ground delay would count twice (Trip 002334: two Crew
  // Access pieces each held the +9:06 ETD, giving 1092 ground-delay
  // mins instead of 546). Drop groups whose legs are all repeats of
  // legs in earlier groups, and drop duplicate legs inside a group.
  // Recompute sits from the surviving groups for the same reason.
  {
    const seenGroupLegs = new Set<string>();
    const keptGroups: typeof dutyGroups = [];
    const keptStarts: (number | null)[] = [];
    dutyGroups.forEach((group, gi) => {
      const keys = group.map((g) => `${g.leg.flight}|${g.leg.depart}|${g.leg.arrive}`);
      const fresh = keys.filter((k) => !seenGroupLegs.has(k));
      keys.forEach((k) => seenGroupLegs.add(k));
      if (fresh.length === 0) return;
      const seenInGroup = new Set<string>();
      keptGroups.push(
        group.filter((g) => {
          const k = `${g.leg.flight}|${g.leg.depart}|${g.leg.arrive}`;
          if (seenInGroup.has(k)) return false;
          seenInGroup.add(k);
          return true;
        }),
      );
      keptStarts.push(groupStarts[gi] ?? null);
    });
    dutyGroups.length = 0;
    dutyGroups.push(...keptGroups);
    groupStarts.length = 0;
    groupStarts.push(...keptStarts);
    sits = 0;
    sitNotes.length = 0;
    for (const group of dutyGroups) {
      for (let i = 1; i < group.length; i++) {
        const prev = group[i - 1];
        const next = group[i];
        if (prev.endAbs === null || next.startAbs === null) continue;
        const ground = next.startAbs - prev.endAbs;
        if (ground > 120) {
          sits += 1;
          sitNotes.push(
            `ground ${fmtMinutes(ground)} between ${prev.leg.flight} (arr. ${prev.leg.arrive}) and ${next.leg.flight} (dep. ${next.leg.depart}) on ${next.startMon} ${next.startDay} is over 2:00 — 1 sit (§21.T)`,
          );
        } else {
          sitNotes.push(
            `ground ${fmtMinutes(ground)} between ${prev.leg.flight} and ${next.leg.flight} on ${next.startMon} ${next.startDay} is under 2:00 — no sit`,
          );
        }
      }
    }
  }
  // Fill stations OCR dropped: a leg departs where the previous arrived,
  // and the trip ends at base.
  legs.forEach((l, i) => {
    if (!l.from && i > 0) l.from = legs[i - 1].to;
    if (!l.to && i === legs.length - 1 && legs[0]?.from) l.to = legs[0].from;
    if (!l.to && i + 1 < legs.length) l.to = legs[i + 1].from;
  });

  // Duty time: report (header/layover-end) to last arrival each period.
  // Local-clock math undercounts duty when a period crosses time zones
  // (SEA→HNL reads 4:35 for a 6:35 leg), so each period is corrected by
  // (offset at the report station − offset at the release station),
  // with deadhead legs corrected the same way — deadhead time counts
  // toward neither duty nor the correction. Unknown stations → no
  // correction for that period, never a partial one.
  let dutyMinutes: number | null = null;
  dutyGroups.forEach((group, gi) => {
    const first = group[0];
    const last = group[group.length - 1];
    const start = groupStarts[gi] ?? first.startAbs;
    if (start === null || last.endAbs === null) return;
    const dhMinutes = group
      .filter((g) => g.leg.isDeadhead && g.startAbs !== null && g.endAbs !== null)
      .reduce((sum, g) => sum + ((g.endAbs as number) - (g.startAbs as number)), 0);
    let tzShift = 0;
    const offFrom = utcOffsetMinutes(first.leg.from, first.startAbs);
    const offTo = utcOffsetMinutes(last.leg.to, last.endAbs);
    if (offFrom !== null && offTo !== null) tzShift += offFrom - offTo;
    for (const g of group) {
      if (!g.leg.isDeadhead) continue;
      const dhFrom = utcOffsetMinutes(g.leg.from, g.startAbs);
      const dhTo = utcOffsetMinutes(g.leg.to, g.endAbs);
      if (dhFrom !== null && dhTo !== null) tzShift -= dhFrom - dhTo;
    }
    dutyMinutes = (dutyMinutes ?? 0) + Math.max(0, last.endAbs + 15 - start - dhMinutes + tzShift);
  });
  // Deadhead-only trip (e.g. surface DH home): no duty period.
  if (legs.length > 0 && legs.every((l) => l.isDeadhead)) dutyMinutes = null;
  const tripDays = Math.floor(endAbs / 1440) - Math.floor(startAbs / 1440) + 1;

  const boardings = legs.filter((l) => !l.isDeadhead).length;
  const boardingTfp = roundTfp(boardings * 0.5);
  const sitTfp = roundTfp(sits * 1.0);
  const baseTfp = headlineTfp > 0 ? roundTfp(headlineTfp - sitTfp - boardingTfp) : 0;

  const working = legs.filter((l) => !l.isDeadhead).map((l) => l.flight);
  const deadheads = legs.filter((l) => l.isDeadhead).map((l) => l.flight);
  derivation.push(
    `${boardings} boarding${boardings === 1 ? '' : 's'} at 0.5 TFP each = ${boardingTfp} TFP` +
      (deadheads.length > 0
        ? `; ${deadheads.join(', ')} ${deadheads.length === 1 ? 'is' : 'are'} deadhead${deadheads.length === 1 ? '' : 's'} — deadheads don't earn boarding pay.`
        : '.'),
  );
  derivation.push(...sitNotes.map((n) => `${n}.`));
  derivation.push(
    headlineTfp > 0
      ? `Base TFP ${baseTfp} — the ${headlineTfp} printed, minus sit and boarding pay.`
      : `Base TFP couldn't be read — check it below.`,
  );
  derivation.push(
    "Crew Access doesn't show guarantee pay, so it's counted as 0. Add Trip Details if the trip paid less than the minimum.",
  );

  // A-pay: Pos == "FA". Per-leg TFP is not printed on the app view, so
  // A-pay is derivable only when the whole trip is in the A position
  // (header Pos FA) — then the A-pay base is the base TFP itself
  // (§21.G: base includes MPR top-ups, excludes sit/boarding TFP).
  let aPayTfp = 0;
  const faLegs = legs.filter((l) => l.pos === 'FA' && !l.isDeadhead);
  if (headerPos === 'FA' && legs.length > 0 && legs.every((l) => l.isDeadhead || l.pos === 'FA')) {
    aPayTfp = baseTfp;
    derivation.push(`A position: extra $4.00 per TFP on ${aPayTfp} TFP.`);
  } else if (faLegs.length > 0) {
    warnings.push(
      `A-position leg${faLegs.length === 1 ? '' : 's'} found (${faLegs.map((l) => l.flight).join(', ')}), but per-leg TFP is not printed on Crew Access — A-pay needs the Trip Details page. A-pay left at $0.`,
    );
  } else {
    derivation.push('Not in the A position, so no A-pay.');
  }

  // Ground over 2:00 before a deadhead leg pays a sit like any other
  // sit (confirmed by Sera, Dec 8, 2026 — Trip 40033's 2:43 before
  // QX 2302). Only pairs inside one duty period count; ground across
  // a layover is not a sit. flushDuty already counts it — no warning.

  // Over-duty premium (§8.F) is computed below from duty times, so the
  // generic premium warning is pushed there, with the exact base when
  // it can be derived.

  // Ground delay estimate from ETD badges (§21.J). Payroll measures
  // ground-time excess over scheduled, not departure delay: a late
  // inbound eats the excess (Trip 011397: ETD +0:10 in, +0:16 out →
  // no delay paid, verified in Rainmaker Dec 8, 2026). Estimate per
  // duty period: first flight's ETD counts in full; a later flight
  // counts ETD minus the inbound leg's ETD. Only excess ≥ :11 counts.
  // This is an estimate — actual in/out times decide (Trip 30030:
  // badge +0:25, Rainmaker paid 24 minutes).
  // Badges the full-page read missed are recovered by a cropped badge
  // pass and appended to the text; assign them to legs in order.
  const timedLegs = dutyGroups.flat();
  if (timedLegs.every((l) => l.etdMinutes === null)) {
    const badges = [...text.matchAll(/ETD[:\s]*\+?(\d{1,2}):(\d{2})/gi)];
    badges.forEach((m, i) => {
      if (timedLegs[i]) timedLegs[i].etdMinutes = Number(m[1]) * 60 + Number(m[2]);
    });
  }

  let groundDelayMinutes = 0;
  let strandedMinutes = 0;
  let strandedSitReductionTfp = 0;
  const strandedStations: string[] = [];
  const delayNotes: string[] = [];
  for (const group of dutyGroups) {
    for (let i = 0; i < group.length; i++) {
      const etd = group[i].etdMinutes;
      if (etd === null || etd === 0) continue;
      const inboundEtd = i > 0 ? (group[i - 1].etdMinutes ?? 0) : 0;
      const excess = etd - inboundEtd;
      const leg = group[i].leg;
      const etdText = `${leg.flight} ETD +${fmtMinutes(etd)}${i > 0 && inboundEtd > 0 ? ` less inbound +${fmtMinutes(inboundEtd)}` : ''} = ${excess} mins excess`;
      if (excess < 11) {
        delayNotes.push(`${etdText} — under the :11 gate, no delay pay (§21.J)`);
        continue;
      }
      // Stranded (§21.N), not ground delay: a delay over 2:00 BETWEEN
      // flights in one duty period, away from base, means the crew was
      // unable to fly the sequence as scheduled. Rainmaker doesn't show
      // stranded until it's requested, but it is owed — 1.0 TFP per 4:00
      // stranded (partial over 2:00 counts as a full 4:00), less 1.0 TFP
      // where Sit Pay was already paid for the same wait. Trip 002334
      // ground truth: JNU +9:06 → 2.0 TFP − 1.0 sit = 1.0 TFP stranded.
      // A delay on the FIRST leg of a duty period (e.g. Trip 48054's
      // LAS–SEA +6:22 after a layover) stays ground delay — whether
      // stranded also applies there is unverified against Rainmaker.
      const groundBefore =
        i > 0 && group[i - 1].endAbs !== null && group[i].startAbs !== null
          ? (group[i].startAbs as number) - (group[i - 1].endAbs as number)
          : 0;
      const sitHere = groundBefore > 120;
      if (i > 0 && excess > 120 && leg.from && homebase && leg.from !== homebase) {
        strandedMinutes += excess;
        if (!strandedStations.includes(leg.from)) strandedStations.push(leg.from);
        if (sitHere) strandedSitReductionTfp += 1;
        delayNotes.push(
          `${etdText} — over 2:00 away from base (${leg.from}), so stranded pay (§21.N), not ground delay${sitHere ? '; minus 1.0 TFP for the sit already paid for this wait' : ''}`,
        );
      } else {
        groundDelayMinutes += excess;
        delayNotes.push(`${etdText} — ground-delay excess (§21.J)`);
        // Ambiguous case, verified against the 2025–2028 CBA Dec 10:
        // §21.J.3.e literally entitles ground delay here, but §21.N's
        // stranding definition ("unable to fly their sequence as
        // scheduled for more than 2:00") literally covers it too, and
        // nothing in the text settles a first-flight-of-duty-period
        // delay after a layover. Priced as ground delay; flag it so the
        // FA checks Rainmaker/payroll instead of trusting the guess.
        if (i === 0 && excess > 120 && leg.from && homebase && leg.from !== homebase) {
          warnings.push(
            `A ${fmtMinutes(excess)} delay on the first flight of a duty period away from base (${leg.from}) is priced here as ground delay (§21.J.3.e), but the contract's stranded-pay definition (§21.N) could cover it too — the text doesn't settle it. Check Rainmaker/payroll before trusting this one.`,
          );
        }
      }
    }
  }
  if (delayNotes.length > 0) {
    derivation.push(`Delay pay estimated from the ETD badges: ${delayNotes.join('; ')}.`);
  }
  if (groundDelayMinutes > 0) {
    warnings.push(
      `Ground delay ${fmtMinutes(groundDelayMinutes)}, estimated from the delay badge — check it against Rainmaker. Delay pay is automatic, no query needed.`,
    );
  }
  if (strandedMinutes > 0) {
    const where = strandedStations.length > 0 ? ` in ${strandedStations.join(' and ')}` : '';
    warnings.push(
      `Stranded ${fmtMinutes(strandedMinutes)}${where} — check it against Rainmaker (GdDly). It pays as "SR"; if it's not there in a day or two, ask for it (Inflight – Other TFP Discrepancies, by the 10th of next month).`,
    );
  }

  // Over-duty premium (§8.F) — universal, not a per-trip override.
  // Any duty period over 12:30 pays 2.0x on the TFP of the flight that
  // caused the exceedance plus all flying into/above 12:30; at/over
  // 16:00 it is 3.0x. Crew Access prints no per-leg credits, so the
  // base here is estimated from block time (rounded to 0.1 TFP) and
  // flagged — Trip Details replaces it with printed credits on merge.
  // Elapsed duty is measured from duty start to each leg's block-out
  // using block time, not local arrival times, so time-zone crossings
  // don't inflate it.
  let overDutyMultiplier: 1 | 1.5 | 2 | 2.5 | 3 = premiumMultiplier;
  let premiumBaseTfp: number | undefined;
  let premiumSegments: { multiplier: 1 | 1.5 | 2 | 2.5 | 3; baseTfp?: number }[] = [];
  {
    const segments: { multiplier: 2 | 3; baseTfp: number }[] = [];
    const odNotes: string[] = [];
    dutyGroups.forEach((group, gi) => {
      const first = group[0];
      const last = group[group.length - 1];
      const start = groupStarts[gi] ?? first.startAbs;
      if (start === null || last.endAbs === null) return;
      const dhMinutes = group
        .filter((g) => g.leg.isDeadhead)
        .reduce((sum, g) => sum + ((g.leg.blockMinutes ?? (g.endAbs !== null && g.startAbs !== null ? g.endAbs - g.startAbs : 0)) ?? 0), 0);
      let elapsed = first.startAbs !== null ? first.startAbs - start : 0;
      let groupDuty = 0;
      let groupBase = 0;
      const qualifyingFlights: string[] = [];
      for (let i = 0; i < group.length; i++) {
        const g = group[i];
        const block = g.leg.blockMinutes ?? (g.endAbs !== null && g.startAbs !== null ? g.endAbs - g.startAbs : 0);
        elapsed += block ?? 0;
        groupDuty = elapsed;
        if (elapsed > 750) { groupBase += (block ?? 0) / 60; qualifyingFlights.push(g.leg.flight); }
        const next = group[i + 1];
        if (next && g.endAbs !== null && next.startAbs !== null) elapsed += next.startAbs - g.endAbs;
      }
      groupDuty = groupDuty + 15 - dhMinutes;
      const mult = groupDuty >= 960 ? 3 : groupDuty > 750 ? 2 : 1;
      if (mult === 1 || groupBase <= 0) return;
      const base = roundTfp(groupBase);
      odNotes.push(
        `Duty ${fmtMinutes(Math.round(groupDuty))}: ${qualifyingFlights.join(', ')} flew into/above 12:30 — ${mult}.0x on ~${base} TFP of block time (§8.F).`,
      );
      // One segment per duty period: a 13-hour duty pays 2x on its legs
      // and a 19-hour duty pays 3x on its legs — never the higher rate
      // on both periods.
      const existing = segments.find((s) => s.multiplier === mult);
      if (existing) existing.baseTfp = roundTfp(existing.baseTfp + base);
      else segments.push({ multiplier: mult, baseTfp: base });
    });
    if (segments.length > 0) {
      premiumSegments = segments;
      overDutyMultiplier = Math.max(...segments.map((s) => s.multiplier), premiumMultiplier) as 1 | 1.5 | 2 | 2.5 | 3;
      premiumBaseTfp = segments.find((s) => s.multiplier === overDutyMultiplier)?.baseTfp;
      derivation.push(`Over-duty premium (§8.F): ${odNotes.join('; ')}`);
      warnings.push(
        `Over-duty premium base (${segments.map((s) => `${s.baseTfp} TFP at ${s.multiplier}x`).join(', ')}) is estimated from block time — Crew Access prints no leg credits. Add the Trip Details page for the exact premium base.`,
      );
    } else if (premiumMultiplier > 1) {
      premiumSegments = [{ multiplier: premiumMultiplier }];
      warnings.push(
        `Heads up: this trip pays ${premiumMultiplier}x, but Crew Access doesn't show exactly which TFP the premium applies to. The total for this trip may be a little high. Add the Trip Details page for the exact number.`,
      );
    }
  }

  // Layovers: the hotel rows name them explicitly, but a screenshot
  // that cuts off below the legs (or a layover row OCR missed) leaves
  // layovers empty — and Trip Scout then falls back to the trip number
  // as the card title. Derive the overnight stations from the duty
  // periods instead: every duty period but the last ends overnight at
  // its last leg's destination; and when the captured flying doesn't
  // cover the whole trip, the crew also overnights at the boundary
  // station (last leg's destination when flying ends early, first
  // leg's origin when flying starts late). Trip 37137 (Dec 10, 2026):
  // one SEA→HNL leg captured of a 2-day trip → HNL.
  {
    const pushLayover = (s: string) => {
      if (s && !layovers.includes(s)) layovers.push(s);
    };
    dutyGroups.forEach((group, gi) => {
      if (gi < dutyGroups.length - 1) {
        const last = group[group.length - 1];
        if (last) pushLayover(last.leg.to);
      }
    });
    if (dutyGroups.length > 0) {
      const firstGroup = dutyGroups[0];
      const lastGroup = dutyGroups[dutyGroups.length - 1];
      const firstStart = firstGroup[0]?.startAbs;
      const lastEnd = lastGroup[lastGroup.length - 1]?.endAbs;
      if (
        firstStart !== null &&
        firstStart !== undefined &&
        Math.floor(firstStart / 1440) > Math.floor(startAbs / 1440)
      ) {
        pushLayover(firstGroup[0].leg.from);
      }
      if (
        lastEnd !== null &&
        lastEnd !== undefined &&
        Math.floor(lastEnd / 1440) < Math.floor(endAbs / 1440)
      ) {
        pushLayover(lastGroup[lastGroup.length - 1].leg.to);
      }
    }
  }

  return assemble({
    tripNumber,
    tripDate: isoDate(year, startMonth, startDay),
    headlineTfp,
    sitTfp,
    boardingTfp,
    sits,
    boardings,
    tafbMinutes,
    baseTfp,
    mprTopUpTfp: 0,
    premiumMultiplier: overDutyMultiplier,
    premiumBaseTfp,
    premiumSegments,
    aPayTfp,
    intlTfp: roundTfp(
      legs
        .filter((l) => !l.isDeadhead && (INTL_STATIONS.has(l.from) || INTL_STATIONS.has(l.to)))
        .reduce((sum, l) => sum + (l.blockMinutes ?? 0) / 60, 0),
    ),
    groundDelayMinutes,
    strandedMinutes,
    strandedSitReductionTfp,
    dutyMinutes,
    tripDays,
    layovers,
    legs,
    derivation,
    warnings,
  });
}

const INTL_STATIONS = new Set([
  'BZE','YVR','YYJ','YYC','YEG','CUN','PVR','SJD','GDL','MEX','LIR','SJO','GUA','SAL','MGA','PTY','NAS','PUJ','SDQ','MBJ','KIN','GCM','AUA','CUR','SXM','ANU','BGI','POS','GEO','NRT','HND','ICN','PEK','PVG','HKG','TPE','SYD','MEL','BNE','AKL','PPT','NAN','KEF','DUB','LHR','CDG','FRA','AMS','MAD','BCN','FCO','ZRH',
]);

/**
 * Parse one format-1 block into a leg plus its absolute times (used for
 * sit derivation; stripped before the leg is returned). Returns null for
 * layover blocks (no flight code). `body` is the text after the block's
 * time-range line.
 */
function parseF1Leg(
  block: F1Block,
  headerPos: string,
): {
  leg: ParsedLeg;
  startAbs: number | null;
  endAbs: number | null;
  startMon: string;
  startDay: number;
  etdMinutes: number | null;
} | null {
  const body = block.body;

  // ETD badge ("ETD: +0:25") — departure delay estimate printed on the
  // leg. OCR puts it at the top of the leg block, after the time range.
  const etdMatch = body.match(/ETD[:\s]*\+?(\d{1,2}):(\d{2})/i);
  const etdMinutes = etdMatch ? Number(etdMatch[1]) * 60 + Number(etdMatch[2]) : null;

  // Airline flight first ("AS 75", "QX 2302"); else a surface/air
  // deadhead segment code ("FDHNN", "DH ..."). Never rewrite these.
  let flight: string | null = null;
  const airline = body.match(/\b(AS|QX)\s+(\d{1,4})\b/);
  if (airline) {
    flight = `${airline[1]} ${airline[2]}`;
  } else {
    const dh = body.match(/\b(FDHNN|FDH[A-Z]*|DH[A-Z]{2,})\b/);
    if (dh) flight = dh[1];
  }
  if (!flight) {
    // Flight code mangled by OCR (e.g. "AS 55" → "ASIES") but the block
    // still shows a route and a Pos column: it is a flight leg, and
    // boardings/sits depend on counting it. The route test must match
    // the same shapes as the extraction below — a single separator
    // char ("[-.\\s]?") misses "SCC - ANC" (space-dash-space) and
    // silently drops the leg (trip 40033, Dec 10, 2026).
    if (HAS_ROUTE_RE.test(body) && /\bPos\b/.test(body)) {
      const prefix = body.match(/\b(AS|QX)[A-Z]{2,}\b/);
      flight = prefix ? `${prefix[1]} (unread)` : 'Flight (unread)';
    } else {
      return null;
    }
  }

  // Route: dash, dot, space, or nothing — OCR drops the separator
  // ("SEA-PVR", "PVR.SEA", "SEA PVR", "SEAPVR"). A missing route is
  // what zeroed the international pay on trip 004659's Crew Access
  // card (Dec 10, 2026), so the dashed form is tried first and the
  // bare forms only as fallbacks.
  const route =
    body.match(/\b([A-Z]{3})\s*-\s*([A-Z]{3})\b/) ??
    body.match(/\b([A-Z]{3})\.([A-Z]{3})\b/) ??
    body.match(/\b([A-Z]{3})\s([A-Z]{3})\b/) ??
    body.match(/(?:^|\s)([A-Z]{3})([A-Z]{3})(?:\s|$)/);
  const from = route ? route[1] : '';
  const to = route ? route[2] : '';

  // Pos: first two-letter uppercase token after "Pos", skipping the "AC"
  // (aircraft) column label. E.g. "Pos AC Block / FD 8CN 3:45h" → FD;
  // "Pos AC Pnr / DH 39M AWAPMC" → DH; "Pos AC / DH E75" → DH.
  let pos = '';
  const posIdx = body.search(/\bPos\b/);
  if (posIdx >= 0) {
    const after = body.slice(posIdx).split(/\s+/);
    for (const token of after.slice(1)) {
      if (/^[A-Z]{2}$/.test(token) && token !== 'AC') {
        pos = token;
        break;
      }
      if (/^\d/.test(token)) break;
    }
  }
  if (!pos) {
    // OCR glues the position to the route ("ANC - FAI|DH E75",
    // "SCC|FB 73W"). A standalone FA/FB/FC/FD/DH token is the Pos.
    const glued = body.match(/(?:^|[\s|])(FA|FB|FC|FD|DH)(?=[\s|]|$)/);
    if (glued) pos = glued[1];
  }
  // Block time: the H:MMh token, only when the block shows the "Block"
  // column. FDHNN "0d 1:41h" is a segment duration, not block time;
  // deadhead legs carry no block time.
  let blockMinutes: number | null = null;
  if (/\bBlock\b/.test(body)) {
    const blockMatch = body.match(/(\d{1,2}):(\d{2})\s*h/);
    if (blockMatch) {
      const mins = parseClock(`${blockMatch[1]}:${blockMatch[2]}`);
      blockMinutes = mins;
    }
  }

  const isDeadhead = pos === 'DH' || flight.includes('DH');
  // An FDHNN leg prints no Pos; the segment code itself says deadhead,
  // so the leg's Pos is DH. A working leg with no Pos printed falls back
  // to the header Pos.
  if (isDeadhead) {
    pos = 'DH';
  } else if (!pos) {
    pos = headerPos;
  }

  return {
    leg: {
      flight,
      from,
      to,
      depart: block.startHhmm,
      arrive: block.endHhmm,
      pos,
      blockMinutes,
      isDeadhead,
      creditedTfp: null,
    },
    startAbs: block.startAbs,
    endAbs: block.endAbs,
    startMon: block.startMon,
    startDay: block.startDay,
    etdMinutes,
  };
}

// ---------------------------------------------------------------------------
// Format 2 — roster PDF text
// ---------------------------------------------------------------------------

interface F2Leg extends ParsedLeg {
  dayKey: string;
  startAbs: number | null;
  /** Printed Cnx: ground time after this leg, before the next flight. */
  groundMinutes: number | null;
  /** Duty-period index, from the order of "Duty start" lines. */
  dutyIdx: number;
}

function parseFormat2(text: string): ParsedTrip {
  const derivation: string[] = [];
  const warnings: string[] = [];
  const { year } = pickYear(text);
  // Header date range cut off in screenshot but trip number visible:
  // synthesize range from first/last leg ranges.
  if (/Trip[^0-9]{0,40}?\d{5}/.test(text) && !/\(\d+d\)/.test(text.split('Details')[0])) {
    const legRanges = [...text.matchAll(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\s*\d{1,2}:\d{2} - (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\s*\d{1,2}:\d{2}/g)];
    if (legRanges.length > 1) {
      const first = legRanges[0][0].split(' - ')[0];
      const last = legRanges[legRanges.length - 1][0].split(' - ')[1];
      text = `${first} - ${last} (9d)\n` + text;
    }
  }

  const tripMatch = text.match(/Trip\s*\w{0,3}:\s*[a-z]?(\d{4,6})/i);
  if (!tripMatch) {
    throw new Error('Could not read this Trip Details page: trip number not found.');
  }
  const tripNumber = tripMatch[1];

  // Trip date from the "Operates: Only on Mon 02Nov2026" line.
  let tripDate = '';
  const opMatch = text.match(/(\d{2})(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(20\d{2})/);
  if (opMatch) {
    tripDate = isoDate(Number(opMatch[3]), MONTHS[opMatch[2].toLowerCase()], Number(opMatch[1]));
  }

  const posMatch = text.match(/Pos:\s*([A-Z]{2})\b/);
  const tripPos = posMatch ? posMatch[1] : '';

  // Leg rows: "02Nov 075 ANC-SEA 06:35 11:20 03:45 8CN* 01:48 4.0 / 4.0"
  // or "23Nov FDHNN ANC-JNU 11:07 12:48 - - 1.8 / 1.8" or
  // "03Nov DH 423 GEG-SEA 16:40 17:55 - 39M* 02:28 AWAPMC 1.0 / 1.0".
  // Phone screenshots of this dense table garble all three anchors, so
  // each is read tolerantly (trip 004659, Dec 10, 2026 — OCR read the
  // rows as "1Dec 1430 SEAPVR 1035 1720 oads 3m 56/56" and
  // "ec 1506 PVR.SEA 1 1929 0518 9CE 56/56"):
  // - route: dash, dot, space, or nothing ("SEA-PVR", "PVR.SEA",
  //   "SEAPVR"); a spaced pair ("SEA PVR") is two adjacent codes.
  // - day: 1–2 digits, and when the token is unreadable ("ec") the day
  //   is recovered from the Operates date + "Duty start" lines — each
  //   starts a new duty day, the first on the Operates date.
  // - times: "H:MM" or bare "HHMM" ("1929" → "19:29"); a mangled
  //   depart ("16:11" → "1") is lost, so on badly garbled rows the
  //   depart/arrive may be wrong — the pay fields (route, block,
  //   credit) still read, and nothing prices off the clock times.
  const toClock = (t: string): string | null => {
    if (/^\d{1,2}:\d{2}$/.test(t)) return t;
    const m = t.match(/^(\d{1,2})(\d{2})$/);
    if (m && Number(m[1]) < 24 && Number(m[2]) < 60) return `${m[1]}:${m[2]}`;
    return null;
  };
  const routeOf = (t: string): [string, string] | null => {
    // A separator is required — a bare 5-letter token like "FDHNN"
    // must not split into a route ("FDH"/"NN"). Only the concatenated
    // form is separator-less, and it is exactly 6 letters ("SEAPVR").
    const m =
      t.match(/^([A-Z]{2,3})-([A-Z]{2,3})$/) ??
      t.match(/^([A-Z]{2,3})\.([A-Z]{2,3})$/) ??
      t.match(/^([A-Z]{3})([A-Z]{3})$/);
    return m ? [m[1], m[2]] : null;
  };
  const legs: F2Leg[] = [];
  let dutyIdx = 0;
  let currentDay: { monthIdx: number; day: number } | null = null;
  if (tripDate) {
    const [, mo, d] = tripDate.split('-').map(Number);
    currentDay = { monthIdx: mo - 1, day: d };
  }
  let dutyStartCount = 0;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (/Duty start\s+\d{1,2}:?\d{2}/.test(line)) {
      dutyStartCount += 1;
      dutyIdx += 1;
      if (dutyStartCount > 1 && currentDay) {
        const d = new Date(Date.UTC(year, currentDay.monthIdx, currentDay.day + 1));
        currentDay = { monthIdx: d.getUTCMonth(), day: d.getUTCDate() };
      }
    }
    const dayMatch = line.match(/^(\d{1,2})(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/);
    let legMonthIdx: number | null = null;
    let legDay: number | null = null;
    if (dayMatch) {
      legMonthIdx = MONTHS[dayMatch[2].toLowerCase()];
      legDay = Number(dayMatch[1]);
      currentDay = { monthIdx: legMonthIdx, day: legDay };
    } else if (currentDay) {
      legMonthIdx = currentDay.monthIdx;
      legDay = currentDay.day;
    }
    if (legMonthIdx === null || legDay === null) continue;
    const tokens = line.split(/\s+/);
    let routeIdx = tokens.findIndex((t) => routeOf(t) !== null);
    let routeEnd = routeIdx + 1;
    let from = '';
    let to = '';
    if (routeIdx >= 0) {
      [from, to] = routeOf(tokens[routeIdx])!;
    } else {
      // Spaced pair: "SEA PVR".
      for (let i = 0; i + 1 < tokens.length; i++) {
        if (/^[A-Z]{3}$/.test(tokens[i]) && /^[A-Z]{3}$/.test(tokens[i + 1])) {
          routeIdx = i;
          routeEnd = i + 2;
          from = tokens[i];
          to = tokens[i + 1];
          break;
        }
      }
    }
    if (routeIdx < 0) continue;
    const flightTokens = tokens
      .slice(dayMatch ? 1 : 0, routeIdx)
      .filter((t) => /^(AS|QX|DH|FDH)?\d{1,4}$/i.test(t) || /^(AS|QX|DH|FDH)/i.test(t));
    if (flightTokens.length === 0) continue;
    const flight = flightTokens.join(' ');
    if (!/^(AS|QX|\d|DH|FDH)/.test(flight)) continue;
    const after = tokens.slice(routeEnd);
    // Clock tokens in order: depart, arrive, then block, then Cnx
    // ground. Bare "HHMM" counts (OCR drops colons); each is
    // normalized to "HH:MM" so the clock math works.
    const clocks = after
      .map((t) => toClock(t))
      .map((clock, i) => ({ clock, i }))
      .filter((c): c is { clock: string; i: number } => c.clock !== null);
    if (clocks.length < 2) continue;
    const [depart, arrive] = [clocks[0].clock, clocks[1].clock];
    // CR/TFP pair is the trailing "X / Y".
    const pairMatch = line.match(/([\d.,]+)\s*\/\s*([\d.,]+)/);
    if (!pairMatch) continue;
    let creditedTfp = cleanNumber(pairMatch[2]); if (creditedTfp !== null && creditedTfp >= 10) creditedTfp = creditedTfp / 10;
    if (creditedTfp === null) continue;
    // Block is the first H:MM token after the end time; "Cnx" (the
    // ground time after this leg) is the second. "Cnx" is printed in
    // local time at the station, so it is the only timezone-safe way
    // to accumulate duty elapsed — local clock times undercount
    // eastbound duty by the time-zone shift.
    let blockMinutes: number | null = null;
    let groundMinutes: number | null = null;
    if (clocks.length > 2) blockMinutes = parseClock(clocks[2].clock);
    if (clocks.length > 3) groundMinutes = parseClock(clocks[3].clock);
    const isDeadhead = flight.includes('DH');
    const dayKey = `${String(legDay).padStart(2, '0')}${monthName(legMonthIdx)}`;
    legs.push({
      flight,
      from,
      to,
      depart,
      arrive,
      pos: isDeadhead ? 'DH' : tripPos,
      blockMinutes,
      isDeadhead,
      creditedTfp,
      dayKey,
      groundMinutes,
      dutyIdx,
      startAbs: absoluteMinutes(
        year,
        legMonthIdx,
        legDay,
        depart,
      ),
    });
    if (!tripDate) {
      tripDate = isoDate(year, legMonthIdx, legDay);
    }
  }
  // Fill stations OCR truncated (e.g. SEA-SC for SEA-SJC): a leg departs
  // where the previous arrived, and arrives where the next departs.
  legs.forEach((l, i) => {
    if (l.from.length < 3 && i > 0) l.from = legs[i - 1].to;
    if (l.to.length < 3 && i + 1 < legs.length) l.to = legs[i + 1].from;
  });
  if (legs.length === 0) {
    throw new Error('Could not read this Trip Details page: no flight rows found.');
  }
  if (!tripDate) tripDate = isoDate(year, 0, 1);

  // Trip Summary totals. Several "Subtotal/Sit/Boarding/Total CR/TFP"
  // pairs appear (one per duty day + the trip). Trip values are sums of
  // the day values, all non-negative, so the trip value is the largest.
  // Some Trip Details pages label the same totals "Sched. / Pay"
  // instead of "CR/TFP" (Trip 46071, Dec 10, 2026) — accept both.
  const pickTripValue = (labels: string[], second: boolean): number | null => {
    const values: number[] = [];
    for (const label of labels) {
      const re = new RegExp(`${label}:?\\s*([\\d.,]+)\\s*/\\s*([\\d.,]+)`, 'g');
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        const tok = second ? m[2] : m[1];
        let v = cleanNumber(tok);
        // Decimal-drop OCR: "149" is 14.9, and a leading-zero token
        // like "05" is 0.5 — a true 5.0 never OCRs with a leading zero.
        if (v !== null && !tok.includes('.') && !tok.includes(',')) {
          if (/^0\d$/.test(tok)) v = Number(`0.${tok[1]}`);
          else if (v >= 10) v = v / 10;
        }
        if (v !== null) values.push(v);
      }
    }
    if (values.length === 0) return null;
    return Math.max(...values);
  };
  const allValues = (label: string, second: boolean): number[] => {
    const re = new RegExp(`${label}:?\\s*([\\d.,]+)\\s*/\\s*([\\d.,]+)`, 'g');
    const values: number[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const tok = second ? m[2] : m[1];
      let v = cleanNumber(tok);
      if (v !== null && !tok.includes('.') && !tok.includes(',') && v >= 10) v = v / 10;
      if (v !== null) values.push(v);
    }
    return values;
  };
  let subtotalTfp = pickTripValue(['Subtotal CR/TFP', 'Subtotal Sched. / Pay'], false);
  const legCredits = roundTfp(legs.reduce((sum, l) => sum + (l.creditedTfp ?? 0), 0));
  if (subtotalTfp === null || Math.abs(subtotalTfp - legCredits) > 3) {
    subtotalTfp = pickTripValue(['Subtotal CR/TFP', 'Subtotal Sched. / Pay'], true);
  }
  // The printed subtotal can never be below the sum of the printed leg
  // credits (MPR top-ups only add). When OCR corrupts the trip subtotal
  // low ("11.2" -> "12" -> 1.2 on trip 004659), trust the leg credits.
  if (subtotalTfp !== null && subtotalTfp < legCredits) {
    subtotalTfp = legCredits;
  }
  const boardingTfp = pickTripValue(['Boarding Pay'], true) ?? 0;
  let headlineTfp = pickTripValue(['Total CR/TFP', 'Total Sched. / Pay'], true);
  // Sit Pay is printed per duty day AND as a trip total, and OCR often
  // drops its decimal (2.0 -> 20). Reconcile from the trip totals instead:
  // sit = total - subtotal - boarding. Prefer it when it is sensible.
  const pickedSit = pickTripValue(['Sit Pay'], false) ?? 0;
  const reconciledSit = subtotalTfp !== null && headlineTfp !== null
    ? roundTfp(headlineTfp - subtotalTfp - boardingTfp) : null;
  let sitTfp = reconciledSit !== null && reconciledSit >= 0 && reconciledSit <= 10 ? reconciledSit : pickedSit;

  if (subtotalTfp !== null && headlineTfp !== null && Math.abs(subtotalTfp + sitTfp + boardingTfp - headlineTfp) > 0.05) {
    headlineTfp = roundTfp(subtotalTfp + sitTfp + boardingTfp);
  }
  const tafbMatch = text.match(/TAF?B:?\s*(\d{1,3}):(\d{2})/);
  const tafbMinutes =
    tafbMatch !== null ? Number(tafbMatch[1]) * 60 + Number(tafbMatch[2]) : null;
  if (tafbMinutes === null) {
    throw new Error('Could not read this Trip Details page: TAFB not found in the Trip Summary.');
  }

  if (subtotalTfp === null || headlineTfp === null) {
    throw new Error('Could not read this Trip Details page: Trip Summary totals not found.');
  }
  const baseTfp = roundTfp(subtotalTfp);

  // Consistency check: headline = subtotal + sit + boarding.
  const check = roundTfp(subtotalTfp + sitTfp + boardingTfp);
  if (Math.abs(check - headlineTfp) > 0.05) {
    warnings.push(
      `The Trip Summary totals don't add up (subtotal ${subtotalTfp} + sit ${sitTfp} + boarding ${boardingTfp} = ${check}, but Total CR/TFP prints ${headlineTfp}) — check the Trip Summary figures.`,
    );
  }

  // MPR top-up: the subtotal exceeds the sum of the printed leg credits
  // exactly by the DPM top-up (e.g. 011397 day 1: subtotal 4.0, leg
  // credit 1.8 → top-up 2.2). Premium never prices it (§21.U).
  const legCreditSum = roundTfp(legs.reduce((s, l) => s + (l.creditedTfp ?? 0), 0));
  let mprTopUpTfp = roundTfp(Math.max(0, subtotalTfp - legCreditSum));
  if (mprTopUpTfp === 0) {
    // Per-duty-day guarantee: day subtotals (excluding trip total)
    // vs that day's leg credits.
    const days = [...new Set(legs.map((l) => l.dayKey))];
    mprTopUpTfp = roundTfp(days.reduce((sum, day) => {
      const credits = legs.filter((l) => l.dayKey === day).reduce((a, l) => a + (l.creditedTfp ?? 0), 0);
      return sum + Math.max(0, 4 - credits);
    }, 0));
    if (mprTopUpTfp > subtotalTfp) mprTopUpTfp = 0;
  }
  const premiumBaseTfp = roundTfp(baseTfp - mprTopUpTfp);

  // Over-duty premium (§8.F) — universal, from the printed duty
  // summaries and leg credits. A duty period over 12:30 pays 2.0x on
  // the TFP of the flight that caused the exceedance plus all flying
  // into/above 12:30; at/over 16:00 it is 3.0x. Trip 002334 ground
  // truth (Rainmaker, Dec 10, 2026): Dec 6 duty 19:17, JNU–ANC 1.8 TFP
  // at 3.0x (Trp30 1.80). Local-time elapsed is used; time-zone
  // crossings can shift it by an hour, so this is flagged when the
  // duty is within an hour of a threshold.
  // One premium segment per duty period (§8.F): a period over 12:30
  // pays 2.0x on its qualifying legs, at/over 16:00 it pays 3.0x on
  // its qualifying legs. Segments never merge across periods — a trip
  // with one 13-hour duty and one 19-hour duty pays 2x on the first
  // period's legs and 3x on the second's.
  const overDutySegments: { multiplier: 2 | 3; baseTfp: number }[] = [];
  {
    const dutyStarts = [...text.matchAll(/Duty start\s+(\d{1,2}):?(\d{2})/g)].map((m) => parseClock(`${m[1]}:${m[2]}`));
    const dutyDurations = [...text.matchAll(/\bDuty[:\s]+(\d{1,2}):(\d{2})\b/g)].map((m) => Number(m[1]) * 60 + Number(m[2]));
    const dayKeys = [...new Set(legs.map((l) => l.dayKey))];
    dayKeys.forEach((day, i) => {
      const ds = dutyStarts[i];
      const dur = dutyDurations[i];
      if (ds === null || ds === undefined || dur === undefined) return;
      const group = legs.filter((l) => l.dayKey === day);
      const first = group[0];
      if (!first?.startAbs || first.depart === null) return;
      const firstDepart = parseClock(first.depart);
      if (firstDepart === null) return;
      const mult = dur >= 960 ? 3 : dur > 750 ? 2 : 1;
      if (mult === 1) return;
      // Elapsed duty at each leg's block-out, accumulated from block
      // times plus the printed Cnx ground times — timezone-safe, unlike
      // local clock differences (an eastbound leg's local elapsed
      // undercounts by the time-zone shift).
      let elapsed = firstDepart - ds;
      const qualifying: typeof group = [];
      group.forEach((leg, li) => {
        elapsed += leg.blockMinutes ?? 0;
        if (elapsed > 750) qualifying.push(leg);
        if (li + 1 < group.length) {
          const next = group[li + 1];
          elapsed +=
            leg.groundMinutes ??
            (leg.startAbs !== null && next.startAbs !== null
              ? next.startAbs - (leg.startAbs + (leg.blockMinutes ?? 0))
              : 0);
        }
      });
      const base = roundTfp(qualifying.reduce((s, l) => s + (l.creditedTfp ?? 0), 0));
      if (base <= 0) return;
      derivation.push(
        `Over-duty premium (§8.F): duty ${fmtMinutes(dur)} on ${day} — ${qualifying.map((l) => `${l.flight} ${l.from}–${l.to}`).join(', ')} flew into/above 12:30, ${base} TFP at ${mult}.0x.`,
      );
      const existing = overDutySegments.find((s) => s.multiplier === mult);
      if (existing) existing.baseTfp = roundTfp(existing.baseTfp + base);
      else overDutySegments.push({ multiplier: mult, baseTfp: base });
    });
  }
  const overDutyMultiplier: 1 | 2 | 3 =
    overDutySegments.length > 0
      ? (Math.max(...overDutySegments.map((s) => s.multiplier)) as 1 | 2 | 3)
      : 1;
  const finalPremiumBaseTfp =
    overDutySegments.length > 0
      ? (overDutySegments.find((s) => s.multiplier === overDutyMultiplier)?.baseTfp ?? premiumBaseTfp)
      : premiumBaseTfp;
  const finalPremiumMultiplier = overDutyMultiplier;

  const boardings = legs.filter((l) => !l.isDeadhead).length;
  warnings.push(
    "Trip Details doesn't show premium. If this trip pays 1.5x or more, add the Crew Access screenshot too — that's where the premium flag is.",
  );
  // Contract check (§21.T): a sit is owed for scheduled or actual
  // ground over 2:00 between flights in the same duty period — whether
  // or not the Trip Summary prints it. Trip 002334 ground truth: the
  // roster prints 2.0 sits but the Dec 8 SEA 2:45 ground is a third sit
  // the summary missed, with no domicile exception anywhere in the
  // contract. Runs after the totals reconcile, so the printed headline
  // stays as printed. When the ground times show more sits than
  // printed, price the contract-correct number and flag the gap for a
  // pay-analyst query instead of parroting the roster. Never reduce
  // below printed — actual times can create sits the schedule doesn't
  // show.
  {
    const longGrounds: string[] = [];
    let computedSits = 0;
    for (let i = 0; i + 1 < legs.length; i++) {
      const a = legs[i];
      const b = legs[i + 1];
      if (a.dutyIdx !== b.dutyIdx) continue;
      const ground =
        a.groundMinutes ??
        (a.startAbs !== null && b.startAbs !== null
          ? b.startAbs - (a.startAbs + (a.blockMinutes ?? 0))
          : null);
      if (ground !== null && ground > 120) {
        computedSits += 1;
        longGrounds.push(`${a.dayKey.slice(0, 2)} ${a.dayKey.slice(2)} ${a.to} ${fmtMinutes(ground)}`);
      }
    }
    if (computedSits > sitTfp) {
      derivation.push(
        `Ground times show ${computedSits} sits (§21.T — over 2:00 between flights in one duty period: ${longGrounds.join(', ')}), but the Trip Summary prints ${sitTfp}.`,
      );
      warnings.push(
        `Trip Details shows ${sitTfp} sit${sitTfp === 1 ? '' : 's'}, but the ground times add up to ${computedSits} (${longGrounds.join(', ')}). Ask for the missing ${computedSits - sitTfp === 1 ? 'sit' : 'sits'} in Rainmaker (Inflight – Other TFP Discrepancies, by the 10th of next month).`,
      );
      sitTfp = computedSits;
    }
  }

  const sits = sitTfp; // 1.0 TFP per sit (§21.T) — roster prints sit TFP directly.
  derivation.push(`Trip Summary shows ${headlineTfp} TFP total.`);
  derivation.push(
    `Base TFP ${baseTfp}, before sit and boarding pay.`,
  );
  derivation.push(
    `${boardings} boardings at 0.5 TFP each = ${boardingTfp} TFP` +
      (legs.some((l) => l.isDeadhead)
        ? `; ${legs.filter((l) => l.isDeadhead).map((l) => l.flight).join(', ')} ${legs.filter((l) => l.isDeadhead).length === 1 ? 'is' : 'are'} deadhead${legs.filter((l) => l.isDeadhead).length === 1 ? '' : 's'} — deadheads don't earn boarding pay.`
        : '.'),
  );
  derivation.push(`${sits} sit${sits === 1 ? '' : 's'} (1 TFP each).`);
  derivation.push(`Away ${fmtMinutes(tafbMinutes)}.`);
  if (mprTopUpTfp > 0) {
    const tripDaysMatch = text.match(/Trip Days[:\s]+(\d{1,2})\b/i);
    const tripDays = tripDaysMatch ? Number(tripDaysMatch[1]) : 0;
    const freeDays = tripDays - new Set(legs.map((l) => l.dayKey)).size;
    derivation.push(
      freeDays > 0 && Math.abs(mprTopUpTfp - 4 * freeDays) < 0.05
        ? `EOR added ${mprTopUpTfp} TFP (${freeDays} full day${freeDays === 1 ? '' : 's'} free from duty, §21.D.2). Premium doesn't multiply that part.`
        : `Guarantee pay added ${mprTopUpTfp} TFP. Premium doesn't multiply that part.`,
    );
  } else {
    derivation.push(
      `No guarantee pay on this trip — it paid above the minimum.`,
    );
  }
  if (overDutyMultiplier === 1) {
    derivation.push("Trip Details doesn't show premium — add Crew Access if this trip pays extra.");
  }

  // A-pay: the roster prints Pos once for the trip, not per leg. When the
  // whole trip is in the A position, the A-pay base is the base TFP
  // (§21.G: includes MPR top-ups, excludes sit/boarding TFP).
  let aPayTfp = 0;
  if (tripPos === 'FA') {
    aPayTfp = baseTfp;
    derivation.push(`A position: extra $4.00 per TFP on ${aPayTfp} TFP.`);
  } else {
    derivation.push('Not in the A position, so no A-pay. Fix below if a leg was flown as A.');
  }

  // A declined deadhead (FDHNN) is paid as flown — its printed credit
  // already sits inside the base TFP. Say so explicitly; never estimate
  // it from hours and never call it a surface deadhead.
  for (const leg of legs) {
    if (leg.flight.includes('FDHNN')) {
      derivation.push(
        `${leg.flight} is a declined deadhead (deadhead not needed), paid as flown at its printed credit ${leg.creditedTfp} TFP — not a surface deadhead, never estimated from hours.`,
      );
    }
  }

  // International pay (§21.I): $1.50 per TFP on flights into and out
  // of the US. Trip Details prints the credited TFP per leg, so this
  // uses printed credits — more exact than the Crew Access block-hours
  // estimate, which the merge keeps as the fallback.
  const intlTfp = roundTfp(
    legs
      .filter((l) => !l.isDeadhead && (INTL_STATIONS.has(l.from) || INTL_STATIONS.has(l.to)))
      .reduce((sum, l) => sum + (l.creditedTfp ?? 0), 0),
  );
  if (intlTfp > 0) {
    derivation.push(
      `International pay: ${intlTfp} TFP on flights into and out of the US × $1.50 (§21.I).`,
    );
  }

  // Layovers: Trip Details never prints them, and the hotel rows name
  // the hotel, not the station — so the parse left layovers empty and
  // Trip Scout fell back to the trip number as the card title (trip
  // 004659, Dec 10, 2026). Derive the overnight stations from the duty
  // periods, same rule as Crew Access: every duty period but the last
  // ends overnight at its last leg's destination.
  const layovers: string[] = [];
  {
    const groups = new Map<number, F2Leg[]>();
    for (const leg of legs) {
      const g = groups.get(leg.dutyIdx) ?? [];
      g.push(leg);
      groups.set(leg.dutyIdx, g);
    }
    const ordered = [...groups.values()];
    ordered.forEach((group, gi) => {
      if (gi < ordered.length - 1) {
        const last = group[group.length - 1];
        if (last && last.to && !layovers.includes(last.to)) layovers.push(last.to);
      }
    });
  }

  return assemble({
    tripNumber,
    tripDate,
    headlineTfp,
    sitTfp: roundTfp(sitTfp),
    boardingTfp: roundTfp(boardingTfp),
    sits: Math.round(sitTfp),
    boardings,
    tafbMinutes,
    baseTfp,
    mprTopUpTfp,
    premiumMultiplier: finalPremiumMultiplier,
    premiumBaseTfp: finalPremiumBaseTfp,
    premiumSegments: overDutySegments.length > 0 ? overDutySegments : undefined,
    aPayTfp,
    intlTfp,
    // The roster prints no ETD badges; delay comes from Crew Access
    // (merged) or manual entry.
    groundDelayMinutes: 0,
    strandedMinutes: 0,
    strandedSitReductionTfp: 0,
    dutyMinutes: (() => {
      // The Trip Summary prints the total duty ("Duty Time: 12:18");
      // that is the trip's duty, not just the first day's "Duty:".
      // OCR drops the colon ("1218"), so accept bare HHMM too.
      const total = text.match(/Duty Time:\s*(\d{1,2}):?(\d{2})/);
      if (total) return Number(total[1]) * 60 + Number(total[2]);
      const d = text.match(/\bDuty\s+(\d{1,2}):?(\d{2})\b/);
      return d ? Number(d[1]) * 60 + Number(d[2]) : null;
    })(),
    tripDays: (() => {
      const d = text.match(/Trip Days[:\s]+(\d{1,2})\b/i);
      return d ? Number(d[1]) : null;
    })(),
    layovers,
    legs,
    derivation,
    warnings,
  });
}

// ---------------------------------------------------------------------------
// Two screenshots, one trip (Dec 8, 2026)
// ---------------------------------------------------------------------------
//
// Crew Access (format 1) prints the premium flag and per-leg positions
// but no per-leg credits, MPR top-up, or premium base. Trip Details
// (format 2) prints credits, MPR top-up, premium base, sit/boarding
// totals, and the year, but no premium flag and no per-leg positions.
// Merging the pair gets everything: flag + positions from Crew Access,
// credits + premium base from Trip Details, and partial A-position
// A-pay (FA legs × their printed credits) that neither page gives alone.

/** Trip Details legs carry printed credits; Crew Access legs never do. */
function isTripDetails(p: ParsedTrip): boolean {
  return p.legs.some((l) => l.creditedTfp !== null);
}

const TRIP_DETAILS_RE = /roster trip information|trip summary|duty summary/i;

/**
 * Parse one or more screenshots of the SAME trip and merge them.
 * Trip Details may span pages (concatenated before parsing); one Crew
 * Access screenshot is used (the one showing the most legs, if several).
 */
export function parseTripTexts(texts: string[]): ParsedTrip {
  const cleaned = texts.map((t) => t.trim()).filter((t) => t.length > 0);
  if (cleaned.length === 0) {
    throw new Error("Couldn't read any text in that image. Try a screenshot instead of a photo.");
  }
  if (cleaned.length === 1) return parseTripText(cleaned[0]);

  // Flag mixed trips BEFORE strict parsing: a page that fails to parse
  // (e.g. an unreadable totals table) used to surface its own error and
  // hide the fact that the upload mixes two trips (46071 Trip Details +
  // 002334 Crew Access, Dec 10, 2026 — reported as "couldn't read" when
  // the real problem was separate trips). Compare the trip number each
  // chunk claims — the first "Trip Id:" on a Trip Details page, the
  // header trip number on a Crew Access piece — and reject the upload
  // as different trips when they disagree. Pieces without a readable
  // number don't vote; a single-chunk upload never reaches this check.
  const claimedTripIds = new Set<string>();
  for (const t of cleaned) {
    const id = TRIP_DETAILS_RE.test(t)
      ? t.match(/Trip\s*[iI]d:\s*(\d{4,6})/)?.[1]
      : t.match(/Trip(?!\s*Pool)[^0-9]{0,40}?(\d{4,6})/)?.[1];
    if (id) claimedTripIds.add(id);
  }
  if (claimedTripIds.size > 1) {
    throw new Error(
      `These screenshots are for different trips (${[...claimedTripIds].join(' and ')}) — upload screenshots of the same trip.`,
    );
  }

  const detailsTexts = cleaned.filter((t) => TRIP_DETAILS_RE.test(t));
  const crewTexts = cleaned.filter((t) => !TRIP_DETAILS_RE.test(t));

  let details: ParsedTrip | null = null;
  if (detailsTexts.length > 0) {
    // Two Trip Details pages of different trips would concatenate into
    // garbage — reject before parsing.
    const detailTripIds = new Set(
      detailsTexts.flatMap((t) => [...t.matchAll(/Trip\s*[iI]d:\s*(\d{4,6})/g)].map((m) => m[1])),
    );
    if (detailTripIds.size > 1) {
      throw new Error(
        `These screenshots are for different trips (${[...detailTripIds].join(' and ')}) — upload screenshots of the same trip.`,
      );
    }
    // Truncate each page at "Crews on trip" before joining, so a names
    // section on page 1 cannot cut off the summary on page 2.
    const joined = detailsTexts
      .map((t) => {
        const cutAt = t.search(/crews on trip/i);
        return cutAt >= 0 ? t.slice(0, cutAt) : t;
      })
      .join('\n');
    details = parseTripText(joined);
  }

  let crew: ParsedTrip | null = null;
  if (crewTexts.length > 0) {
    let parsed: ParsedTrip[];
    try {
      parsed = crewTexts.map((t) => parseTripText(t));
    } catch {
      // Scrolled pieces: only the first has the header — join and parse once.
      const ordered = [...crewTexts].sort(
        (a, b) => Number(/CR\s*\/\s*TFP|Layovers|\(\d+d\)/i.test(b)) - Number(/CR\s*\/\s*TFP|Layovers|\(\d+d\)/i.test(a)),
      );
      parsed = [parseTripText(ordered.join('\n'))];
    }
    const crewTripNumbers = new Set(parsed.map((p) => p.tripNumber));
    if (crewTripNumbers.size > 1) {
      throw new Error(
        `These screenshots are for different trips (${[...crewTripNumbers].join(' and ')}) — upload screenshots of the same trip.`,
      );
    }
    parsed.sort((a, b) => b.legs.length - a.legs.length);
    crew = parsed[0];
    if (parsed.length > 1) {
      crew = {
        ...crew,
        warnings: [
          ...crew.warnings,
          'More than one Crew Access screenshot of this trip — used the one showing the most legs.',
        ],
      };
    }
  }

  if (crew && details) return mergeParsedTrips(crew, details);
  return (details ?? crew) as ParsedTrip;
}

/** Merge a Crew Access parse with a Trip Details parse of the same trip. */
export function mergeParsedTrips(a: ParsedTrip, b: ParsedTrip): ParsedTrip {
  const details = isTripDetails(a) ? a : b;
  const crew = details === a ? b : a;

  if (crew.tripNumber !== details.tripNumber) {
    throw new Error(
      `These screenshots are for different trips (${crew.tripNumber} and ${details.tripNumber}) — upload screenshots of the same trip.`,
    );
  }
  if (crew.tripDate.slice(5) !== details.tripDate.slice(5)) {
    throw new Error(
      `These screenshots show different trip dates (${crew.tripDate} and ${details.tripDate}) — upload screenshots of the same trip.`,
    );
  }

  const derivation: string[] = [
    `Merged Crew Access + Trip Details for trip ${details.tripNumber}: premium flag and leg positions from Crew Access, credits and premium base from Trip Details.`,
  ];
  const warnings: string[] = details.warnings.filter((w) => !/doesn't show premium/.test(w));

  // Crew Access headline includes guarantee (min pay) the Trip Details
  // summary can garble — reconcile base/guarantee from it.
  let mergedBase = details.baseTfp;
  let mergedGuarantee = details.mprTopUpTfp ?? 0;
  let mergedHeadline = details.headlineTfp;
  if (crew.headlineTfp > details.headlineTfp + 0.05) {
    mergedHeadline = crew.headlineTfp;
    mergedBase = roundTfp(crew.headlineTfp - details.sitTfp - details.boardingTfp);
    const legCredits = roundTfp(details.legs.reduce((sum, l) => sum + (l.creditedTfp ?? 0), 0));
    mergedGuarantee = roundTfp(Math.max(mergedGuarantee, mergedBase - legCredits, 0));
  }

  // Legs: Trip Details legs (printed credits) with per-leg Pos from
  // Crew Access, matched by flight + route.
  const crewLegPool = [...crew.legs];
  const legs: ParsedLeg[] = details.legs.map((leg) => {
    const idx = crewLegPool.findIndex(
      (l) => l.flight === leg.flight && l.from === leg.from && l.to === leg.to,
    );
    if (idx < 0) return leg;
    const [match] = crewLegPool.splice(idx, 1);
    return { ...leg, pos: match.pos, isDeadhead: match.isDeadhead };
  });

  // A-pay (§21.G): FA working legs from Crew Access positions, priced
  // on their printed credits from Trip Details.
  const workingLegs = legs.filter((l) => !l.isDeadhead);
  const faLegs = workingLegs.filter((l) => l.pos === 'FA');
  let aPayTfp = 0;
  if (faLegs.length > 0 && faLegs.length === workingLegs.length) {
    aPayTfp = details.baseTfp;
    derivation.push(
      `A position: extra $4.00 per TFP on ${aPayTfp} TFP.`,
    );
  } else if (faLegs.length > 0) {
    aPayTfp = roundTfp(faLegs.reduce((s, l) => s + (l.creditedTfp ?? 0), 0));
    derivation.push(
      `A-pay: ${faLegs.map((l) => l.flight).join(', ')} flown in the A position (Pos FA) — printed credits sum to ${aPayTfp} TFP × $4.00 (§21.G).`,
    );
  } else {
    derivation.push('Not in the A position, so no A-pay.');
  }

  const premiumMultiplier = Math.max(
    crew.premiumMultiplier ?? 1,
    details.premiumMultiplier ?? 1,
  ) as ParsedTrip['premiumMultiplier'];
  // Premium segments: Trip Details' printed-credit segments win; Crew
  // Access' block-time estimates are the fallback. Per-period segments
  // stay separate — a 2x period and a 3x period price as two lines.
  const premiumSegments =
    (details.premiumSegments?.length ?? 0) > 0
      ? details.premiumSegments
      : crew.premiumSegments;
  derivation.push(
    `Headline CR/TFP ${details.headlineTfp} as printed on Trip Details (includes sit + boarding TFP). Base TFP = subtotal ${details.baseTfp}.`,
  );
  if ((details.mprTopUpTfp ?? 0) > 0) {
    derivation.push(
      `Includes ${details.mprTopUpTfp} TFP of guarantee pay. Premium doesn't multiply that part.`,
    );
  }
  if ((premiumMultiplier ?? 1) > 1) {
    derivation.push(
      `Premium flag ${premiumMultiplier}x read from Crew Access; premium base ${details.premiumBaseTfp} TFP from Trip Details.`,
    );
  } else {
    derivation.push('No premium on this trip.');
  }
  derivation.push(
    `Sits: ${details.sitTfp} TFP and boarding ${details.boardingTfp} TFP. TAFB ${fmtMinutes(details.tafbMinutes)} as printed.`,
  );
  const groundDelayMinutes = crew.groundDelayMinutes ?? 0;
  if (groundDelayMinutes > 0) {
    derivation.push(
      `Ground delay ${fmtMinutes(groundDelayMinutes)} from the Crew Access delay badge — check against Rainmaker.`,
    );
  }
  const strandedMinutes = crew.strandedMinutes ?? 0;
  const strandedSitReductionTfp = crew.strandedSitReductionTfp ?? 0;
  if (strandedMinutes > 0) {
    derivation.push(
      `Stranded ${fmtMinutes(strandedMinutes)} from the Crew Access delay badge (§21.N) — in Rainmaker it shows as "SR"; if it's missing a day or two after the trip, ask for it (Inflight – Other TFP Discrepancies, by the 10th of next month)${strandedSitReductionTfp > 0 ? `; minus ${strandedSitReductionTfp} TFP for the sit already paid for this wait` : ''}.`,
    );
  }

  // Crew Access warnings the Trip Details page resolves.
  const resolved = [
    /may be a little high/i,
    /A-pay needs the Trip Details page/i,
    /counts as a sit here — confirm against the roster/i,
    // Crew Access estimates the premium base from block time; Trip
    // Details prints the exact one, so the estimate warning is stale
    // once both pages are merged (trip 002334: estimate 1.7, exact 1.8).
    /premium base .* estimated from block time/i,
  ];
  for (const w of crew.warnings) {
    if (resolved.some((re) => re.test(w))) continue;
    if (!warnings.includes(w)) warnings.push(w);
  }

  return {
    ...details,
    headlineTfp: mergedHeadline,
    baseTfp: mergedBase,
    mprTopUpTfp: mergedGuarantee,
    // Over-duty premium from Trip Details is exact (printed credits);
    // never overwrite it with the whole-trip base minus guarantee.
    premiumBaseTfp:
      (details.premiumMultiplier ?? 1) > 1 && details.premiumBaseTfp !== undefined
        ? roundTfp(details.premiumBaseTfp)
        : roundTfp(mergedBase - mergedGuarantee),
    tripDate: details.tripDate,
    premiumMultiplier,
    premiumSegments,
    aPayTfp,
    groundDelayMinutes,
    strandedMinutes,
    strandedSitReductionTfp,
    dutyMinutes: details.dutyMinutes ?? crew.dutyMinutes,
    // International pay: Trip Details' printed-credit figure wins;
    // Crew Access' block-hours estimate is the fallback.
    intlTfp: details.intlTfp ?? crew.intlTfp,
    tripDays: details.tripDays ?? crew.tripDays,
    layovers: details.layovers.length > 0 ? details.layovers : crew.layovers,
    legs,
    derivation,
    warnings,
  };
}
