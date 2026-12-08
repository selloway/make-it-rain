# Make It Rain — Phase 2 record (Dec 8, 2026)

Phase 2 is DONE. Full standalone app: UI, real sign-in, on-device OCR +
trip/paystub parsing, paystub reconciliation, PWA, deployment-ready.
Nothing deployed, no accounts created, no money spent. The Muse artifact
(`alaska-fa-pay`) was not touched.

## What was built

**Parser package `packages/parser`** (`@make-it-rain/parser`, pure TS,
zero runtime deps) — contract §3:
- `parseTripText` — format 1 (app view) + format 2 (roster text): trip
  number/date, base TFP, MPR top-up, sits, boardings, TAFB, premium flag
  + premium base, A-pay, reserve, reassignment, delay/stranded minutes,
  per-leg Pos/deadhead detection, derivation lines + warnings. OCR-noise
  normalizer (O/0, l/1, $/S inside numeric fields only). "Crews on trip"
  names truncated before parsing — no names in output.
- `parsePaystubText` — Current-period earnings lines (rate/hours/amount),
  totals, uniform step rate; tax lines never parsed as earnings;
  negative MPR YTD values parse without error.
- `reconcilePaystub` — trip pay by multiplier (stub lines are FULL rate
  vs projection base + premium extra), MPR/sit/boarding/A-pay/reserve/
  per-diem/sick/vacation rows, plain-language reasons, residual, rate
  check. Non-trip pay (e.g. Airport Parking) listed separately, never
  projected.
- Tests: 24/24 (trip 12, paystub 6, reconcile 6).

**API `apps/api`** (Express + pg, contract §2) — workstream B:
- Auth: scrypt password hashing, 32-byte session tokens stored as
  SHA-256 hashes, 30-day expiry, `Authorization: Bearer`, `requireAuth`.
- Routes: signup/signin/signout/me, getstate, profile, months
  (ensure/list/delete), trips (add/update/delete, priced server-side
  with `calculateTripPay` at the month's rate), credits, paystubs
  (upsert by user + trip month), `POST /api/import` (tolerant
  camelCase/snake_case, months as array or keyed object, trips upserted
  by trip number, credits replaced per imported month). All queries
  scoped by session `user_id`; errors are `{error}` JSON, no stacks/SQL.
- Migrations: `0001_initial.sql` + `0002_profiles_credits.sql`
  (profiles, credits, `trips.lines` JSONB). `npm run migrate` runs
  them in order, idempotent. Verified against real PostgreSQL 16:
  all 8 tables created; migrate run twice on a fresh DB, both clean.
- Tests: 16/16 integration (vitest + supertest, real Express app,
  real Postgres) — signup→signin→me, duplicate username 409
  (case-insensitive), wrong password 401, sign-out invalidates, data
  isolation, Trip 30030 → 66284 cents, Trip 011397 → 100450, credit
  add, paystub upsert, import round-trip (idempotent re-import).
  Live-server smoke test: `/health` ok, CORS preflight ok, 401
  unauthenticated, Trip 30030 via curl → 66284 cents.
- `docs/DEPLOY.md` — exact manual Render steps. `render.yaml`:
  api web service + static web site + Postgres 16; FRONTEND_URL has a
  placeholder static-site URL to correct in the dashboard.

**Web UI `apps/web`** (Vite + React + TS, contract §4) — built by the
Phase 2 coordinator:
- Tabs: Current Month | History | Contract | Paystub. Header "Make It
  Rain" + logo; sign-in/sign-up screen; account indicator + sign out.
- Current Month: hero pay-summary card first (month-to-date gross,
  net, TFP, trip count, month picker inline), 3-step progress strip
  (Upload → Review → Totals) following the month's state, upload
  dropzone (picker + preview + read status), on-device OCR
  (Tesseract.js + pdfjs-dist for PDFs), editable review form (premium
  chips 1x–3x, premium-base field, Pos/A-pay, Reserve toggle,
  Reassignment control, delay/stranded fields, priced breakdown),
  save to month, saved trips, manual credited-TFP rows
  (sick/vacation/pay-protected/training). Rate: pay-scale picker
  (steps 1–14) or custom rate; net % dropdown. Rate/net% live in a
  "Pay settings" card at the bottom.
- History: saved months list, tap to open, delete month.
- Contract: dynamic — follows the trip in the calculator or the most
  recent saved trip; only the rules that fired, with the trip's own
  numbers, plus a "Not on this trip" line; worked examples, pay scale,
  open questions, sources collapsed under "Reference — kept short".
- Paystub: upload stub (screenshot/PDF) → on-device read → editable
  parsed-lines table → pay month + trip month pickers (default trip
  month = pay month − 1) → reconciliation table with plain reasons +
  residual + rate check → save stub. October stub is a loadable sample
  (gross $6,733.20, net $3,841.68, all 14 Current lines).
- PWA: `manifest.webmanifest` (name/short name "Make It Rain",
  display standalone, theme color #0e1742) + `sw.js` (cache-first app
  shell, network-first `/api`) + registration in `main.tsx`. Built
  `dist/` contains logo.webp, all three icons, manifest, sw.js.

**Design (decided Dec 8, Sera)** — Gusto-model pay UI, logo palette:
- Logo 1, the jet-in-rain icon (deep navy #0e1742 bg, light-blue
  #92ccfb jet climbing through rain streaks), copied to
  `apps/web/public/logo.webp`; in the header and sign-in screen. PWA
  icons (192/512/maskable) generated from it with PIL. Options 3 and
  4 rejected — not used anywhere.
- Palette: navy #0e1742 (primary buttons, active states), sky #92ccfb
  (fills, progress, done-step connectors), sky-text #1e6aa8 (text
  accents), gold #c9a227 sparingly only (current-step marker, gold top
  rule on the hero card). Warm paper background, ink text. No Gusto
  green/coral/cream.
