-- +goose Up
-- Figma "Create New Wallet": the user can pick an accent colour for the wallet card.
ALTER TABLE wallets ADD COLUMN accent_color TEXT
    CHECK (accent_color IN ('green','orange','purple','blue','teal','pink','amber','slate'));

-- +goose Down
ALTER TABLE wallets DROP COLUMN accent_color;
