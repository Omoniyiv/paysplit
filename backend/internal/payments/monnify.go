

package payments

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

type Monnify struct {
	baseURL             string
	apiKey              string
	secretKey           string
	contractCode        string
	WalletAccountNumber string // the Monnify wallet that transfers are paid from
	client              *http.Client

	mu          sync.Mutex
	token       string
	tokenExpiry time.Time
}

func NewMonnify(baseURL, apiKey, secretKey, contractCode string) *Monnify {
	return &Monnify{
		baseURL:      strings.TrimRight(baseURL, "/"),
		apiKey:       apiKey,
		secretKey:    secretKey,
		contractCode: contractCode,
		client:       &http.Client{Timeout: 20 * time.Second},
	}
}

func (m *Monnify) Name() string { return "monnify" }

// reservedAccount is a stencil of Monnify's answer, exactly as we saw it in the hand test.
type reservedAccount struct {
	AccountReference     string `json:"accountReference"`
	AccountName          string `json:"accountName"`
	CurrencyCode         string `json:"currencyCode"`
	ReservationReference string `json:"reservationReference"`
	Accounts             []struct {
		BankCode      string `json:"bankCode"`
		BankName      string `json:"bankName"`
		AccountNumber string `json:"accountNumber"`
	} `json:"accounts"`
}

func (r reservedAccount) toCollectionAccount() CollectionAccount {
	ca := CollectionAccount{
		Reference:         r.AccountReference,
		ProviderReference: r.ReservationReference,
		AccountName:       r.AccountName,
		Currency:          r.CurrencyCode,
	}
	for _, a := range r.Accounts {
		ca.Accounts = append(ca.Accounts, BankAccount{
			BankName: a.BankName, BankCode: a.BankCode, AccountNumber: a.AccountNumber,
		})
	}
	return ca
}

func (m *Monnify) CreateCollectionAccount(ctx context.Context, req CollectionAccountRequest) (CollectionAccount, error) {
	body := map[string]any{
		"accountReference":     req.Reference,
		"accountName":          req.Name,
		"currencyCode":         "NGN",
		"contractCode":         m.contractCode,
		"customerEmail":        req.Email,
		"customerName":         req.Name,
		"getAllAvailableBanks": true,
		req.IDType:             req.IDNumber, // the field is called "bvn" or "nin"
	}

	var out reservedAccount
	err := m.call(ctx, http.MethodPost, "/api/v2/bank-transfer/reserved-accounts", body, &out)

	var refused *ProviderError
	if errors.As(err, &refused) {
		// Perhaps this label already has an account (created earlier, but our save failed).
		// Ask Monnify for it; if it exists, that's our answer.
		path := "/api/v2/bank-transfer/reserved-accounts/" + url.PathEscape(req.Reference)
		if getErr := m.call(ctx, http.MethodGet, path, nil, &out); getErr == nil && len(out.Accounts) > 0 {
			return out.toCollectionAccount(), nil
		}
	}
	if err != nil {
		return CollectionAccount{}, fmt.Errorf("reserve account: %w", err)
	}
	if len(out.Accounts) == 0 {
		return CollectionAccount{}, fmt.Errorf("%w: reserved account came back with no bank accounts", ErrProviderUnavailable)
	}
	return out.toCollectionAccount(), nil
}

// accessToken returns a valid day pass, logging in only when the old one has expired.
func (m *Monnify) accessToken(ctx context.Context) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.token != "" && time.Now().Before(m.tokenExpiry) {
		return m.token, nil
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.baseURL+"/api/v1/auth/login", nil)
	if err != nil {
		return "", err
	}
	req.SetBasicAuth(m.apiKey, m.secretKey)

	var out struct {
		AccessToken string `json:"accessToken"`
		ExpiresIn   int    `json:"expiresIn"`
	}
	if err := m.send(req, &out); err != nil {
		return "", fmt.Errorf("login: %w", err)
	}
	m.token = out.AccessToken
	// Renew one minute early, so a pass never expires in the middle of a request.
	m.tokenExpiry = time.Now().Add(time.Duration(out.ExpiresIn)*time.Second - time.Minute)
	return m.token, nil
}

func (m *Monnify) forgetToken() {
	m.mu.Lock()
	m.token = ""
	m.mu.Unlock()
}

// call sends one authenticated request.
func (m *Monnify) call(ctx context.Context, method, path string, body any, out any) error {
	token, err := m.accessToken(ctx)
	if err != nil {
		return err
	}

	var reader io.Reader
	if body != nil {
		buf, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(buf)
	}
	req, err := http.NewRequestWithContext(ctx, method, m.baseURL+path, reader)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	err = m.send(req, out)
	var refused *ProviderError
	if errors.As(err, &refused) && refused.Status == http.StatusUnauthorized {
		m.forgetToken() // the pass was rejected; the next call will log in again
	}
	return err
}

// send reads Monnify's envelope: {"requestSuccessful", "responseMessage", "responseCode", "responseBody"}.
func (m *Monnify) send(req *http.Request, out any) error {
	resp, err := m.client.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %s: %v", ErrProviderUnavailable, req.URL.Path, err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return fmt.Errorf("%w: %s: reading response: %v", ErrProviderUnavailable, req.URL.Path, err)
	}
	var envelope struct {
		RequestSuccessful bool            `json:"requestSuccessful"`
		ResponseMessage   string          `json:"responseMessage"`
		ResponseCode      string          `json:"responseCode"`
		ResponseBody      json.RawMessage `json:"responseBody"`
	}
	_ = json.Unmarshal(raw, &envelope) // a broken body is caught by the checks below

	if resp.StatusCode >= 500 || resp.StatusCode == http.StatusTooManyRequests {
		return fmt.Errorf("%w: %s returned %d", ErrProviderUnavailable, req.URL.Path, resp.StatusCode)
	}
	if resp.StatusCode >= 300 || !envelope.RequestSuccessful {
		return &ProviderError{Status: resp.StatusCode, Code: envelope.ResponseCode, Message: envelope.ResponseMessage}
	}
	if out != nil && len(envelope.ResponseBody) > 0 {
		if err := json.Unmarshal(envelope.ResponseBody, out); err != nil {
			return fmt.Errorf("%w: %s: unreadable responseBody: %v", ErrProviderUnavailable, req.URL.Path, err)
		}
	}
	return nil
}

// VerifyPayIn asks Monnify directly whether a payment happened, rather than trusting the letter alone.
func (m *Monnify) VerifyPayIn(ctx context.Context, providerReference string) (PayInStatus, error) {
	var out struct {
		PaymentStatus string      `json:"paymentStatus"`
		AmountPaid    json.Number `json:"amountPaid"`
	}
	path := "/api/v2/transactions/" + url.PathEscape(providerReference)
	if err := m.call(ctx, http.MethodGet, path, nil, &out); err != nil {
		return PayInStatus{}, fmt.Errorf("verify pay-in: %w", err)
	}
	amount, err := NairaToKobo(out.AmountPaid.String())
	if err != nil {
		return PayInStatus{}, fmt.Errorf("%w: verify pay-in: bad amount: %v", ErrProviderUnavailable, err)
	}
	return PayInStatus{Paid: out.PaymentStatus == "PAID", AmountKobo: amount}, nil
}