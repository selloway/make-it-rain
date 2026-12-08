-- Make It Rain — initial schema (Phase 1).
-- Phase 2 wires these tables to the API. Mirrors the Muse artifact's data
-- model (accounts, months, trips, paystubs) so Sera's saved months can
-- migrate across. No names are stored from screenshots — only parsed pay
-- fields, per the privacy rule in the spec.
--
-- Run with: psql "$DATABASE_URL" -f migrations/0001_initial.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username CITEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_token_hash_idx ON sessions (token_hash);

CREATE TABLE IF NOT EXISTS months (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Bid month, e.g. '2026-11'.
  bid_month TEXT NOT NULL,
  -- Per-TFP step rate in effect for the month (or a custom rate).
  rate NUMERIC(8, 2) NOT NULL,
  -- Net-pay percentage the user picked for the month (e.g. 60).
  net_pct NUMERIC(5, 2) NOT NULL DEFAULT 60,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, bid_month)
);

CREATE TABLE IF NOT EXISTS trips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  month_id UUID NOT NULL REFERENCES months (id) ON DELETE CASCADE,
  trip_number TEXT NOT NULL,
  trip_date DATE NOT NULL,
  -- Parsed pay fields only (no names, no raw screenshot text).
  base_tfp NUMERIC(6, 1) NOT NULL,
  mpr_top_up_tfp NUMERIC(6, 1) NOT NULL DEFAULT 0,
  sits INT NOT NULL DEFAULT 0,
  boardings INT NOT NULL DEFAULT 0,
  tafb_minutes INT NOT NULL DEFAULT 0,
  premium_multiplier NUMERIC(3, 1) NOT NULL DEFAULT 1,
  premium_base_tfp NUMERIC(6, 1),
  a_pay_tfp NUMERIC(6, 1) NOT NULL DEFAULT 0,
  intl_tfp NUMERIC(6, 1) NOT NULL DEFAULT 0,
  reserve_flown_tfp NUMERIC(6, 1) NOT NULL DEFAULT 0,
  block_delay_minutes INT NOT NULL DEFAULT 0,
  ground_delay_minutes INT NOT NULL DEFAULT 0,
  stranded_minutes INT NOT NULL DEFAULT 0,
  -- Cached computed total (dollars), priced by @make-it-rain/pay-engine.
  total_cents INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trips_month_id_idx ON trips (month_id);

CREATE TABLE IF NOT EXISTS paystubs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- The trip month the stub covers (pay lags trips by a month by default).
  trip_month TEXT NOT NULL,
  -- The pay month printed on the stub, when known.
  pay_month TEXT,
  -- Parsed earnings lines only (description, rate, hours, amount) — no names/IDs.
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_gross_cents INT,
  total_net_cents INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, trip_month)
);

-- Subscriptions (billing model, Phase 2 — no Stripe wiring in Phase 1).
-- Plan decided Dec 7: launch $2–3/mo, starting at $2 founding (locked for
-- early users). Sera also wants a discount code that makes the subscription
-- FREE for close friends: a Stripe promotion code for a 100%-off coupon.
-- A comped subscription is a first-class state, not a hack: status 'comped',
-- discount_percent 100, effective price $0. Access checks treat 'comped'
-- exactly like 'active'/'trialing'. A comped user needs no Stripe
-- subscription object (or a $0 one via the 100%-off coupon — Phase 2 picks).
CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'canceled', 'comped')),
  -- Plan price in cents before any discount (200 = $2/mo founding).
  plan_price_cents INT NOT NULL DEFAULT 200,
  interval TEXT NOT NULL DEFAULT 'month' CHECK (interval IN ('month', 'year')),
  -- Stripe references (NULL for comped users with no Stripe subscription).
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  stripe_promotion_code_id TEXT,
  -- Human-readable code the user redeemed, e.g. the friends code. NULL if none.
  promotion_code TEXT,
  -- Percent off applied (100 for the friends code).
  discount_percent INT NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100),
  current_period_end TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);
CREATE INDEX IF NOT EXISTS subscriptions_status_idx ON subscriptions (status);
