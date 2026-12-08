-- Recovery codes (Dec 8, 2026): one-time code shown at signup, stored
-- hashed, used to reset a forgotten password. Nullable so accounts
-- created before this migration get a code issued on next sign-in.
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_code_hash TEXT;
