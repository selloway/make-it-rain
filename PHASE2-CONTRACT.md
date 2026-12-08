# Make It Rain — Phase 2 contract (Dec 8, 2026)

Shared contract for the three Phase 2 workstreams (parser package, API,
web UI). All three build to this document; do not invent a different shape.

Sources of truth: `~/workspace/fa-pay-app/spec.md`,
`~/workspace/research_notes/alaska-airlines-2022-cba-pay-rules-20261208-0607/report.md`,
`~/workspace/research_notes/paystub-format-dec2026/report.md`.
Pay engine: `packages/pay-engine` (`calculateTripPay`, `getStepRate`,
`getPerDiemRate`). Baseline: 34/34 tests pass; migration `0001_initial.sql`
VERIFIED Dec 8 against real PostgreSQL 16 (all 6 tables created).

## 1. Database

- `0001_initial.sql` — applied and verified (users, sessions, months, trips,
  paystubs, subscriptions).
- NEW `0002_profiles_credits.sql` (API workstream writes it; the API runs
  it via `npm run migrate`):
  ```sql
  CREATE TABLE IF NOT EXISTS profiles (
    user_id UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    seniority_step INT CHECK (seniority_step BETWEEN 1 AND 14),
    custom_rate NUMERIC(8, 2),
    net_pct_mode TEXT NOT NULL DEFAULT 'preset'
      CHECK (net_pct_mode IN ('preset', 'custom')),
    net_pct NUMERIC(5, 2) NOT NULL DEFAULT 60,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS credits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    month_id UUID NOT NULL REFERENCES months (id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    tfp NUMERIC(6, 1) NOT NULL,
    kind TEXT NOT NULL DEFAULT 'other'
      CHECK (kind IN ('sick', 'vacation', 'pay_protected', 'training', 'other')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS credits_month_id_idx ON credits (month_id);
  ```
  A credited-TFP row prices at `months.rate` (straight time, no premium,
  no per diem) and counts toward the month's TFP total and gross.

## 2. REST API contract (`apps/api`, Express, JSON, `/api` prefix)

Auth: `Authorization: Bearer <token>`. Tokens are 32 random bytes,
hex-encoded, stored as SHA-256 hashes in `sessions` (30-day expiry).
Passwords: `crypto.scrypt` (N=16384, r=8, p=1, 64-byte key) with a random
16-byte salt, stored as `scrypt$<salt-hex>$<key-hex>`. No other password
scheme. All routes except `/health`, `/api/auth/signup`, `/api/auth/signin`
require auth. Every query is scoped by the session's `user_id` (data
isolation is a correctness requirement, test it: user B cannot read user
A's months).

- `GET /health` → `{service:"make-it-rain-api",status:"ok",db:"ok"|"unavailable"}`
- `POST /api/auth/signup {username, password}` → `201 {token, username}`
  (username 3–30 chars, case-insensitive unique; password ≥ 8 chars;
  duplicate username → 409). Creates a `comped` subscription row for the
  new user (Sera's rule: owner + friends-code users are comped; the
  subscription status is informational until Stripe lands).
- `POST /api/auth/signin {username, password}` → `200 {token, username}`,
  wrong credentials → 401 with a generic message.
- `POST /api/auth/signout` → `200 {ok:true}` (deletes the session row).
- `GET /api/auth/me` → `{username}`.
- `GET /api/state` → `{profile: {seniorityStep|null, customRate|null,
  netPctMode, netPct}, months: [{id, bidMonth, rate, netPct,
  trips: [TripRecord...], credits: [CreditRecord...]}]}`. This shape
  mirrors the Muse artifact's `getstate` action so its export imports
  cleanly (see §5).
- `POST /api/profile {seniorityStep|null, customRate|null, netPctMode,
  netPct}` → upserts the profile row.
- `POST /api/months {bidMonth: "YYYY-MM", rate, netPct}` → ensure-or-get
  month, `200 {id, bidMonth, rate, netPct}`.
- `GET /api/months` → `[{id, bidMonth, rate, netPct, tripCount, tfpTotal,
  grossCents}]` (summary list for History).
- `DELETE /api/months/:id` → deletes month + trips + credits.
- `POST /api/months/:id/trips` — body is a `ParsedTrip` (§3) minus the
  priced result. The API prices it with `calculateTripPay` (rate from the
  month row) and stores `total_cents` + all parsed fields. → `201`
  with the stored `TripRecord`.
