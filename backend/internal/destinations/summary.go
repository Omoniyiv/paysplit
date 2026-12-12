package destinations

import (
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"paysplit/internal/auth"
	"paysplit/internal/httpx"
)

// LinkedRule is the split rule that feeds a wallet or beneficiary (each has at most one).
type LinkedRule struct {
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	Method        string    `json:"method"`
	AmountKobo    *int64    `json:"amount_kobo"`
	PercentageBps *int32    `json:"percentage_bps"`
	Priority      int16     `json:"priority"`
	Status        string    `json:"status"`
	UpdatedAt     time.Time `json:"updated_at"`
}

func (h *Handler) linkedRule(r *http.Request, column, id string) (*LinkedRule, error) {
	user, _ := auth.UserFrom(r.Context())
	var lr LinkedRule
	// column is one of two fixed names chosen in code below, never user input.
	err := h.Pool.QueryRow(r.Context(),
		`SELECT id, name, method, amount_kobo, percentage_bps, priority, status, updated_at
		   FROM split_rules WHERE user_id = $1 AND `+column+` = $2 AND archived_at IS NULL`, user.ID, id,
	).Scan(&lr.ID, &lr.Name, &lr.Method, &lr.AmountKobo, &lr.PercentageBps, &lr.Priority, &lr.Status, &lr.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &lr, nil
}

// WalletSummary: GET /api/wallets/{id}/summary : the wallet detail page (Figma "Dec Trip Fund").
func (h *Handler) WalletSummary(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	id, ok := idParam(r)
	if !ok {
		notFound(w)
		return
	}
	wl, err := scanWallet(h.Pool.QueryRow(ctx, walletSelect+` AND w.id = $2 GROUP BY w.id`, user.ID, id))
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w)
		return
	}
	if err != nil {
		internalError(w, "wallet summary", err)
		return
	}

	var allocated, movedOut int64
	if err := h.Pool.QueryRow(ctx, `
		SELECT
		  COALESCE((SELECT SUM(a.allocated_kobo) FROM split_allocations a
		              JOIN split_executions e ON e.id = a.execution_id
		             WHERE e.user_id = $1 AND a.wallet_id = $2 AND a.status = 'successful'), 0)::bigint,
		  COALESCE((SELECT SUM(amount_kobo) FROM wallet_withdrawals
		             WHERE user_id = $1 AND wallet_id = $2), 0)::bigint`, user.ID, id,
	).Scan(&allocated, &movedOut); err != nil {
		internalError(w, "wallet totals", err)
		return
	}
	rule, err := h.linkedRule(r, "wallet_id", id)
	if err != nil {
		internalError(w, "wallet linked rule", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"wallet": wl, "total_allocated_kobo": allocated, "total_moved_out_kobo": movedOut, "rule": rule,
	})
}

// BeneficiarySummary: GET /api/beneficiaries/{id}/summary : the beneficiary detail page (Figma "Funke Adebayo").
func (h *Handler) BeneficiarySummary(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	id, ok := idParam(r)
	if !ok {
		notFound(w)
		return
	}
	b, err := scanBeneficiary(h.Pool.QueryRow(ctx, beneficiarySelect+` AND id = $2`, user.ID, id))
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w)
		return
	}
	if err != nil {
		internalError(w, "beneficiary summary", err)
		return
	}

	// Money that reached them, or is on its way. Failed and refunded transfers don't count.
	var sent int64
	if err := h.Pool.QueryRow(ctx,
		`SELECT COALESCE(SUM(amount_kobo), 0)::bigint FROM transfers
		  WHERE user_id = $1 AND beneficiary_id = $2 AND status NOT IN ('failed', 'reversed')`, user.ID, id,
	).Scan(&sent); err != nil {
		internalError(w, "beneficiary totals", err)
		return
	}
	rule, err := h.linkedRule(r, "beneficiary_id", id)
	if err != nil {
		internalError(w, "beneficiary linked rule", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"beneficiary": b, "total_sent_kobo": sent, "rule": rule})
}
