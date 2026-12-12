package destinations

import (
	"errors"
	"net/http"
	"regexp"

	"github.com/jackc/pgx/v5"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
	"paysplit/internal/ledger"
)

var withdrawKeyPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{8,100}$`)

type withdrawInput struct {
	AmountKobo     int64  `json:"amount_kobo"`
	IdempotencyKey string `json:"idempotency_key"`
}

// Withdraw moves money from one of the user's wallets back to their salary account ("Money out").
// POST /api/wallets/{id}/withdraw  {amount_kobo, idempotency_key}
//
// Village picture: taking baskets out of the family storehouse and back to the main store,
// written in the record book as one balanced line pair. The same tally stick never pays twice.
func (h *Handler) Withdraw(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	walletID, ok := idParam(r)
	if !ok {
		notFound(w)
		return
	}

	var in withdrawInput
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	errs := map[string]string{}
	if in.AmountKobo <= 0 {
		errs["amount_kobo"] = "Enter an amount greater than zero."
	}
	if !withdrawKeyPattern.MatchString(in.IdempotencyKey) {
		errs["idempotency_key"] = "A valid idempotency key is required."
	}
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		internalError(w, "begin withdraw", err)
		return
	}
	defer tx.Rollback(ctx)

	// Hold the user's row: splits and other withdrawals for this user wait their turn,
	// so two of them can never both spend the same naira.
	var salaryLedgerID string
	err = tx.QueryRow(ctx,
		`SELECT sa.ledger_account_id FROM users u JOIN salary_accounts sa ON sa.user_id = u.id
		  WHERE u.id = $1 FOR UPDATE OF u`, user.ID).Scan(&salaryLedgerID)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusConflict, "no_salary_account", "Open your salary account first.")
		return
	}
	if err != nil {
		internalError(w, "lock user for withdraw", err)
		return
	}

	// Same tally stick as before? Return the earlier result and move nothing.
	var existingID string
	var existingAmount int64
	err = tx.QueryRow(ctx,
		`SELECT id, amount_kobo FROM wallet_withdrawals WHERE user_id = $1 AND idempotency_key = $2`,
		user.ID, in.IdempotencyKey).Scan(&existingID, &existingAmount)
	if err == nil {
		h.writeWithdrawal(w, r, http.StatusOK, walletID, existingID, existingAmount, true)
		return
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		internalError(w, "check withdraw key", err)
		return
	}

	var walletLedgerID, walletName string
	err = tx.QueryRow(ctx,
		`SELECT ledger_account_id, name FROM wallets
		  WHERE id = $1 AND user_id = $2 AND archived_at IS NULL`, walletID, user.ID,
	).Scan(&walletLedgerID, &walletName)
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w)
		return
	}
	if err != nil {
		internalError(w, "load wallet for withdraw", err)
		return
	}

	balance, err := ledger.Balance(ctx, tx, walletLedgerID)
	if err != nil {
		internalError(w, "wallet balance", err)
		return
	}
	if in.AmountKobo > balance {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "insufficient_funds",
			"That's more than this wallet holds.")
		return
	}

	ledgerTxID, err := ledger.Post(ctx, tx, ledger.Posting{
		Reference:   "wallet_withdrawal:" + user.ID + ":" + in.IdempotencyKey,
		Kind:        "wallet_to_salary",
		Description: "Moved from wallet " + walletName + " to salary account",
		Entries: []ledger.Entry{
			{AccountID: walletLedgerID, Direction: ledger.Debit, AmountKobo: in.AmountKobo},  // wallet goes down
			{AccountID: salaryLedgerID, Direction: ledger.Credit, AmountKobo: in.AmountKobo}, // salary goes up
		},
	})
	if err != nil {
		internalError(w, "post withdraw", err)
		return
	}

	var id string
	if err := tx.QueryRow(ctx,
		`INSERT INTO wallet_withdrawals (user_id, wallet_id, amount_kobo, idempotency_key, ledger_transaction_id)
		 VALUES ($1, $2, $3, $4, $5) RETURNING id`,
		user.ID, walletID, in.AmountKobo, in.IdempotencyKey, ledgerTxID).Scan(&id); err != nil {
		internalError(w, "record withdraw", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		internalError(w, "commit withdraw", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "wallet.withdrawn", r)
	h.writeWithdrawal(w, r, http.StatusCreated, walletID, id, in.AmountKobo, false)
}

func (h *Handler) writeWithdrawal(w http.ResponseWriter, r *http.Request, status int, walletID, id string, amount int64, duplicate bool) {
	user, _ := auth.UserFrom(r.Context())
	var balance int64
	_ = h.Pool.QueryRow(r.Context(),
		`SELECT COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount_kobo ELSE -e.amount_kobo END), 0)
		   FROM wallets wl LEFT JOIN ledger_entries e ON e.account_id = wl.ledger_account_id
		  WHERE wl.id = $1 AND wl.user_id = $2`, walletID, user.ID).Scan(&balance)
	httpx.WriteJSON(w, status, map[string]any{
		"id": id, "amount_kobo": amount, "duplicate": duplicate, "wallet_balance_kobo": balance,
	})
}
