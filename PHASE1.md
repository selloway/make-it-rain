# Make It Rain — standalone rebuild, Phase 1 record (Dec 7, 2026)

## What was built

Location: `~/workspace/fa-pay-app/standalone/` — npm workspaces, Node 24.

- **Scaffold**: React + TypeScript frontend (`apps/web`, Vite — placeholder App
  only, no real UI), Node/TypeScript backend (`apps/api`, Express + `pg` pool,
  health endpoint only), Postgres schema (`apps/api/migrations/0001_initial.sql`:
  users, sessions, months, trips, paystubs, **subscriptions**), `render.yaml`
  for Render (api web service + Postgres + static web site — not deployed).
- **Pay engine** (`packages/pay-engine/src`, pure TypeScript, zero deps):
  `payScale.ts` (§21.A.1, 14 steps × 3 effective dates), `perDiem.ts` (§22.A
  $2.75/$2.80/$2.85), `mpr.ts` (§21.D DPM/EOR/MSM/ADPG), `premiums.ts` (§21.U
  premium-base rule, 1.5x/2x/2.5x/3x, reassignment §10.R.4.g.1),
  `delay.ts` (§21.J delay, §21.N stranded, §21.L surface-DH estimate),
  `trip.ts` (`calculateTripPay` — the per-trip total), `money.ts` (cent rounding).
- **Subscription model scaffolded** (no Stripe code): `subscriptions` table
  with a `comped` status + `promotion_code` / `discount_percent` columns, and
  `docs/billing.md` recording the design — a Stripe promotion code backed by a
  100%-off coupon makes the subscription free for close friends; comped users
  get full access; Sera herself is comped. Launch price decided Dec 7: **$2/mo
  founding** (locked for early users), $2–3/mo range.
- **Domain**: makeitrainpay.com — NOT purchased, nothing spent, no accounts
  created anywhere. The Muse artifact (slug `alaska-fa-pay`) and its data were
  not touched.

## Test results — all green

`npm test` (vitest): **34 tests passed, 0 failed** (5 files).
`npm run build`: succeeds (pay-engine tsc, api tsc, web Vite build).
`npm run typecheck`: succeeds (build + test tsconfigs).
API boots: `GET /health` → `{"service":"make-it-rain-api","status":"ok","db":"unavailable"}`
(no DATABASE_URL in this environment — expected).

Worked examples (the acceptance tests, all exact):
- Trip 30030 → **$662.84** ✓
- Trip 011397 → **$1,004.50** ✓ (premium base 8.9 derived from the §21.U MPR
  exclusion; also asserted NOT $1,100.82, the sheet-simple figure)
- Trip 40033 → **$620.05** ✓ (both split variants: base 10.0 + 1 sit, and
  base 11.0 + 0 sits)

Two fixes made during the run: float dust on TFP subtraction (11.1 − 2.2 =
8.8999…9 — `premiumBase` now rounds TFP to tenths) and NodeNext import
extensions (`.js` on relative imports). One real bug caught by review: the
migration used `CITEXT` without the `citext` extension — fixed.

## Not verified in Phase 1

- Migration `0001_initial.sql` has **not been executed** against a real
  Postgres (no `psql`/Docker in this environment). Syntax-reviewed only.
  Phase 2 must run it against the Render database first.
- No OCR, no UI, no auth, no Stripe — all Phase 2.
- Stranded-pay block interpretation (§21.N: partial 4-hour block over 2:00
  counts as a full block) is the engine's reading of the CBA report summary;
  no real stranded-pay case exists to verify it against.

## Phase 2 should be

1. Run the migration against a Render Postgres; deploy the API + web.
2. Full UI: upload → review parsed trip → month totals; History, Contract,
   Paystub tabs (port the artifact's behavior from the spec).
3. Real sign-in (username/password, per-account data, data isolation) +
   migrate Sera's saved months from the Muse artifact.
4. On-device screenshot OCR (Tesseract.js) + trip parser (formats 1 & 2),
   incl. the premium-base derivation and the FDHNN/DH rules; test on a real
   screenshot (still unproven).
5. Paystub reconciliation (per `research_notes/paystub-format-dec2026/report.md`),
   incl. the Oct stub as a loadable sample and the pay-lags-trips-by-a-month
   default.
6. Stripe: $2/mo founding price, 14-day trial (terms TBD), 100%-off friends
   promotion code + `comped` state (see `docs/billing.md`), webhooks, portal.
   Needs Sera: domain purchase (makeitrainpay.com, $11.81/yr), Stripe identity/
   bank verification, entity decision (sole prop vs LLC).
7. PWA manifest + installability (the free "app" route decided Dec 7).
