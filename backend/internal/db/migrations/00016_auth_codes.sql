-- +goose Up
-- Figma sign-in windows: a 6-digit email code (verify email, reset password) and the Terms tick box.
ALTER TABLE users ADD COLUMN terms_accepted_at TIMESTAMPTZ;

CREATE TABLE email_codes (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose    TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
    code_hash  TEXT NOT NULL,                     -- never the code itself
    attempts   INTEGER NOT NULL DEFAULT 0,        -- wrong guesses; 5 and the code is dead
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX email_codes_lookup_idx ON email_codes(user_id, purpose, created_at DESC);

-- +goose Down
DROP TABLE email_codes;
ALTER TABLE users DROP COLUMN terms_accepted_at;
