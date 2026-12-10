

-- +goose Up
CREATE TABLE kyc_verifications (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id          UUID NOT NULL REFERENCES users(id),
    provider         TEXT NOT NULL,
    id_type          TEXT NOT NULL CHECK (id_type IN ('bvn','nin')),
    id_number_masked TEXT NOT NULL,
    status           TEXT NOT NULL CHECK (status IN ('approved','rejected','provider_error')),
    liveness_passed  BOOLEAN,
    liveness_score   NUMERIC(6,2),
    selfie_matched   BOOLEAN,
    match_confidence NUMERIC(6,2),
    failure_reason   TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX kyc_verifications_user_idx ON kyc_verifications(user_id, created_at DESC);

-- +goose Down
DROP TABLE kyc_verifications;