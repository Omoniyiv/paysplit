-- +goose Up
CREATE TABLE users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    first_name          TEXT NOT NULL,
    last_name           TEXT NOT NULL,
    email               TEXT NOT NULL UNIQUE,
    password_hash       TEXT NOT NULL,
    email_verified_at   TIMESTAMPTZ,
    country             CHAR(2),
    phone               TEXT,
    kyc_status          TEXT NOT NULL DEFAULT 'not_started'
        CHECK (kyc_status IN ('not_started','in_progress','pending_review',
               'action_required','approved','rejected','reverification_required')),
    expected_salary_day SMALLINT CHECK (expected_salary_day BETWEEN 1 AND 31),
    role                TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE users;