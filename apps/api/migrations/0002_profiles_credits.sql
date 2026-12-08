-- Make It Rain — profiles + credited-TFP rows + trip lines (Phase 2).
-- Contract §1 (PHASE2-CONTRACT.md) plus the `lines` column the API adds
-- to trips (contract §2 note).
--
-- Run with: psql "$DATABASE_URL" -f migrations/0002_profiles_credits.sql
-- or: npm run migrate   (runs 0001 + 0002 in order, idempotent)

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

-- Priced breakdown from calculateTripPay, stored per trip (contract §2).
ALTER TABLE trips ADD COLUMN IF NOT EXISTS lines JSONB NOT NULL DEFAULT '[]'::jsonb;
