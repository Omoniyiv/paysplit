

-- +goose Up
CREATE TABLE wallets (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           UUID NOT NULL REFERENCES users(id),
    name              TEXT NOT NULL,
    category          TEXT NOT NULL CHECK (category IN
                        ('savings','emergency','rent','bills','education','travel','investment','other')),
    target_kobo       BIGINT CHECK (target_kobo > 0),
    description       TEXT,
    ledger_account_id UUID NOT NULL UNIQUE REFERENCES ledger_accounts(id),
    archived_at       TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX wallets_user_idx ON wallets(user_id) WHERE archived_at IS NULL;

CREATE TABLE beneficiaries (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL REFERENCES users(id),
    name           TEXT NOT NULL,
    category       TEXT NOT NULL CHECK (category IN
                     ('family','personal','rent','utilities','education','bills','other')),
    bank_code      TEXT NOT NULL,
    bank_name      TEXT NOT NULL,
    account_number TEXT NOT NULL CHECK (account_number ~ '^[0-9]{10}$'),
    account_name   TEXT,
    narration      TEXT,
    archived_at    TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX beneficiaries_one_per_account
    ON beneficiaries(user_id, bank_code, account_number) WHERE archived_at IS NULL;

-- +goose Down
DROP TABLE beneficiaries;
DROP TABLE wallets;