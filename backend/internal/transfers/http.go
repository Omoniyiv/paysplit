

package transfers

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
	"paysplit/internal/payments"
)

type Handler struct {
	Worker *Worker
}

var (
	otpPattern   = regexp.MustCompile(`^[0-9]{4,10}$`)
	nubanPattern = regexp.MustCompile(`^[0-9]{10}$`)
)

// ResolveAccount looks up an account holder's name, so the user can confirm it before saving (PRD FR-12).
func (h *Handler) ResolveAccount(w http.ResponseWriter, r *http.Request) {
	if h.Worker.Provider == nil {
		httpx.WriteError(w, http.StatusServiceUnavailable, "provider_unavailable", "Account lookup is unavailable right now.")
		return
	}
	bank := strings.TrimSpace(r.URL.Query().Get("bank_code"))
	acct := strings.TrimSpace(r.URL.Query().Get("account_number"))
	if bank == "" || !nubanPattern.MatchString(acct) {
		httpx.WriteValidation(w, map[string]string{"account_number": "Choose a bank and enter a 10-digit account number."})
		return
	}
	name, err := h.Worker.Provider.ResolveAccount(r.Context(), bank, acct)
	if _, permanent := isPermanentRefusal(err); permanent {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "account_not_found",
			"We couldn't verify this account. Check the bank and account number.")
		return
	}
	if err != nil {
		log.Printf("resolve account: %v", err)
		httpx.WriteError(w, http.StatusServiceUnavailable, "provider_unavailable",
			"We couldn't reach the bank network. Please try again.")
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"account_name": name})
}

type adminTransfer struct {
	ID              string    `json:"id"`
	Reference       string    `json:"reference"`
	Status          string    `json:"status"`
	AmountKobo      int64     `json:"amount_kobo"`
	BeneficiaryName string    `json:"beneficiary_name"`
	UserEmail       string    `json:"user_email"`
	LastError       *string   `json:"last_error"`
	CreatedAt       time.Time `json:"created_at"`
}

func (h *Handler) ListForAdmin(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	if status == "" {
		status = "awaiting_authorization"
	}
	rows, err := h.Worker.Pool.Query(r.Context(),
		`SELECT t.id, t.reference, t.status, t.amount_kobo, t.beneficiary_name, u.email, t.last_error, t.created_at
		   FROM transfers t JOIN users u ON u.id = t.user_id
		  WHERE t.status = $1
		  ORDER BY t.created_at LIMIT 100`, status)
	if err != nil {
		internalError(w, "list transfers", err)
		return
	}
	defer rows.Close()

	list := []adminTransfer{}
	for rows.Next() {
		var t adminTransfer
		if err := rows.Scan(&t.ID, &t.Reference, &t.Status, &t.AmountKobo, &t.BeneficiaryName,
			&t.UserEmail, &t.LastError, &t.CreatedAt); err != nil {
			internalError(w, "scan transfer", err)
			return
		}
		list = append(list, t)
	}
	httpx.WriteJSON(w, http.StatusOK, list)
}

type authorizeRequest struct {
	OTP string `json:"otp"`
}