- `PUT /api/trips/:id` — same body; re-prices. `DELETE /api/trips/:id`.
- `POST /api/months/:id/credits {label, tfp, kind}` → `201 {id, ...}`.
  `DELETE /api/credits/:id`.
- `POST /api/paystubs {tripMonth, payMonth|null, lines: PaystubLine[],
  totalGrossCents|null, totalNetCents|null}` → upsert by
  `(user_id, trip_month)`. `GET /api/paystubs` → list.
  `DELETE /api/paystubs/:id`.
- `POST /api/import {state}` — body is the Muse artifact `getstate`
  export (§5). Imports profile + months + trips + credits into the
  signed-in account (upsert by bid month; trips matched by trip number
  within the month). → `{importedMonths, importedTrips, importedCredits}`.
- Errors: JSON `{error: "human-readable message"}` with proper HTTP
  status. Never leak stack traces or SQL.

`TripRecord` (as stored/returned): `{id, monthId, tripNumber, tripDate,
baseTfp, mprTopUpTfp, sits, boardings, tafbMinutes, premiumMultiplier,
premiumBaseTfp|null, aPayTfp, intlTfp, reserveFlownTfp,
blockDelayMinutes, groundDelayMinutes, strandedMinutes, totalCents,
lines: PayLine[]}`. `lines` is the priced breakdown from
`calculateTripPay` (stored as JSONB in a `lines` column the API adds in
0002 — see note below). Money in the API is integer cents; TFP is a
number with at most 1 decimal.

NOTE for the API workstream: `trips` in 0001 has no `lines` column.
Add it in 0002: `ALTER TABLE trips ADD COLUMN IF NOT EXISTS lines JSONB
NOT NULL DEFAULT '[]'::jsonb;`

## 3. Parser package contract (`packages/parser`, pure TS, zero deps)

Exports (exact names):
- `parseTripText(text: string): ParsedTrip` — format 1 (app view) primary.
  Detects format 2 (roster PDF text) by the presence of "Roster Trip
  Information" / "Trip Summary" and parses that instead.
- `parsePaystubText(text: string): ParsedPaystub`
- `reconcilePaystub(projected: ProjectedMonth, stub: ParsedPaystub):
  Reconciliation`

```ts
interface ParsedLeg {
  flight: string;        // e.g. "AS 75", "QX 2302", "FDHNN"
  from: string; to: string;
  depart: string; arrive: string; // "HH:MM" as printed
  pos: string;           // "FA" | "DH" | "FB" | "FC" | "FD" | ...
  blockMinutes: number | null;
  isDeadhead: boolean;   // Pos == "DH" OR segment code contains "DH"
  creditedTfp: number | null; // format 2 only: printed per-leg CR/TFP
}
interface ParsedTrip extends TripInput {  // TripInput from @make-it-rain/pay-engine
  legs: ParsedLeg[];
  headlineTfp: number;        // headline CR/TFP as printed
  sitTfp: number;             // derived sit TFP
  boardingTfp: number;        // derived boarding TFP
  derivation: string[];       // human-readable "how we got here" lines
  warnings: string[];         // things the user must check
}
interface PaystubLine { description: string; rate: number | null;
  hours: number | null; amountCents: number; }
interface ParsedPaystub {
  lines: PaystubLine[];
  totalGrossCents: number | null;
  totalNetCents: number | null;
  rate: number | null;        // uniform Current-period step rate, if found
}
interface ProjectedMonth {
  bidMonth: string; rate: number;
  trips: { tripNumber: string; totalCents: number; lines: PayLine[] }[];
  credits: { label: string; tfp: number }[];
  projectedGrossCents: number;
}
interface ReconciliationRow {
  label: string;
  projectedCents: number | null;  // null = not in projection
  stubCents: number | null;       // null = not on stub
  diffCents: number;              // stub − projected (0 when both null)
  status: 'match' | 'diff' | 'stub-only' | 'projected-only';
  reason: string;                 // plain language, CBA-cited where relevant
}
interface Reconciliation {
  rows: ReconciliationRow[];
  projectedGrossCents: number;
  stubGrossCents: number | null;
  residualCents: number | null;   // stub gross − projected gross − explained diffs
  summary: string;
}
```

