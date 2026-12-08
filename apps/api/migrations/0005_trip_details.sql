-- Trip details (legs, layovers, duty) so History stays meaningful after
-- Crew Access purges old trips. Parsed fields only — no names, no images.
ALTER TABLE trips ADD COLUMN IF NOT EXISTS details JSONB;
