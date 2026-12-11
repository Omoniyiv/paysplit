

-- +goose Up
CREATE TABLE split_executions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           UUID NOT NULL REFERENCES users(id),
    salary_payment_id UUID REFERENCES salary_payments(id),
    trigger           TEXT NOT NULL CHECK (trigger IN ('automatic','manual')),
    idempotency_key   TEXT,
    base_kobo         BIGINT NOT NULL CHECK (base_kobo >= 0),
    available_kobo    BIGINT NOT NULL CHECK (available_kobo >= 0),
    allocated_kobo    BIGINT NOT NULL DEFAULT 0
                        CHECK (allocated_kobo >= 0 AND allocated_kobo <= available_kobo),
    status            TEXT NOT NULL CHECK (status IN
                        ('successful','partially_completed','failed','pending','skipped')),
    note              TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (trigger = 'manual' OR salary_payment_id IS NOT NULL)
);
CREATE UNIQUE INDEX split_executions_one_automatic_per_payment
    ON split_executions(salary_payment_id) WHERE trigger = 'automatic';
CREATE UNIQUE INDEX split_executions_manual_key
    ON split_executions(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX split_executions_user_idx ON split_executions(user_id, created_at DESC);

CREATE TABLE split_allocations (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    execution_id          UUID NOT NULL REFERENCES split_executions(id),
    rule_id               UUID NOT NULL REFERENCES split_rules(id),
    rule_name             TEXT NOT NULL,
    destination_type      TEXT NOT NULL CHECK (destination_type IN ('wallet','beneficiary')),
    wallet_id             UUID REFERENCES wallets(id),
    beneficiary_id        UUID REFERENCES beneficiaries(id),
    destination_name      TEXT NOT NULL,
    priority              SMALLINT NOT NULL,
    method                TEXT NOT NULL,
    rule_value            BIGINT NOT NULL,
    requested_kobo        BIGINT NOT NULL,
    allocated_kobo        BIGINT NOT NULL DEFAULT 0 CHECK (allocated_kobo >= 0),
    available_before_kobo BIGINT NOT NULL,
    status                TEXT NOT NULL CHECK (status IN ('successful','pending','failed','skipped')),
    skip_reason           TEXT,
    ledger_transaction_id UUID REFERENCES ledger_transactions(id),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX split_allocations_execution_idx ON split_allocations(execution_id);

CREATE TABLE transfers (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID NOT NULL REFERENCES users(id),
    allocation_id      UUID NOT NULL UNIQUE REFERENCES split_allocations(id),
    beneficiary_id     UUID NOT NULL REFERENCES beneficiaries(id),
    amount_kobo        BIGINT NOT NULL CHECK (amount_kobo > 0),
    reference          TEXT NOT NULL UNIQUE,
    provider           TEXT,
    provider_reference TEXT,
    status             TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending','processing','success','failed','reversed')),
    attempts           INTEGER NOT NULL DEFAULT 0,
    last_error         TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX transfers_open_idx ON transfers(status) WHERE status IN ('pending','processing');

-- +goose Down
DROP TABLE transfers;
DROP TABLE split_allocations;
DROP TABLE split_executions;