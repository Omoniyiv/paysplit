package payments

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha512"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
)

// ParseWebhook checks Monnify's seal, then translates the letter into a PaySplit Event.
func (m *Monnify) ParseWebhook(headers http.Header, body []byte) (Event, error) {
	if !validSignature(body, headers.Get("monnify-signature"), m.secretKey) {
		return Event{}, ErrInvalidSignature
	}

	var payload struct {
		EventType string `json:"eventType"`
		EventData struct {
			TransactionReference string      `json:"transactionReference"`
			PaymentStatus        string      `json:"paymentStatus"`
			AmountPaid           json.Number `json:"amountPaid"`
			SettlementAmount     json.Number `json:"settlementAmount"`
			Currency             string      `json:"currency"`
			Product              struct {
				Type      string `json:"type"`
				Reference string `json:"reference"`
			} `json:"product"`
			Destination struct {
				AccountNumber string `json:"accountNumber"`
			} `json:"destinationAccountInformation"`
			// Who paid: Monnify lists the source account(s); the first one's name is the sender.
			Sources []struct {
				AccountName string `json:"accountName"`
			} `json:"paymentSourceInformation"`
		} `json:"eventData"`
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber() // keep amounts as exact text, never as floating-point numbers
	if err := dec.Decode(&payload); err != nil {
		return Event{}, fmt.Errorf("payments: unreadable webhook: %w", err)
	}
	d := payload.EventData

	if payload.EventType != "SUCCESSFUL_TRANSACTION" || d.Product.Type != "RESERVED_ACCOUNT" || d.PaymentStatus != "PAID" {
		return Event{Kind: EventIgnored, ProviderReference: d.TransactionReference}, nil
	}

	amount, err := NairaToKobo(d.AmountPaid.String())
	if err != nil {
		return Event{}, fmt.Errorf("payments: bad amountPaid: %w", err)
	}
	settled := amount
	if d.SettlementAmount.String() != "" {
		if settled, err = NairaToKobo(d.SettlementAmount.String()); err != nil {
			return Event{}, fmt.Errorf("payments: bad settlementAmount: %w", err)
		}
	}

	payer := ""
	if len(d.Sources) > 0 {
		payer = strings.TrimSpace(d.Sources[0].AccountName)
	}

	return Event{
		Kind:              EventPayInSucceeded,
		PayerName:         payer,
		ProviderReference: d.TransactionReference,
		AccountReference:  d.Product.Reference,
		AccountNumber:     d.Destination.AccountNumber,
		AmountKobo:        amount,
		SettledKobo:       settled,
		Currency:          d.Currency,
	}, nil
}

// validSignature recomputes the seal (HMAC-SHA512 of the body, keyed with our secret) and compares.
func validSignature(body []byte, received, secret string) bool {
	if received == "" || secret == "" {
		return false
	}
	mac := hmac.New(sha512.New, []byte(secret))
	mac.Write(body)
	expected := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(strings.ToLower(strings.TrimSpace(received))))
}

// NairaToKobo turns "3000", "2990.00" or "1500.5" into whole kobo using text, never float maths.
func NairaToKobo(s string) (int64, error) {
	s = strings.TrimSpace(s)
	whole, frac, _ := strings.Cut(s, ".")
	if whole == "" || len(frac) > 2 {
		return 0, fmt.Errorf("invalid naira amount %q", s)
	}
	for len(frac) < 2 {
		frac += "0"
	}
	n, err := strconv.ParseInt(whole, 10, 64)
	if err != nil || n < 0 {
		return 0, fmt.Errorf("invalid naira amount %q", s)
	}
	k, err := strconv.ParseInt(frac, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("invalid naira amount %q", s)
	}
	return n*100 + k, nil
}
