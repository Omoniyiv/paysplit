


-- +goose Up
ALTER TABLE transfers DROP CONSTRAINT transfers_status_check;
ALTER TABLE transfers ADD CONSTRAINT transfers_status_check
    CHECK (status IN ('pending','processing','awaiting_authorization','success','failed','reversed'));
ALTER TABLE transfers ADD COLUMN fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (fee_kobo >= 0);
ALTER TABLE transfers ADD COLUMN next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE transfers ADD COLUMN completed_at TIMESTAMPTZ;

DROP INDEX transfers_open_idx;
CREATE INDEX transfers_due_idx ON transfers(next_attempt_at) WHERE status IN ('pending','processing');

-- +goose Down
DROP INDEX transfers_due_idx;
CREATE INDEX transfers_open_idx ON transfers(status) WHERE status IN ('pending','processing');
ALTER TABLE transfers DROP COLUMN completed_at;
ALTER TABLE transfers DROP COLUMN next_attempt_at;
ALTER TABLE transfers DROP COLUMN fee_kobo;
ALTER TABLE transfers DROP CONSTRAINT transfers_status_check;
ALTER TABLE transfers ADD CONSTRAINT transfers_status_check
    CHECK (status IN ('pending','processing','success','failed','reversed'));