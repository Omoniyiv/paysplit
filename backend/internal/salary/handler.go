


package salary

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
	"paysplit/internal/kyc"
	"paysplit/internal/ledger"
	"paysplit/internal/payments"
)

type Handler struct {
	Pool     *pgxpool.Pool
	Payments payments.Provider
	Location *time.Location
}

type bankAccount struct {
	BankName      string `json:"bank_name"`
	BankCode      string `json:"bank_code"`
	AccountNumber string `json:"account_number"`
}

type account struct {
	AccountName  string        `json:"account_name"`
	Currency     string        `json:"currency"`
	BalanceKobo  int64         `json:"balance_kobo"`
	BankAccounts []bankAccount `json:"bank_accounts"`
}

// ---------- View ----------

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	acc, err := h.loadAccount(ctx, user.ID)
	if err != nil {
		internalError(w, "load salary account", err)
		return
	}

	var day *int16
	if err := h.Pool.QueryRow(ctx,
		`SELECT expected_salary_day FROM users WHERE id = $1`, user.ID).Scan(&day); err != nil {
		internalError(w, "load salary day", err)
		return
	}

	resp := map[string]any{"account": acc, "expected_salary_day": nil, "next_expected_salary_date": nil}
	if day != nil {
		resp["expected_salary_day"] = *day
		resp["next_expected_salary_date"] = NextExpectedDate(int(*day), time.Now().In(h.Location)).Format("2006-01-02")
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
}