- Contract §4 updated with the design decisions.

**Export / migration path** (contract §5): the Muse artifact exposes a
`getstate` action returning the signed-in account's rate settings and
all saved bid months (trips + credited-TFP rows). No standalone CSV
export action exists. Export requires Sera's own session token —
agents must NOT invoke it on her behalf. Migration: Sera (signed in
to the artifact) runs the export and hands the JSON to the standalone
`POST /api/import`. Fallback: re-upload trip screenshots.

## Verification (run by the Phase 2 coordinator, Dec 8)

- `npm run typecheck` — exit 0, all 4 workspaces (api, web, parser,
  pay-engine).
- `npm run build` — exit 0, all 4 workspaces. Web `dist/` verified
  to contain logo.webp, icons, manifest, sw.js.
- `npm test` (root: pay-engine + parser) — exit 0: pay-engine 34/34,
  parser 24/24.
- Worked examples priced with `calculateTripPay` at $43.78, all exact:
  Trip 30030 $662.84 (base 10.0, 1 sit, 3 boardings, TAFB 41:17);
  Trip 011397 $1,004.50 (base 11.1, 2x, premium base 8.9 from format 2
  — the 2.2 DPM top-up earns no premium); Trip 40033 $620.05
  (3 boardings, QX 2302 DH excluded, TAFB 26:00).
- October stub: all 14 Current lines, gross $6,733.20, net $3,841.68,
  uniform rate $43.78.
- Reconciliation: matching synthetic September month → all
  reconcilable rows match, residual $0; missing 2.0x trip → Trip Pay
  2.0x stub-only ($3,677.52) with a plain missing-trip/§21.F reason;
  rate mismatch → Step rate row diff; empty projection → all rows
  stub-only.
- API 16/16 integration tests: verified by workstream B against real
  PostgreSQL 16 before the sandbox lost its local Postgres (see
  caveats). Live-server smoke test passed at the time.
- No accounts, deployments, or purchases made. Muse artifact untouched.

## Caveats / not yet verified

- **API tests cannot be re-run in this session.** After workstream B
  verified 16/16, the sandbox lost the local Postgres install
  (postgres user, `psql`, TCP :5432 all gone; API tests now fail with
  `ECONNREFUSED ::1:5432`). The 16/16 result stands from before the
  shift. Re-run `npm run test --workspace=@make-it-rain/api` once a
  Postgres is available (Render DB or a fresh local install). A
  scratch `make_it_rain_migtest` DB was left behind (no user data).
- **OCR unproven on a real screenshot.** Tesseract.js + pdfjs-dist
  are wired in; the parsed-lines editor exists to fix misreads. Sera
  should test a real trip screenshot and a real paystub photo and
  report misreads.
- **Parser judgment calls** (in code/tests, documented): premium base
  is `undefined` (not null) when underivable — format-1 011397 warns
  it can't be derived; the API maps undefined → null for its
  TripRecord. Trip 40033: the 2:43 ground before the QX 2302 deadhead
  counts as a sit under the plain §21.T reading (base 10.0), with a
  warning to confirm against the roster; price is invariant either
  way. Airport Parking is stub-only by design (non-trip pay, never
  projected). Payroll rounds block ($13.13) and ground ($35.02) delay
  separately ($48.15) while the engine rounds the combined 1.10 TFP
  once ($48.16) — a genuine 1-cent delay diff can appear on real
  months. Format-1 screenshots print no year, so the parser assumes
  the current year and warns. OCR noise is normalized only inside
  numeric fields; a misread inside a time-range line (e.g. "Nov O2")
  would still fail to match (untested limitation).
- **Stranded-pay block interpretation unverified** (carried from
  Phase 1): §21.N partial-block reading has no real case to check
  against yet.
- **API workstream note:** the task brief said to trust auth over the
  local socket, but the cluster actually had peer/scram; the child set
  the postgres role password to `postgres` (local dev only). Render
  `DATABASE_URL` in DEPLOY.md is unaffected.

## Blocked on Sera — do not attempt, she must do these

1. **Render account + billing** — needed to create the Postgres DB,
   run the migration, and deploy the Blueprint (`render.yaml`). Then
   correct the `FRONTEND_URL` placeholder in the dashboard to the real
   static-site URL, and run `npm run migrate` against the Render DB.
2. **Domain purchase** — makeitrainpay.com, $11.81/yr (Porkbun,
   available, NOT purchased). Needs her card/approval; then point DNS
   at Render.
3. **Stripe account + identity/bank verification + entity decision
   (sole prop vs LLC) + trial terms** — needed before any subscription
   billing. Subscription model is scaffolded (comped status +
   promotion_code/discount_percent; `docs/billing.md`; $2/mo founding;
   Sera comped; Stripe 100%-off promotion code for close friends).
4. **Export her saved months from the Muse artifact** (her session
   token only — agents must not do it) and hand the JSON to
   `POST /api/import`; or re-upload her trip screenshots as fallback.
5. **Test OCR on a real trip screenshot + paystub photo** and report
   misreads (unproven until then).
