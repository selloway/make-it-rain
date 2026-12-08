# Make It Rain — standalone web app

Alaska Airlines flight attendant pay tracker. Screenshot a trip page → pay.
Built from Sera's "Make it Rain" spreadsheet + the 2025–2028 Alaska Airlines
CBA (TA2, ratified 2025-02-28). App name: **Make It Rain**. Domain (not yet
purchased): **makeitrainpay.com**.

> The Muse artifact version (slug `alaska-fa-pay`) is untouched by this repo.
> This is the standalone rebuild so every Alaska FA can sign up and use it.

## Structure

```
standalone/
├── package.json            # npm workspaces: apps/*, packages/*
├── render.yaml             # Render deployment (Phase 2 — not live yet)
├── docs/
│   └── billing.md          # Subscription design (Stripe, Phase 2)
├── packages/
│   └── pay-engine/         # Pure-TypeScript CBA pay engine + tests (Phase 1)
└── apps/
    ├── api/                # Node/TypeScript API (Express + Postgres)
    │   ├── src/            # Phase 1: health endpoint + pg pool only
    │   └── migrations/     # 0001_initial.sql — users, sessions, months,
    │                       #   trips, paystubs, subscriptions
    └── web/                # Vite + React + TypeScript (Phase 1: placeholder)
```

## Phase 1 (this chunk) — DONE

- Scaffold: React + TypeScript frontend, Node/TypeScript backend, Postgres,
  structured for Render (`render.yaml`).
- Pay engine ported as pure TypeScript: §21.A.1 14-step pay scale (3 effective
  dates), per-diem stepping $2.75/$2.80/$2.85 (§22.A), MPRs (§21.D),
  premiums incl. 2x/2.5x/3.0x with the §21.U premium-base rule (MPR top-ups
  never earn premium), sit/boarding/A-pay ($4/TFP)/intl ($1.50)/reserve
  premium ($2.50 on flown/APSB TFP only), reassignment 1.5x (§10.R.4.g.1),
  delay (§21.J) and stranded (§21.N) tools, surface-DH estimate (§21.L).
- Tests prove the three worked examples total exactly: Trip 30030 $662.84,
  Trip 011397 $1,004.50, Trip 40033 $620.05.
- Subscription model scaffolded (no Stripe code): `subscriptions` table with a
  `comped` status + 100%-off promotion-code support, so close friends can be
  free (see `docs/billing.md`).

## Setup

```sh
npm install          # install all workspaces
npm test             # pay-engine test suite (vitest)
npm run build        # build api + web + pay-engine
npm run dev:api      # API on :3001 (needs DATABASE_URL for /health db check)
npm run dev:web      # Vite dev server on :5173, proxies /api to :3001
```

Local Postgres (optional, Phase 1 does not query it):

```sh
psql "$DATABASE_URL" -f apps/api/migrations/0001_initial.sql
```

## Sources of truth

- `../spec.md` — verified formulas, worked examples, Sera's decisions.
- `../research_notes/alaska-airlines-2022-cba-pay-rules-20261208-0607/report.md`
  — CBA pay rules with section numbers.
- `../research_notes/paystub-format-dec2026/report.md` — paystub format.
- `../your_files/make-it-rain-hosting-plan/make-it-rain-hosting-plan.pdf`
  — hosting plan (Render ~$13/mo; domain makeitrainpay.com).

## Phase 2 (next)

Full UI (upload → review → month totals, History, Contract, Paystub tabs),
real sign-in (username/password, per-account data), on-device screenshot OCR
(Tesseract.js), paystub reconciliation, Stripe subscriptions incl. the 100%-off
friends promotion code, deployment to Render on makeitrainpay.com, and Sera's
saved months migrated from the Muse artifact.
