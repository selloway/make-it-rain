-- Step anniversary date (DOR, MM-DD): the step advances each year on
-- this date (§21.B), separate from the contract scale dates.
-- Null = no auto-advance.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS anniversary_date text;
