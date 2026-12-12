-- +goose Up
-- Money moved OUT of a wallet, back to the user's salary account ("Money out").
-- The ledger holds the real movement; this table makes it easy to list and to make it happen at most once.
CREATE TABLE wallet_withdrawals (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id               UUID NOT NULL REFERENCES users(id),
    wallet_id             UUID NOT NULL REFERENCES wallets(id),
    amount_kobo           BIGINT NOT NULL CHECK (amount_kobo > 0),
    idempotency_key       TEXT NOT NULL,
    ledger_transaction_id UUID NOT NULL REFERENCES ledger_transactions(id),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, idempotency_key)
);
CREATE INDEX wallet_withdrawals_user_idx ON wallet_withdrawals(user_id, created_at DESC);

-- +goose Down
DROP TABLE wallet_withdrawals;
