

package destinations

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
	"paysplit/internal/ledger"
)

var walletCategories = map[string]bool{
	"savings": true, "emergency": true, "rent": true, "bills": true,
	"education": true, "travel": true, "investment": true, "other": true,
}

// Accent colours a user may pick for a wallet card (Figma "Accent Color"). Must match migration 00013.
var walletColors = map[string]bool{
	"green": true, "orange": true, "purple": true, "blue": true,
	"teal": true, "pink": true, "amber": true, "slate": true,
}

type Wallet struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Category    string    `json:"category"`
	TargetKobo  *int64    `json:"target_kobo"`
	Description *string   `json:"description"`
	AccentColor *string   `json:"accent_color"`
	BalanceKobo int64     `json:"balance_kobo"`
	CreatedAt   time.Time `json:"created_at"`
}

type walletInput struct {
	Name        string  `json:"name"`
	Category    string  `json:"category"`
	TargetKobo  *int64  `json:"target_kobo"`
	Description *string `json:"description"`
	AccentColor *string `json:"accent_color"`
}

func (in *walletInput) validate() map[string]string {
	errs := map[string]string{}
	name, ok := cleanText(in.Name, 60)
	if !ok {
		errs["name"] = "Wallet name is required (up to 60 characters)."
	}
	in.Name = name

	in.Category = strings.ToLower(strings.TrimSpace(in.Category))
	if !walletCategories[in.Category] {
		errs["category"] = "Choose a category."
	}
	if in.TargetKobo != nil && *in.TargetKobo <= 0 {
		errs["target_kobo"] = "Target must be a positive amount."
	}
	desc, ok := optionalText(in.Description, 200)
	if !ok {
		errs["description"] = "Description can be up to 200 characters."
	}
	in.Description = desc
	if in.AccentColor != nil {
		c := strings.ToLower(strings.TrimSpace(*in.AccentColor))
		switch {
		case c == "":
			in.AccentColor = nil
		case walletColors[c]:
			in.AccentColor = &c
		default:
			errs["accent_color"] = "Choose one of the colours."
		}
	}
	return errs
}

// Every wallet query starts here: only this user's, only not archived, balance summed from the ledger.
const walletSelect = `
SELECT w.id, w.name, w.category, w.target_kobo, w.description, w.accent_color, w.created_at,
       COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount_kobo ELSE -e.amount_kobo END), 0)
  FROM wallets w
  LEFT JOIN ledger_entries e ON e.account_id = w.ledger_account_id
 WHERE w.user_id = $1 AND w.archived_at IS NULL`

type scanner interface{ Scan(dest ...any) error }

func scanWallet(s scanner) (Wallet, error) {
	var wl Wallet
	err := s.Scan(&wl.ID, &wl.Name, &wl.Category, &wl.TargetKobo, &wl.Description, &wl.AccentColor, &wl.CreatedAt, &wl.BalanceKobo)
	return wl, err
}

func (h *Handler) ListWallets(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	rows, err := h.Pool.Query(r.Context(), walletSelect+` GROUP BY w.id ORDER BY w.created_at`, user.ID)
	if err != nil {
		internalError(w, "list wallets", err)
		return
	}
	defer rows.Close()

	list := []Wallet{}
	for rows.Next() {
		wl, err := scanWallet(rows)
		if err != nil {
			internalError(w, "scan wallet", err)
			return
		}
		list = append(list, wl)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "list wallets", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, list)
}

func (h *Handler) GetWallet(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(r)
	if !ok {
		notFound(w)
		return
	}
	h.writeWallet(w, r, http.StatusOK, id)
}

func (h *Handler) writeWallet(w http.ResponseWriter, r *http.Request, status int, id string) {
	user, _ := auth.UserFrom(r.Context())
	wl, err := scanWallet(h.Pool.QueryRow(r.Context(), walletSelect+` AND w.id = $2 GROUP BY w.id`, user.ID, id))
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w)
		return
	}
	if err != nil {
		internalError(w, "get wallet", err)
		return
	}
	httpx.WriteJSON(w, status, wl)
}

func (h *Handler) CreateWallet(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	var in walletInput
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	if errs := in.validate(); len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		internalError(w, "begin create wallet", err)
		return
	}
	defer tx.Rollback(ctx)

	var ledgerID, walletID string
	if err := tx.QueryRow(ctx,
		`INSERT INTO ledger_accounts (user_id, kind, normal_side, name)
		 VALUES ($1, 'user_wallet', 'credit', $2) RETURNING id`,
		user.ID, "Wallet: "+in.Name).Scan(&ledgerID); err != nil {
		internalError(w, "create wallet ledger account", err)
		return
	}
	if err := tx.QueryRow(ctx,
		`INSERT INTO wallets (user_id, name, category, target_kobo, description, ledger_account_id, accent_color)
		 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
		user.ID, in.Name, in.Category, in.TargetKobo, in.Description, ledgerID, in.AccentColor).Scan(&walletID); err != nil {
		internalError(w, "create wallet", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		internalError(w, "commit create wallet", err)
		return
	}

	audit.Record(ctx, h.Pool, &user.ID, "wallet.created", r)
	h.writeWallet(w, r, http.StatusCreated, walletID)
}

func (h *Handler) UpdateWallet(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	id, ok := idParam(r)
	if !ok {
		notFound(w)
		return
	}

	var in walletInput
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	if errs := in.validate(); len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	tag, err := h.Pool.Exec(ctx,
		`UPDATE wallets SET name = $3, category = $4, target_kobo = $5, description = $6, accent_color = $7,
		        updated_at = now()
		  WHERE id = $1 AND user_id = $2 AND archived_at IS NULL`,
		id, user.ID, in.Name, in.Category, in.TargetKobo, in.Description, in.AccentColor)
	if err != nil {
		internalError(w, "update wallet", err)
		return
	}
	if tag.RowsAffected() == 0 {
		notFound(w)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "wallet.updated", r)
	h.writeWallet(w, r, http.StatusOK, id)
}

func (h *Handler) DeleteWallet(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	id, ok := idParam(r)
	if !ok {
		notFound(w)
		return
	}

	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		internalError(w, "begin delete wallet", err)
		return
	}
	defer tx.Rollback(ctx)

	var ledgerID string
	err = tx.QueryRow(ctx,
		`SELECT ledger_account_id FROM wallets
		  WHERE id = $1 AND user_id = $2 AND archived_at IS NULL FOR UPDATE`,
		id, user.ID).Scan(&ledgerID)
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w)
		return
	}
	if err != nil {
		internalError(w, "load wallet", err)
		return
	}

	var hasRule bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM split_rules WHERE wallet_id = $1 AND archived_at IS NULL)`,
		id).Scan(&hasRule); err != nil {
		internalError(w, "check wallet rule", err)
		return
	}
	if hasRule {
		httpx.WriteError(w, http.StatusConflict, "has_split_rule",
			"Delete this wallet's split rule before removing the wallet.")
		return
	}

	balance, err := ledger.Balance(ctx, tx, ledgerID)
	if err != nil {
		internalError(w, "wallet balance", err)
		return
	}
	if balance != 0 {
		httpx.WriteError(w, http.StatusConflict, "wallet_not_empty",
			"Move the money out of this wallet before removing it.")
		return
	}

	if _, err := tx.Exec(ctx, `UPDATE wallets SET archived_at = now() WHERE id = $1`, id); err != nil {
		internalError(w, "archive wallet", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		internalError(w, "commit delete wallet", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "wallet.archived", r)
	w.WriteHeader(http.StatusNoContent)
}