// loadAccount returns nil (and no error) when the user has no salary account yet.
func (h *Handler) loadAccount(ctx context.Context, userID string) (*account, error) {
	var a account
	var id, ledgerID string
	err := h.Pool.QueryRow(ctx,
		`SELECT id, account_name, currency, ledger_account_id FROM salary_accounts WHERE user_id = $1`,
		userID,
	).Scan(&id, &a.AccountName, &a.Currency, &ledgerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	rows, err := h.Pool.Query(ctx,
		`SELECT bank_name, bank_code, account_number
		   FROM salary_account_numbers WHERE salary_account_id = $1 ORDER BY bank_name`,
		id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var b bankAccount
		if err := rows.Scan(&b.BankName, &b.BankCode, &b.AccountNumber); err != nil {
			return nil, err
		}
		a.BankAccounts = append(a.BankAccounts, b)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	a.BalanceKobo, err = ledger.Balance(ctx, h.Pool, ledgerID)
	if err != nil {
		return nil, err
	}
	return &a, nil
}

// ---------- Open the account ----------

type provisionRequest struct {
	IDType   string `json:"id_type"`
	IDNumber string `json:"id_number"`
}

// Provision opens the user's salary account. Safe to call twice: the second call returns the first account.
func (h *Handler) Provision(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	if h.Payments == nil {
		httpx.WriteError(w, http.StatusServiceUnavailable, "provider_unavailable",
			"Salary accounts are temporarily unavailable.")
		return
	}

	var req provisionRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	idType := strings.ToLower(strings.TrimSpace(req.IDType))
	idNumber := strings.TrimSpace(req.IDNumber)
	if (idType != "bvn" && idType != "nin") || !kyc.ValidIDNumber(idNumber) {
		httpx.WriteValidation(w, map[string]string{"id_number": "Enter the 11-digit BVN or NIN you verified with."})
		return
	}

	// The number must belong to the identity that passed KYC.
	var verifiedType, verifiedMasked string
	err := h.Pool.QueryRow(ctx,
		`SELECT id_type, id_number_masked FROM kyc_verifications
		  WHERE user_id = $1 AND status = 'approved'
		  ORDER BY created_at DESC LIMIT 1`,
		user.ID,
	).Scan(&verifiedType, &verifiedMasked)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusForbidden, "kyc_required", "Complete identity verification first.")
		return
	}
	if err != nil {
		internalError(w, "load verified identity", err)
		return
	}
	if verifiedType != idType || verifiedMasked != kyc.Mask(idNumber) {
		httpx.WriteValidation(w, map[string]string{
			"id_number": "This doesn't match the BVN/NIN you verified your identity with.",
		})
		return
	}

	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		internalError(w, "begin provision", err)
		return
	}
	defer tx.Rollback(ctx)

	// Hold this user's row: a double-click waits here instead of opening two accounts.
	if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, user.ID); err != nil {
		internalError(w, "lock user", err)
		return
	}
	var exists bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM salary_accounts WHERE user_id = $1)`, user.ID).Scan(&exists); err != nil {
		internalError(w, "check salary account", err)
		return
	}
	if exists {
		tx.Rollback(ctx)
		h.Get(w, r)
		return
	}

	acct, err := h.Payments.CreateCollectionAccount(ctx, payments.CollectionAccountRequest{
		Reference: user.ID,
		Name:      user.FirstName + " " + user.LastName,
		Email:     user.Email,
		IDType:    idType,
		IDNumber:  idNumber,
	})
	if err != nil {
		log.Printf("provision salary account for user %s: %v", user.ID, err)
		if errors.Is(err, payments.ErrProviderUnavailable) {
			httpx.WriteError(w, http.StatusServiceUnavailable, "provider_unavailable",
				"Our banking partner is not responding. Please try again in a few minutes.")
		} else {
			httpx.WriteError(w, http.StatusBadGateway, "provisioning_failed",
				"We couldn't open your salary account. Please try again later.")
		}
		return
	}
	currency := acct.Currency
	if currency == "" {
		currency = "NGN"
	}

	var ledgerID string
	if err := tx.QueryRow(ctx,
		`INSERT INTO ledger_accounts (user_id, kind, normal_side, name)
		 VALUES ($1, 'user_salary', 'credit', 'Salary account') RETURNING id`,
		user.ID).Scan(&ledgerID); err != nil {
		internalError(w, "create salary ledger account", err)
		return
	}

	var salaryAccountID string
	if err := tx.QueryRow(ctx,
		`INSERT INTO salary_accounts
		   (user_id, provider, provider_reference, provider_reservation_ref, account_name, currency, ledger_account_id)
		 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
		user.ID, h.Payments.Name(), acct.Reference, acct.ProviderReference, acct.AccountName, currency, ledgerID,
	).Scan(&salaryAccountID); err != nil {
		internalError(w, "save salary account", err)
		return
	}

	for _, b := range acct.Accounts {
		if _, err := tx.Exec(ctx,
			`INSERT INTO salary_account_numbers (salary_account_id, bank_name, bank_code, account_number)
			 VALUES ($1, $2, $3, $4)`,
			salaryAccountID, b.BankName, b.BankCode, b.AccountNumber); err != nil {
			internalError(w, "save account number", err)
			return
		}
	}

	if err := tx.Commit(ctx); err != nil {
		internalError(w, "commit provision", err)
		return
	}

	audit.Record(ctx, h.Pool, &user.ID, "salary_account.provisioned", r)
	h.Get(w, r)
}

// ---------- Expected salary day ----------

type dayRequest struct {
	Day int `json:"expected_salary_day"`
}

func (h *Handler) SetSalaryDay(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	var req dayRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	if req.Day < 1 || req.Day > 31 {
		httpx.WriteValidation(w, map[string]string{"expected_salary_day": "Choose a day between 1 and 31."})
		return
	}
	if _, err := h.Pool.Exec(ctx,
		`UPDATE users SET expected_salary_day = $2, updated_at = now() WHERE id = $1`,
		user.ID, req.Day); err != nil {
		internalError(w, "save salary day", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "salary_day.updated", r)
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"expected_salary_day":       req.Day,
		"next_expected_salary_date": NextExpectedDate(req.Day, time.Now().In(h.Location)).Format("2006-01-02"),
	})
}

func internalError(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, http.StatusInternalServerError, "internal_error",
		"Something went wrong on our side. Please try again.")
}