package webhooks

import (
	"errors"
	"io"
	"log"
	"net/http"
	"strings"

	"paysplit/internal/audit"
	"paysplit/internal/httpx"
	"paysplit/internal/payments"
	"paysplit/internal/salary"
	"paysplit/internal/split"
)

type Handler struct {
	Provider       payments.Provider
	Salary         *salary.Receiver
	Splitter	   *split.Engine
	AllowSimulated bool // only for development, when the provider's simulator is unreachable
}

// Collection receives the provider's runner.
// Answering 200 tells the provider "done, stop resending". Any other answer means "try again later".
func (h *Handler) Collection(w http.ResponseWriter, r *http.Request) {
	if h.Provider == nil || h.Salary == nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	ctx := r.Context()

	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	evt, err := h.Provider.ParseWebhook(r.Header, body)
	if errors.Is(err, payments.ErrInvalidSignature) {
		log.Printf("webhook rejected: invalid signature from %s", httpx.ClientIP(r))
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	if err != nil {
		log.Printf("webhook unreadable: %v", err)
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if evt.Kind != payments.EventPayInSucceeded {
		w.WriteHeader(http.StatusOK)
		return
	}

	simulated := strings.HasPrefix(evt.ProviderReference, "SIM|")
	if simulated {
		if !h.AllowSimulated {
			log.Printf("webhook refused: simulated payment %s while simulation is disabled", evt.ProviderReference)
			w.WriteHeader(http.StatusOK)
			return
		}
	} else {
		// Reconcile: ask the provider's own record before believing the letter.
		status, err := h.Provider.VerifyPayIn(ctx, evt.ProviderReference)
		if err != nil {
			log.Printf("webhook: could not verify %s yet: %v", evt.ProviderReference, err)
			w.WriteHeader(http.StatusServiceUnavailable) // the provider will resend later
			return
		}
		if !status.Paid || status.AmountKobo != evt.AmountKobo {
			log.Printf("webhook MISMATCH: %s letter says %d kobo paid, provider record says paid=%v amount=%d",
				evt.ProviderReference, evt.AmountKobo, status.Paid, status.AmountKobo)
			w.WriteHeader(http.StatusOK) // don't record it; it's surfaced in the logs for investigation
			return
		}
	}

	res, err := h.Salary.RecordPayIn(ctx, h.Provider.Name(), evt, simulated)
	switch {
	case errors.Is(err, salary.ErrUnknownAccount), errors.Is(err, salary.ErrAccountMismatch):
		log.Printf("webhook: payment %s not recorded: %v", evt.ProviderReference, err)
		w.WriteHeader(http.StatusOK) // retrying won't change the answer
		return
	case err != nil:
		log.Printf("webhook: recording %s failed: %v", evt.ProviderReference, err)
		w.WriteHeader(http.StatusInternalServerError) // the provider will resend; recording is idempotent
		return
	}

	if res.Duplicate {
		log.Printf("webhook: duplicate %s ignored (already recorded)", evt.ProviderReference)
	} else {
		log.Printf("salary recorded: payment=%s ref=%s amount_kobo=%d simulated=%v",
			res.PaymentID, evt.ProviderReference, evt.AmountKobo, simulated)
		audit.Record(ctx, h.Salary.Pool, &res.UserID, "salary.received", r)

		if h.Splitter != nil {
			h.Splitter.Trigger(res.PaymentID)
		}
	}
	w.WriteHeader(http.StatusOK)
}