Parser rules (from the spec — do not re-derive, implement these):
- Headline CR/TFP includes sit + boarding TFP. Base = headline − sit − boarding.
- Boardings = working legs only; a leg is a deadhead when Pos == "DH" or
  its segment code contains "DH" (FDHNN included). FDHNN is a DECLINED
  deadhead ("deadhead not needed"), still paid as flown: its credited TFP
  goes into base TFP. Never estimate an FDHNN leg from hours. Never label
  it a surface deadhead. The hours estimate (§21.L 0.75 TFP/hr) is ONLY
  for a true surface deadhead whose printed credit is unavailable.
- Sits = ground time > 2:00 between flights in a duty period (§21.T).
  Show the derivation so the user can correct it.
- TAFB = header start to header end (minutes).
- Premium flag: green digit top-right in format 1 ("2" = 2x); format 2
  has no flag — premium multiplier defaults to 1 unless the user sets it.
- A-pay: Pos == "FA" per leg; A-pay base = TFP of legs where Pos is FA.
- Format 2 (roster) gives per-leg credited TFP + per-day duty summaries +
  trip summary (Subtotal/Sit/Boarding/Total CR/TFP, TAFB). When present,
  use its printed totals over format-1 derivation, and derive the premium
  base: premiumBase = base − MPR top-up (DPM top-up visible as
  subtotal − sum of leg credits on a day). If the roster is absent and a
  premium flag is present, set `warnings` to say the premium base cannot
  be derived and premiumBaseTfp stays null (API prices with
  base − MPR top-up, user corrects).
- Parser must ignore a "Crews on trip" section (names) and any name/ID
  text. It returns pay fields only — never names.
- OCR noise tolerance: normalize common misreads (O/0, l/1, $/S) only
  inside numeric fields, and only when the result parses; never silently
  rewrite a flight number or station code.

Reconciliation rules (from the paystub brief):
- Trip Pay lines on the stub are FULL rate (TFP × multiplier × step
  rate), not base + extra. Compare the SUM of stub Trip Pay lines
  (1.0/1.5/2.0/2.5/3.0) against projected (base calc + premium extras).
  Compare TFP by multiplier where tracked.
- Per diem: stub RON (non-taxable) + DAY (taxable) vs projected
  TAFB × rate; flag rate/hour differences.
- MPR lines (Duty Period Minimum, ADPG, MSM, EOR, "N.N times Min Pay
  Rules") map to projected MPR top-ups; negative values are adjustments,
  not errors. Premium-priced MPR lines are itemized separately by payroll.
- A-pay line ("First FA Pay", $4.00) vs projected A-pay. Boarding/Sit/
  Block Delay/Delay Pay lines vs projected. Reserve Guarantee/Premium,
  Stranded, International Premium vs projected. Sick/vacation lines vs
  manual credited-TFP rows.
- Airport Parking, incentives, bonuses, cash-outs, imputed income:
  listed as non-trip pay, excluded from the trip-pay comparison.
- Taxes/deductions/employer benefits: not part of reconciliation.
- Reconcile on the Current period only; YTD is a cross-check at most.
- Residual = stub Total Gross − projected gross − sum(explained diffs);
  a $0 residual with every row "match" is a clean reconciliation.

## 4. Web UI contract (`apps/web`)

- Tabs: Current Month | History | Contract | Paystub. Header: "Make It
  Rain". Sign-in screen when signed out (sign-up + sign-in, username /
  password). Account indicator + sign out in the header.
