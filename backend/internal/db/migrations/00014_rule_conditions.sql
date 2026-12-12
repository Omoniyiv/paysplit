-- +goose Up
-- Figma "Create Split Rule": a qualifying-inflow condition and an execution mode for each rule.
ALTER TABLE split_rules
    ADD COLUMN condition_type TEXT NOT NULL DEFAULT 'any'
        CHECK (condition_type IN ('any', 'min_amount', 'sender')),
    ADD COLUMN condition_min_kobo BIGINT CHECK (condition_min_kobo > 0),
    ADD COLUMN condition_sender TEXT,
    ADD COLUMN execution_mode TEXT NOT NULL DEFAULT 'per_inflow'
        CHECK (execution_mode IN ('per_inflow', 'monthly_target')),
    ADD COLUMN monthly_target_kobo BIGINT CHECK (monthly_target_kobo > 0),
    -- each choice carries exactly the value it needs, and no other
    ADD CONSTRAINT split_rules_condition_value CHECK (
        ((condition_type = 'min_amount') = (condition_min_kobo IS NOT NULL)) AND
        ((condition_type = 'sender') = (condition_sender IS NOT NULL))),
    ADD CONSTRAINT split_rules_mode_value CHECK (
        (execution_mode = 'monthly_target') = (monthly_target_kobo IS NOT NULL));

-- Who sent each salary (from the provider), so sender conditions can be checked.
ALTER TABLE salary_payments ADD COLUMN payer_name TEXT;

-- +goose Down
ALTER TABLE salary_payments DROP COLUMN payer_name;
ALTER TABLE split_rules
    DROP CONSTRAINT split_rules_mode_value,
    DROP CONSTRAINT split_rules_condition_value,
    DROP COLUMN monthly_target_kobo,
    DROP COLUMN execution_mode,
    DROP COLUMN condition_sender,
    DROP COLUMN condition_min_kobo,
    DROP COLUMN condition_type;
