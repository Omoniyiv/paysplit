

-- +goose Up
ALTER TABLE ledger_accounts DROP CONSTRAINT ledger_accounts_kind_check;
ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_accounts_kind_check
    CHECK (kind IN ('system_bank','system_payouts_pending','system_provider_fees','user_salary','user_wallet'));

INSERT INTO ledger_accounts (kind, normal_side, name)
VALUES ('system_provider_fees', 'debit', 'Payment provider fees');

CREATE TABLE salary_payments (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id               UUID NOT NULL REFERENCES users(id),
    salary_account_id     UUID NOT NULL REFERENCES salary_accounts(id),
    provider              TEXT NOT NULL,
    provider_reference    TEXT NOT NULL,
    account_number        TEXT,
    amount_kobo           BIGINT NOT NULL CHECK (amount_kobo > 0),
    settled_kobo          BIGINT NOT NULL CHECK (settled_kobo > 0 AND settled_kobo <= amount_kobo),
    currency              CHAR(3) NOT NULL DEFAULT 'NGN',
    simulated             BOOLEAN NOT NULL DEFAULT false,
    ledger_transaction_id UUID REFERENCES ledger_transactions(id),
    received_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (provider, provider_reference)
);
CREATE INDEX salary_payments_user_idx ON salary_payments(user_id, received_at DESC);

-- +goose Down
DROP TABLE salary_payments;
DELETE FROM ledger_accounts WHERE kind = 'system_provider_fees';
ALTER TABLE ledger_accounts DROP CONSTRAINT ledger_accounts_kind_check;
ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_accounts_kind_check
    CHECK (kind IN ('system_bank','system_payouts_pending','user_salary','user_wallet'));