- Current Month flow (minimal, clean/chic): upload box (file picker +
  preview + read status — the cleaned-up version) → OCR on-device
  (Tesseract.js, `tesseract.js` npm package; worker/lang data from CDN
  at runtime; show a fallback message if the reader can't load) →
  review/correct parsed trip (editable fields incl. premium multiplier
  chips 1x/1.5x/2x/2.5x/3x, Pos correction, Reserve premium toggle,
  Reassignment control) → priced breakdown → Save to month → month
  totals (TFP, gross, net at the selected %). Rate: pay-scale picker
  (seniority step 1–14, `getStepRate`) or custom rate. Net %: dropdown
  (50/60/70/80) + custom. Manual credited-TFP rows (sick/vacation/
  pay-protected/training) addable per month.
- History: list of saved months (bid month, TFP, gross, net); tap to
  open a month (read-only trip list + totals); delete month.
- Contract: dynamic — follows the trip in the calculator (or the most
  recent saved trip that month when the form is empty); shows only the
  rules that fired, with that trip's own numbers, plus a "Not on this
  trip" line; worked examples, pay scale, open questions, sources
  collapsed under "Reference — kept short". No "one correction up front"
  card (removed Dec 7).
- Paystub: upload stub (screenshot/PDF) → on-device read → editable
  parsed-lines table → pick pay month + trip month (default trip month
  = pay month − 1; user-correctable) → reconciliation table from §3
  with plain-language reasons + residual + rate check → Save stub.
  The October stub is a loadable sample (figures from the brief:
  gross $6,733.20, net $3,841.68 — embed its 14 Current lines).
- Privacy: screenshots never leave the device; only parsed pay fields
  are saved; no names stored. The UI says so in one short line.
- PWA: `public/manifest.webmanifest` (name "Make It Rain", short name
  "Make It Rain", display standalone, theme color, 192 + 512 icons) +
  `public/sw.js` (cache-first app shell, network-first `/api`) +
  registration in `main.tsx`. Icons generated locally from logo 1 (no
  external assets).
- Design (decided Dec 8, Sera): model the UI on Gusto's pay UI —
  clean, minimal, consumer-app feel (not an accounting tool), lots of
  whitespace, clear hierarchy, card-based layout, guided step-by-step
  flow, pay summary front and center with month-to-date totals easy to
  find, friendly but not distracting, mobile-friendly. Do NOT copy
  Gusto's green/coral/cream palette.
- Brand: logo 1, the jet-in-rain icon (deep navy #0e1742 background,
  light-blue #92ccfb jet climbing through rain streaks), copied to
  `apps/web/public/logo.webp`; used in the header and sign-in screen.
  PWA icons (192/512/maskable) generated from it with PIL — do not use
  logo options 3 or 4 (rejected).
- Palette: deep navy #0e1742 (primary buttons, active states), light
  sky blue #92ccfb (fills, progress, done-step connectors), darker sky
  blue #1e6aa8 for text accents, warm gold #c9a227 used sparingly only
  (current-step marker, gold top rule on the hero summary card). Warm
  paper background, ink text.
- Current Month layout: hero pay-summary card first (gold top rule,
  big gross figure, net/TFP/trip count, month picker inline), then a
  3-step progress strip (Upload → Review → Totals) that follows the
  month's state, then the upload card, review form, saved trips, and
  credited days. Rate/net% live in a "Pay settings" card at the bottom.

## 5. Muse artifact export (migration path)

- The artifact (slug `alaska-fa-pay`) has a `getstate` action:
  `getstate({sessionToken})` → the signed-in account's rate settings +
  all saved bid months with trips + credited-TFP rows. There is NO
  standalone CSV export action. Export requires Sera's own session
  token — agents must NOT invoke it on her behalf and must not touch
  the artifact's data or code.
- Migration path: Sera (signed in to the artifact) runs the export and
  hands the JSON to the standalone app's `POST /api/import`, which
  imports it per §2. Fallback if no export is available: re-upload her
  trip screenshots into the standalone app.
- The API's `/api/import` accepts the getstate JSON shape tolerantly
  (profile fields: seniorityStep/seniority_step, customRate/custom_rate,
  netPctMode/net_pct_mode, netPct/net_pct; months keyed by bidMonth/
  bid_month; trips carry the parsed pay fields; credits carry
  label/tfp/kind).

## 6. Deployment readiness (no accounts, no purchases)

- `render.yaml` exists (api web + Postgres + static web). API workstream:
  add `SESSION` handling note (none needed — random tokens), add CORS
  (`cors` package, origin from `FRONTEND_URL` env, default allow the
  Render static site), add `npm run migrate` (runs 0001 + 0002 via `pg`
  against `DATABASE_URL`), add `docs/DEPLOY.md` with the exact manual
  steps Sera must do: (1) create Render account + billing, (2) create
  Blueprint from this repo/`render.yaml`, (3) set env vars, (4) run the
  migration, (5) verify `/health`, (6) point makeitrainpay.com at the
  static site (after she buys the domain). Do NOT create a Render
  account, do NOT deploy, do NOT buy the domain.
- Blocked on Sera (report exactly, do not attempt): Render account +
  billing; domain purchase (makeitrainpay.com, $11.81/yr); Stripe
  account + identity/bank verification + entity decision (sole prop vs
  LLC) + trial terms. Stripe code is OUT of Phase 2 scope except the
  `comped` / promotion-code model already in the schema.
