

package payments

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
)

// ResolveAccount asks the bank network for the account holder's name (Monnify's name enquiry).
func (m *Monnify) ResolveAccount(ctx context.Context, bankCode, accountNumber string) (string, error) {
	var out struct {
		AccountName string `json:"accountName"`
	}
	q := url.Values{"accountNumber": {accountNumber}, "bankCode": {bankCode}}
	if err := m.call(ctx, http.MethodGet, "/api/v2/disbursements/account/validate?"+q.Encode(), nil, &out); err != nil {
		return "", err
	}
	if out.AccountName == "" {
		return "", &ProviderError{Status: http.StatusOK, Message: "no account name returned"}
	}
	return out.AccountName, nil
}

// monnifyTransfer is a stencil for both the "send" answer and the "status" answer.
type monnifyTransfer struct {
	Status               string      `json:"status"`            // in the send answer
	TransactionStatus    string      `json:"transactionStatus"` // in the status answer
	TransactionReference string      `json:"transactionReference"`
	TotalFee             json.Number `json:"totalFee"`
	Fee                  json.Number `json:"fee"`
	Comment              string      `json:"comment"`
	Description          string      `json:"transactionDescription"`
}

func (t monnifyTransfer) result() TransferResult {
	status := t.TransactionStatus
	if status == "" {
		status = t.Status
	}
	fee := t.TotalFee
	if fee == "" {
		fee = t.Fee
	}
	feeKobo, _ := NairaToKobo(fee.String()) // an unreadable fee becomes 0; it never blocks a transfer
	msg := t.Comment
	if msg == "" {
		msg = t.Description
	}
	return TransferResult{
		State:             monnifyState(status),
		ProviderReference: t.TransactionReference,
		FeeKobo:           feeKobo,
		Message:           msg,
	}
}

// monnifyState maps Monnify's words to ours. Anything unknown means "keep checking", never "failed".
func monnifyState(s string) TransferState {
	switch strings.ToUpper(strings.TrimSpace(s)) {
	case "SUCCESS", "SUCCESSFUL", "COMPLETED":
		return TransferSuccess
	case "PENDING_AUTHORIZATION":
		return TransferAwaitingAuth
	case "FAILED", "REVERSED", "EXPIRED", "CANCELLED", "ABANDONED":
		return TransferFailed
	default:
		return TransferPending
	}
}

func (m *Monnify) SendTransfer(ctx context.Context, req TransferRequest) (TransferResult, error) {
	body := map[string]any{
		"amount":                   json.Number(KoboToNaira(req.AmountKobo)),
		"reference":                req.Reference,
		"narration":                req.Narration,
		"destinationBankCode":      req.BankCode,
		"destinationAccountNumber": req.AccountNumber,
		"destinationAccountName":   req.AccountName,
		"currency":                 "NGN",
		"sourceAccountNumber":      m.WalletAccountNumber,
	}
	var out monnifyTransfer
	err := m.call(ctx, http.MethodPost, "/api/v2/disbursements/single", body, &out)

	var refused *ProviderError
	if errors.As(err, &refused) && isDuplicateReference(refused) {
		return TransferResult{}, ErrDuplicateReference
	}
	if err != nil {
		return TransferResult{}, err
	}
	return out.result(), nil
}

func isDuplicateReference(e *ProviderError) bool {
	msg := strings.ToLower(e.Message)
	return e.Code == "D05" || (strings.Contains(msg, "reference") &&
		(strings.Contains(msg, "already") || strings.Contains(msg, "duplicate") || strings.Contains(msg, "exist")))
}

// TransferStatus asks Monnify for a single transfer's current state.
// Documented endpoint: GET /api/v2/disbursements/single/summary?reference=...
func (m *Monnify) TransferStatus(ctx context.Context, reference string) (TransferResult, error) {
	var out monnifyTransfer
	q := url.Values{"reference": {reference}}
	err := m.call(ctx, http.MethodGet, "/api/v2/disbursements/single/summary?"+q.Encode(), nil, &out)

	var refused *ProviderError
	if errors.As(err, &refused) {
		msg := strings.ToLower(refused.Message)
		if refused.Status == http.StatusNotFound || strings.Contains(msg, "not found") || strings.Contains(msg, "could not find") {
			return TransferResult{State: TransferNotFound}, nil
		}
	}
	if err != nil {
		return TransferResult{}, err
	}
	return out.result(), nil
}

func (m *Monnify) AuthorizeTransfer(ctx context.Context, reference, otp string) (TransferResult, error) {
	var out monnifyTransfer
	err := m.call(ctx, http.MethodPost, "/api/v2/disbursements/single/validate-otp",
		map[string]string{"reference": reference, "authorizationCode": otp}, &out)
	if err != nil {
		return TransferResult{}, err
	}
	return out.result(), nil
}

// ResendTransferOTP asks Monnify to email a fresh authorization code for a transfer that is waiting for one.
func (m *Monnify) ResendTransferOTP(ctx context.Context, reference string) error {
	var out json.RawMessage // we only need to know it worked
	return m.call(ctx, http.MethodPost, "/api/v2/disbursements/single/resend-otp",
		map[string]string{"reference": reference}, &out)
}