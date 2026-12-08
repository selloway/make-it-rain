# Make It Rain — deployment guide (Phase 2)

How Sera takes the standalone app live on Render. Nothing here is
automated: every step below is a manual action in the Render dashboard
(or Porkbun, for the domain). No accounts have been created and nothing
has been deployed yet.

## What gets deployed

| Piece | Render type | Name |
|---|---|---|
| API (Express + Postgres) | Web Service (Node, 0.5c-512mb, $7/mo) | `make-it-rain-api` |
| Database | PostgreSQL 16 (0.1c-256mb, $6/mo) | `make-it-rain-db` |
| Web UI (Vite static) | Static Site (free) | `make-it-rain-web` |

Source of truth for all three: `render.yaml` in this repo.

## Step 1 — Render account + billing

1. Go to https://render.com and sign up (email or GitHub).
2. Add a payment method under **Account → Billing**. The API + database
   are paid plans (~$13/mo combined at current Render prices — re-check
   at signup); the static site is free.

## Step 2 — Get the code into a Git repo Render can read

Render Blueprints deploy from a Git repository (GitHub, GitLab, or
Bitbucket). If this folder isn't in a repo yet:

1. Create a repo (e.g. `make-it-rain`) on GitHub.
2. Push this `standalone/` folder's contents to it (repo root =
   `standalone/` root, so `render.yaml` is at the repo root).

## Step 3 — Create the Blueprint

1. In the Render dashboard: **New → Blueprint**.
2. Pick the repo from Step 2. Render reads `render.yaml` and shows the
   three resources (api web service, Postgres, static site).
3. Click **Apply**. Render provisions the database first, then builds
   the API and the web site. The first build takes a few minutes.

## Step 4 — Set environment variables

The Blueprint wires `DATABASE_URL` automatically (from the database).
Check/confirm these in the dashboard afterwards:

| Service | Variable | Value |
|---|---|---|
| `make-it-rain-api` | `NODE_ENV` | `production` (set by `render.yaml`) |
| `make-it-rain-api` | `DATABASE_URL` | auto-filled from `make-it-rain-db` |
| `make-it-rain-api` | `FRONTEND_URL` | the static site URL, e.g. `https://make-it-rain-web.onrender.com` — **update this to the real URL Render assigns** (the value in `render.yaml` is a placeholder guess). If it is wrong, the web UI's API calls will be blocked by CORS. |
| `make-it-rain-web` | `VITE_API_URL` | `https://make-it-rain-api.onrender.com/api` (set by `render.yaml`; note the `/api` suffix — the API routes mount under it). Baked into the web build at build time, so if Render assigns the API a different name, update this and let the static site rebuild. |

After changing an env var, Render redeploys the service automatically.

## Step 5 — Database migration (automatic)

The API runs the migrations itself on startup whenever `DATABASE_URL`
is set, so a fresh Blueprint deploy creates its tables with no manual
step. The migration is idempotent — every boot re-runs it safely. (It
was verified locally against a fresh PostgreSQL 16 database, twice in
a row, on Dec 8, 2026.)

Manual fallback, from your own computer with this repo checked out:

```bash
cd standalone
npm install
npm run build:api
DATABASE_URL='<paste the External Database URL from the Render dashboard
  → make-it-rain-db → Connections>' npm run migrate --workspace=@make-it-rain/api
```

Expected output:

```
applied 0001_initial.sql
applied 0002_profiles_credits.sql
migrations complete.
```

The migration is idempotent — running it again is safe. (It was
verified locally against a fresh PostgreSQL 16 database, twice in a
row, on Dec 8, 2026.)

## Step 6 — Verify /health

```bash
curl https://make-it-rain-api.onrender.com/health
```

Expected: `{"service":"make-it-rain-api","status":"ok","db":"ok"}`.
If `db` is `"unavailable"`, the API can't reach Postgres — check that
`DATABASE_URL` is set on the api service and that Step 5 ran against
the same database.

Then sign up in the web UI and confirm a trip prices correctly
(Trip 30030 at $43.78 should total $662.84).

## Step 7 — Point makeitrainpay.com at the static site (after buying it)

1. Buy `makeitrainpay.com` at Porkbun (~$11.81/yr, checked available
   Dec 7, 2026). Do not buy it until you're ready — nothing here
   depends on it.
2. In the Render dashboard: `make-it-rain-web` → **Settings →
   Custom Domains** → add `makeitrainpay.com` (and `www.makeitrainpay.com`
   if you want it).
3. Render shows the DNS records to add. In Porkbun, add them
   (typically an `A`/`ALIAS` or `CNAME` record pointing at Render).
4. Wait for DNS to propagate, then check `https://makeitrainpay.com`
   loads the app. Render provisions the TLS certificate automatically.

## Notes

- **Sessions** need no extra setup: auth is random 32-byte bearer
  tokens stored as SHA-256 hashes in Postgres, 30-day expiry
  (contract §2). There is no session secret to configure.
- **Backups**: Render's paid Postgres includes daily backups;
  confirm the retention in the dashboard when you create it.
- **Stripe is out of scope for this deploy.** New signups get a
  `comped` subscription row (free access) until Stripe lands in a
  later phase. See `docs/billing.md`.
- **Migrating Sera's saved months** from the Muse artifact: sign in to
  the artifact, run its `getstate` export, and POST the JSON to
  `/api/import` (see `PHASE2-CONTRACT.md` §5). The API accepts the
  export tolerantly (camelCase or snake_case fields, months as an array
  or keyed by bid month).

## Blocked on Sera (do not attempt without her)

- Render account + billing (Step 1).
- Domain purchase: `makeitrainpay.com`, ~$11.81/yr (Step 7).
- Stripe account + identity/bank verification + entity decision (sole
  proprietor vs LLC) + trial terms — later phase, not this deploy.
