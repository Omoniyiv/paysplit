


package payments

import (
	"context"
	"errors"
	"fmt"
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
}

// ErrProviderUnavailable: no answer (network, outage, rate limit). Safe to try again later.
var ErrProviderUnavailable = errors.New("payments: provider unavailable")

// ProviderError: a clear "no" from the provider, with its reason.
type ProviderError struct {
	Status  int
	Message string
}

func (e *ProviderError) Error() string {
	return fmt.Sprintf("payments: provider refused (%d): %s", e.Status, e.Message)
}