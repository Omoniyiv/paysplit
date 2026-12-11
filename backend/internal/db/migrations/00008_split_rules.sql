


-- +goose Up
CREATE TABLE split_rules (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL REFERENCES users(id),
    name           TEXT NOT NULL,
    wallet_id      UUID REFERENCES wallets(id),
    beneficiary_id UUID REFERENCES beneficiaries(id),
    method         TEXT NOT NULL CHECK (method IN ('fixed','percentage')),
    amount_kobo    BIGINT CHECK (amount_kobo > 0),
    percentage_bps INTEGER CHECK (percentage_bps BETWEEN 1 AND 10000),
    priority       SMALLINT NOT NULL CHECK (priority BETWEEN 1 AND 10),
    status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused')),
    archived_at    TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- exactly one destination
    CHECK ((wallet_id IS NOT NULL) <> (beneficiary_id IS NOT NULL)),
    -- the value matches the method
    CHECK ((method = 'fixed'      AND amount_kobo IS NOT NULL AND percentage_bps IS NULL) OR
           (method = 'percentage' AND percentage_bps IS NOT NULL AND amount_kobo IS NULL))
);
CREATE UNIQUE INDEX split_rules_one_per_wallet
    ON split_rules(wallet_id) WHERE wallet_id IS NOT NULL AND archived_at IS NULL;
CREATE UNIQUE INDEX split_rules_one_per_beneficiary
    ON split_rules(beneficiary_id) WHERE beneficiary_id IS NOT NULL AND archived_at IS NULL;
CREATE INDEX split_rules_user_idx ON split_rules(user_id) WHERE archived_at IS NULL;

-- +goose Down
DROP TABLE split_rules;