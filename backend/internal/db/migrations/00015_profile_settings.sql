-- +goose Up
-- Figma "Profile & Setting": salary income source, email notification switches,
-- when the password last changed, and a profile photo.
ALTER TABLE users
    ADD COLUMN employer                TEXT CHECK (char_length(employer) BETWEEN 1 AND 100),
    ADD COLUMN expected_salary_kobo    BIGINT CHECK (expected_salary_kobo > 0),
    ADD COLUMN password_changed_at     TIMESTAMPTZ,
    ADD COLUMN notify_salary_received  BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN notify_split_summary    BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN notify_transfer_receipt BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN notify_transfer_failed  BOOLEAN NOT NULL DEFAULT true;

-- One small photo per user, kept in the database (no extra storage service to pay for).
-- The browser shrinks the picture to 256x256 before uploading, so each is only a few KB.
CREATE TABLE user_photos (
    user_id      UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png')),
    data         BYTEA NOT NULL CHECK (octet_length(data) <= 307200),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE user_photos;
ALTER TABLE users
    DROP COLUMN notify_transfer_failed,
    DROP COLUMN notify_transfer_receipt,
    DROP COLUMN notify_split_summary,
    DROP COLUMN notify_salary_received,
    DROP COLUMN password_changed_at,
    DROP COLUMN expected_salary_kobo,
    DROP COLUMN employer;