// Authorize submits the provider's OTP for a transfer that is waiting for it.
func (h *Handler) Authorize(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	admin, _ := auth.UserFrom(ctx)
	id := chi.URLParam(r, "id")
	if !httpx.IsUUID(id) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that transfer.")
		return
	}

	var req authorizeRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil || !otpPattern.MatchString(strings.TrimSpace(req.OTP)) {
		httpx.WriteValidation(w, map[string]string{"otp": "Enter the code from the authorization email."})
		return
	}

	var reference, status string
	err := h.Worker.Pool.QueryRow(ctx, `SELECT reference, status FROM transfers WHERE id = $1`, id).Scan(&reference, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that transfer.")
		return
	}
	if err != nil {
		internalError(w, "load transfer", err)
		return
	}
	if status != "awaiting_authorization" {
		httpx.WriteError(w, http.StatusConflict, "not_awaiting_authorization",
			"This transfer is not waiting for authorization (status: "+status+").")
		return
	}

	res, err := h.Worker.Provider.AuthorizeTransfer(ctx, reference, strings.TrimSpace(req.OTP))
	var refused *payments.ProviderError
	if errors.As(err, &refused) {

		if notAwaiting(refused) {
			if newStatus, rerr := h.reconcile(ctx, id, reference); rerr == nil {
				audit.Record(ctx, h.Worker.Pool, &admin.ID, "admin.transfer_reconciled", r)
				httpx.WriteJSON(w, http.StatusOK, map[string]string{"id": id, "status": newStatus})
				return
			} else {
				log.Printf("reconcile transfer %s: %v", id, rerr)
			}
		}

		httpx.WriteError(w, http.StatusUnprocessableEntity, "otp_rejected", "The provider rejected the code: "+refused.Message)
		return
	}
	if err != nil {
		log.Printf("authorize transfer %s: %v", id, err)
		httpx.WriteError(w, http.StatusServiceUnavailable, "provider_unavailable", "Couldn't reach the provider. Please try again.")
		return
	}
	if err := h.Worker.Apply(ctx, id, res); err != nil {
		internalError(w, "apply authorization result", err)
		return
	}

	audit.Record(ctx, h.Worker.Pool, &admin.ID, "admin.transfer_authorized", r)
	var newStatus string
	_ = h.Worker.Pool.QueryRow(ctx, `SELECT status FROM transfers WHERE id = $1`, id).Scan(&newStatus)
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"id": id, "status": newStatus})
}

// ResendOTP asks the provider to send a fresh code for a transfer that is waiting for authorization.
func (h *Handler) ResendOTP(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	admin, _ := auth.UserFrom(ctx)
	id := chi.URLParam(r, "id")
	if !httpx.IsUUID(id) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that transfer.")
		return
	}

	var reference, status string
	err := h.Worker.Pool.QueryRow(ctx, `SELECT reference, status FROM transfers WHERE id = $1`, id).Scan(&reference, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that transfer.")
		return
	}
	if err != nil {
		internalError(w, "load transfer", err)
		return
	}
	if status != "awaiting_authorization" {
		httpx.WriteError(w, http.StatusConflict, "not_awaiting_authorization",
			"This transfer is not waiting for authorization (status: "+status+").")
		return
	}

	if err := h.Worker.Provider.ResendTransferOTP(ctx, reference); err != nil {
		var refused *payments.ProviderError
		if errors.As(err, &refused) {
			if notAwaiting(refused) {
				if newStatus, rerr := h.reconcile(ctx, id, reference); rerr == nil {
					audit.Record(ctx, h.Worker.Pool, &admin.ID, "admin.transfer_reconciled", r)
					httpx.WriteJSON(w, http.StatusOK, map[string]string{"id": id, "status": newStatus})
					return
				} else {
					log.Printf("reconcile transfer %s: %v", id, rerr)
				}
			}
			httpx.WriteError(w, http.StatusUnprocessableEntity, "otp_resend_refused", "The provider refused: "+refused.Message)
			return
		}
		log.Printf("resend otp for transfer %s: %v", id, err)
		httpx.WriteError(w, http.StatusServiceUnavailable, "provider_unavailable", "Couldn't reach the provider. Please try again.")
		return
	}
	audit.Record(ctx, h.Worker.Pool, &admin.ID, "admin.transfer_otp_resent", r)
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"id": id, "status": status})
}

// notAwaiting spots the provider saying the transfer no longer needs a code (expired, finished or cancelled).
func notAwaiting(e *payments.ProviderError) bool {
	return strings.Contains(strings.ToLower(e.Message), "not awaiting")
}

// reconcile asks the provider where a transfer really stands and records that answer,
// so our books match the provider's. It never re-sends money.
func (h *Handler) reconcile(ctx context.Context, id, reference string) (string, error) {
	res, err := h.Worker.Provider.TransferStatus(ctx, reference)
	if err != nil {
		return "", err
	}
	if res.State == payments.TransferNotFound {
		// Unknown to the provider: leave it alone rather than guess.
		return "", fmt.Errorf("provider has no record of transfer %s", reference)
	}
	if err := h.Worker.Apply(ctx, id, res); err != nil {
		return "", err
	}
	var status string
	err = h.Worker.Pool.QueryRow(ctx, `SELECT status FROM transfers WHERE id = $1`, id).Scan(&status)
	return status, err
}

func internalError(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, http.StatusInternalServerError, "internal_error", "Something went wrong on our side. Please try again.")
}