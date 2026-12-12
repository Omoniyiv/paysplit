

-- +goose Up
ALTER TABLE transfers
    ADD COLUMN beneficiary_name TEXT,
    ADD COLUMN bank_code        TEXT,
    ADD COLUMN bank_name        TEXT,
    ADD COLUMN account_number   TEXT,
    ADD COLUMN account_name     TEXT,
    ADD COLUMN narration        TEXT;

-- Existing transfers: copy from the beneficiary as it is now (the best we can do for old rows).
UPDATE transfers t
   SET beneficiary_name = b.name, bank_code = b.bank_code, bank_name = b.bank_name,
       account_number = b.account_number, account_name = b.account_name, narration = b.narration
  FROM beneficiaries b
 WHERE b.id = t.beneficiary_id;

ALTER TABLE transfers
    ALTER COLUMN beneficiary_name SET NOT NULL,
    ALTER COLUMN bank_code        SET NOT NULL,
    ALTER COLUMN bank_name        SET NOT NULL,
    ALTER COLUMN account_number   SET NOT NULL;

-- +goose Down
ALTER TABLE transfers
    DROP COLUMN narration, DROP COLUMN account_name, DROP COLUMN account_number,
    DROP COLUMN bank_name, DROP COLUMN bank_code, DROP COLUMN beneficiary_name;