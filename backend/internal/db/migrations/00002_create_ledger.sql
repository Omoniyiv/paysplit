-- +goose Up
CREATE TABLE ledger_accounts (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID REFERENCES users(id),
    kind        TEXT NOT NULL CHECK (kind IN
                  ('system_bank','system_payouts_pending','user_salary','user_wallet')),
    normal_side TEXT NOT NULL CHECK (normal_side IN ('debit','credit')),
    currency    CHAR(3) NOT NULL DEFAULT 'NGN',
    name        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_salary_account_per_user
    ON ledger_accounts(user_id) WHERE kind = 'user_salary';
CREATE UNIQUE INDEX one_system_account_per_kind
    ON ledger_accounts(kind) WHERE user_id IS NULL;

CREATE TABLE ledger_transactions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference   TEXT NOT NULL UNIQUE,
    kind        TEXT NOT NULL CHECK (kind IN
                  ('salary_received','wallet_allocation','payout_reserved',
                   'payout_settled','payout_reversed','wallet_to_salary')),
    description TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ledger_entries (
    id             BIGSERIAL PRIMARY KEY,
    transaction_id UUID NOT NULL REFERENCES ledger_transactions(id),
    account_id     UUID NOT NULL REFERENCES ledger_accounts(id),
    direction      TEXT NOT NULL CHECK (direction IN ('debit','credit')),
    amount_kobo    BIGINT NOT NULL CHECK (amount_kobo > 0),
    currency       CHAR(3) NOT NULL DEFAULT 'NGN',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ledger_entries_account_idx ON ledger_entries(account_id);
CREATE INDEX ledger_entries_transaction_idx ON ledger_entries(transaction_id);

-- Rule 1: the book is written in ink. No line can be changed or erased.
-- +goose StatementBegin
CREATE FUNCTION forbid_ledger_change() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'ledger records are append-only';
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

CREATE TRIGGER ledger_entries_append_only
    BEFORE UPDATE OR DELETE ON ledger_entries
    FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
CREATE TRIGGER ledger_transactions_append_only
    BEFORE UPDATE OR DELETE ON ledger_transactions
    FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();

-- Rule 2: debits must equal credits, checked when the transaction is saved.
-- +goose StatementBegin
CREATE FUNCTION check_transaction_balanced() RETURNS trigger AS $$
DECLARE
    net BIGINT;
BEGIN
    SELECT COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_kobo ELSE -amount_kobo END), 0)
      INTO net
      FROM ledger_entries
     WHERE transaction_id = NEW.transaction_id;
    IF net <> 0 THEN
        RAISE EXCEPTION 'ledger transaction % is unbalanced by % kobo', NEW.transaction_id, net;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

CREATE CONSTRAINT TRIGGER ledger_entries_balanced
    AFTER INSERT ON ledger_entries
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION check_transaction_balanced();

-- The village's own pages, created once.
INSERT INTO ledger_accounts (kind, normal_side, name) VALUES
    ('system_bank', 'debit', 'Paystack balance'),
    ('system_payouts_pending', 'credit', 'Payouts in flight');

-- +goose Down
DROP TABLE ledger_entries;
DROP TABLE ledger_transactions;
DROP TABLE ledger_accounts;
DROP FUNCTION check_transaction_balanced();
DROP FUNCTION forbid_ledger_change();