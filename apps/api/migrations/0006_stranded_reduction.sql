-- Stranded-pay sit reduction (§21.N): 1.0 TFP per stranding where Sit Pay
-- was already paid for the same wait, so a saved trip reopens at the
-- same total it was priced at.
ALTER TABLE trips ADD COLUMN IF NOT EXISTS stranded_sit_reduction_tfp NUMERIC(4,1) NOT NULL DEFAULT 0;
