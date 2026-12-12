package payments

import (
	"context"
	"errors"
	"fmt"
	"net/http"
)

// CollectionAccountRequest asks a provider to open a salary account.
type CollectionAccountRequest struct {
	Reference string // our label; the same label must always mean the same account
	Name      string
	Email     string
	IDType    string // "bvn" or "nin"
	IDNumber  string // sent to the provider, never stored by PaySplit
}

type BankAccount struct {
	BankName      string
	BankCode      string
	AccountNumber string
}

// CollectionAccount is one user's salary account: one name, one or more bank account numbers.
type CollectionAccount struct {
	Reference         string
	ProviderReference string
	AccountName       string
	Currency          string
	Accounts          []BankAccount
}

// Provider is the job description for a payment rail. More abilities come in later steps.
type Provider interface {
	Name() string
	CreateCollectionAccount(ctx context.Context, req CollectionAccountRequest) (CollectionAccount, error)
	ParseWebhook(headers http.Header, body []byte) (Event, error)
	VerifyPayIn(ctx context.Context, providerReference string) (PayInStatus, error)

	ResolveAccount(ctx context.Context, bankCode, accountNumber string) (string, error)
	SendTransfer(ctx context.Context, req TransferRequest) (TransferResult, error)
	TransferStatus(ctx context.Context, reference string) (TransferResult, error)
	AuthorizeTransfer(ctx context.Context, reference, otp string) (TransferResult, error)

	ResendTransferOTP(ctx context.Context, reference string) error
}

// ErrProviderUnavailable: no answer (network, outage, rate limit). Safe to try again later.
var ErrProviderUnavailable = errors.New("payments: provider unavailable")

// ProviderError: a clear "no" from the provider, with its reason.
type ProviderError struct {
	Status  int
	Code    string
	Message string
}

func (e *ProviderError) Error() string {
	return fmt.Sprintf("payments: provider refused (%d): %s", e.Status, e.Message)
}

// EventKind says what a provider's webhook means in PaySplit's terms.
type EventKind string

const (
	EventPayInSucceeded EventKind = "payin.succeeded"
	EventIgnored        EventKind = "ignored" // a real, signed event we don't act on
)

// Event is one webhook, translated into PaySplit's own words.
type Event struct {
	Kind              EventKind
	ProviderReference string // the provider's unique id for this payment
	AccountReference  string // our label for the collection account (the user's id)
	AccountNumber     string
	AmountKobo        int64 // what the payer sent
	SettledKobo       int64 // what reached us after the provider's fee
	Currency          string
	PayerName         string // the sender's account name, when the provider tells us (for sender conditions)
}

// ErrInvalidSignature means the webhook did not come from the provider. Never act on it.
var ErrInvalidSignature = errors.New("payments: webhook signature is invalid")

// PayInStatus is the provider's own record of a payment: the source of truth.
type PayInStatus struct {
	Paid       bool
	AmountKobo int64
}

// ---------- Transfers (money out) ----------

type TransferRequest struct {
	Reference     string // ours; the same transfer always uses the same reference
	AmountKobo    int64
	Narration     string
	BankCode      string
	AccountNumber string
	AccountName   string
}

type TransferState string

const (
	TransferSuccess      TransferState = "success"
	TransferPending      TransferState = "pending"
	TransferAwaitingAuth TransferState = "awaiting_authorization"
	TransferFailed       TransferState = "failed"
	TransferNotFound     TransferState = "not_found" // the provider has never seen this reference
)

type TransferResult struct {
	State             TransferState
	ProviderReference string
	FeeKobo           int64
	Message           string
}

// ErrDuplicateReference: the provider already has a transfer with this reference. Check its status; never resend.
var ErrDuplicateReference = errors.New("payments: transfer reference already used")

// KoboToNaira writes kobo as a naira decimal for providers that use naira: 10050 becomes "100.50".
func KoboToNaira(kobo int64) string {
	return fmt.Sprintf("%d.%02d", kobo/100, kobo%100)
}
