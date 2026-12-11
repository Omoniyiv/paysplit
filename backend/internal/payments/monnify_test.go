

package payments

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

const (
	loginOK   = `{"requestSuccessful":true,"responseMessage":"success","responseBody":{"accessToken":"tok-1","expiresIn":3599}}`
	reserveOK = `{"requestSuccessful":true,"responseMessage":"success","responseBody":{
	               "accountReference":"user-1","accountName":"Ada Obi","currencyCode":"NGN",
	               "reservationReference":"RES123","status":"ACTIVE",
	               "accounts":[{"bankCode":"035","bankName":"Wema bank","accountNumber":"3394319619"},
	                           {"bankCode":"232","bankName":"Sterling bank","accountNumber":"2201904346"}]}}`
	reserveRefused = `{"requestSuccessful":false,"responseMessage":"There is an existing reserved account with that reference"}`
)

type fakeMonnify struct {
	logins  atomic.Int32
	reserve http.HandlerFunc
	fetch   http.HandlerFunc
}

func (f *fakeMonnify) start(t *testing.T) *Monnify {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/v1/auth/login", func(w http.ResponseWriter, r *http.Request) {
		if user, pass, ok := r.BasicAuth(); !ok || user != "key" || pass != "secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		f.logins.Add(1)
		io.WriteString(w, loginOK)
	})
	mux.HandleFunc("POST /api/v2/bank-transfer/reserved-accounts", f.reserve)
	mux.HandleFunc("GET /api/v2/bank-transfer/reserved-accounts/{ref}", f.fetch)
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return NewMonnify(srv.URL, "key", "secret", "contract-1")
}

func reply(status int, body string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer tok-1" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.WriteHeader(status)
		io.WriteString(w, body)
	}
}

var request = CollectionAccountRequest{
	Reference: "user-1", Name: "Ada Obi", Email: "ada@example.com", IDType: "bvn", IDNumber: "22222222222",
}

func TestMonnifyReservesAccountWithTwoBanks(t *testing.T) {
	f := &fakeMonnify{reserve: reply(200, reserveOK), fetch: reply(404, `{}`)}
	m := f.start(t)

	acct, err := m.CreateCollectionAccount(context.Background(), request)
	if err != nil {
		t.Fatal(err)
	}
	if len(acct.Accounts) != 2 || acct.Accounts[0].AccountNumber != "3394319619" || acct.ProviderReference != "RES123" {
		t.Fatalf("unexpected account: %+v", acct)
	}
}

func TestMonnifyReusesDayPass(t *testing.T) {
	f := &fakeMonnify{reserve: reply(200, reserveOK), fetch: reply(404, `{}`)}
	m := f.start(t)

	for i := 0; i < 3; i++ {
		if _, err := m.CreateCollectionAccount(context.Background(), request); err != nil {
			t.Fatal(err)
		}
	}
	if n := f.logins.Load(); n != 1 {
		t.Fatalf("logged in %d times, want 1", n)
	}
}

func TestMonnifyRecoversExistingAccount(t *testing.T) {
	f := &fakeMonnify{reserve: reply(400, reserveRefused), fetch: reply(200, reserveOK)}
	m := f.start(t)

	acct, err := m.CreateCollectionAccount(context.Background(), request)
	if err != nil {
		t.Fatalf("want the existing account, got error %v", err)
	}
	if acct.Reference != "user-1" {
		t.Fatalf("unexpected account: %+v", acct)
	}
}

func TestMonnifyDownIsUnavailable(t *testing.T) {
	f := &fakeMonnify{reserve: reply(503, `maintenance`), fetch: reply(503, `maintenance`)}
	m := f.start(t)

	_, err := m.CreateCollectionAccount(context.Background(), request)
	if !errors.Is(err, ErrProviderUnavailable) {
		t.Fatalf("want ErrProviderUnavailable, got %v", err)
	}
}