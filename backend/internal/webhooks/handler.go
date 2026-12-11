


package webhooks

import (
	"errors"
	"io"
	"log"
	"net/http"

	"paysplit/internal/httpx"
	"paysplit/internal/payments"
)

type Handler struct {
	Provider payments.Provider
}

// Collection receives the provider's runner. For now it only checks and prints the letter.
func (h *Handler) Collection(w http.ResponseWriter, r *http.Request) {
	if h.Provider == nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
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

	log.Printf("webhook received: kind=%s ref=%s account_ref=%s account=%s amount_kobo=%d settled_kobo=%d",
		evt.Kind, evt.ProviderReference, evt.AccountReference, evt.AccountNumber, evt.AmountKobo, evt.SettledKobo)
	w.WriteHeader(http.StatusOK)
}