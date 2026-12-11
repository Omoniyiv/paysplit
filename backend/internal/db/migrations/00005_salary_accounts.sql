

-- +goose Up
CREATE TABLE salary_accounts (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                  UUID NOT NULL UNIQUE REFERENCES users(id),
    provider                 TEXT NOT NULL,
    provider_reference       TEXT NOT NULL UNIQUE,
    provider_reservation_ref TEXT,
    account_name             TEXT NOT NULL,
    currency                 CHAR(3) NOT NULL DEFAULT 'NGN',
    ledger_account_id        UUID NOT NULL UNIQUE REFERENCES ledger_accounts(id),
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE salary_account_numbers (
    salary_account_id UUID NOT NULL REFERENCES salary_accounts(id),
    bank_name         TEXT NOT NULL,
    bank_code         TEXT NOT NULL,
    account_number    TEXT NOT NULL UNIQUE,
    PRIMARY KEY (salary_account_id, account_number)
);

-- +goose Down
DROP TABLE salary_account_numbers;
DROP TABLE salary_accounts;