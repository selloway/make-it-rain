-- Saved-trip editor: remember manual corrections and reassignment inputs
-- so reopening a trip restores the exact figures that priced it.
ALTER TABLE trips ADD COLUMN IF NOT EXISTS manually_edited BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS reassignment_actual_tfp NUMERIC(6,1);
ALTER TABLE trips ADD COLUMN IF NOT EXISTS reassignment_scheduled_tfp NUMERIC(6,1);
