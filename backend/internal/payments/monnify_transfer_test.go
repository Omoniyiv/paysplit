

package payments

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func fakeMonnifyTransfers(t *testing.T, routes map[string]http.HandlerFunc) *Monnify {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/v1/auth/login", func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, loginOK)
	})
	for pattern, h := range routes {
		mux.HandleFunc(pattern, h)
	}
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	m := NewMonnify(srv.URL, "key", "secret", "contract-1")
	m.WalletAccountNumber = "6255973349"
	return m
}

var transferReq = TransferRequest{
	Reference: "PSabc", AmountKobo: 10_000_000, Narration: "Salary split",
	BankCode: "058", AccountNumber: "0111946768", AccountName: "MEKILIUWA SMART CHINONSO",
}

func TestSendTransferWaitingForOTP(t *testing.T) {
	m := fakeMonnifyTransfers(t, map[string]http.HandlerFunc{
		"POST /api/v2/disbursements/single": reply(200, `{"requestSuccessful":true,"responseBody":{
			"amount":100000,"reference":"PSabc","status":"PENDING_AUTHORIZATION","totalFee":35.00,
			"comment":"Pending OTP authorization"}}`),
	})
	res, err := m.SendTransfer(context.Background(), transferReq)
	if err != nil {
		t.Fatal(err)
	}
	if res.State != TransferAwaitingAuth || res.FeeKobo != 3500 {
		t.Fatalf("unexpected result: %+v", res)
	}
}

func TestTransferStatusSuccess(t *testing.T) {
	m := fakeMonnifyTransfers(t, map[string]http.HandlerFunc{
		// Monnify's documented single-transfer status endpoint (GET .../single/summary?reference=...).
		"GET /api/v2/disbursements/single/summary": reply(200, `{"requestSuccessful":true,"responseBody":{
			"reference":"PSabc","status":"SUCCESS","fee":35.00,
			"transactionReference":"MFDS123"}}`),
	})
	res, err := m.TransferStatus(context.Background(), "PSabc")
	if err != nil {
		t.Fatal(err)
	}
	if res.State != TransferSuccess || res.ProviderReference != "MFDS123" || res.FeeKobo != 3500 {
		t.Fatalf("unexpected result: %+v", res)
	}
}

func TestDuplicateReferenceIsRecognised(t *testing.T) {
	m := fakeMonnifyTransfers(t, map[string]http.HandlerFunc{
		"POST /api/v2/disbursements/single": reply(400, `{"requestSuccessful":false,"responseCode":"D05",
			"responseMessage":"The reference supplied has already been used for a previous transaction."}`),
	})
	if _, err := m.SendTransfer(context.Background(), transferReq); !errors.Is(err, ErrDuplicateReference) {
		t.Fatalf("want ErrDuplicateReference, got %v", err)
	}
}

func TestUnknownReferenceIsNotFoundNotFailed(t *testing.T) {
	m := fakeMonnifyTransfers(t, map[string]http.HandlerFunc{
		"GET /api/v2/disbursements/single/summary": reply(404, `{"requestSuccessful":false,
			"responseMessage":"Transaction not found"}`),
	})
	res, err := m.TransferStatus(context.Background(), "PSnever")
	if err != nil || res.State != TransferNotFound {
		t.Fatalf("want not_found, got %+v, %v", res, err)
	}
}

func TestUnknownStatusStaysPending(t *testing.T) {
	for _, s := range []string{"PROCESSING", "IN_PROGRESS", "SOMETHING_NEW", ""} {
		if got := monnifyState(s); got != TransferPending {
			t.Errorf("monnifyState(%q) = %s, want pending", s, got)
		}
	}
	if monnifyState("FAILED") != TransferFailed || monnifyState("success") != TransferSuccess {
		t.Error("clear words must map to final states")
	}
}

func TestResolveAccount(t *testing.T) {
	m := fakeMonnifyTransfers(t, map[string]http.HandlerFunc{
		"GET /api/v2/disbursements/account/validate": reply(200, `{"requestSuccessful":true,"responseBody":{
			"accountNumber":"0111946768","accountName":"MEKILIUWA SMART CHINONSO","bankCode":"058"}}`),
	})
	name, err := m.ResolveAccount(context.Background(), "058", "0111946768")
	if err != nil || name != "MEKILIUWA SMART CHINONSO" {
		t.Fatalf("got %q, %v", name, err)
	}
}

func TestKoboToNaira(t *testing.T) {
	for kobo, want := range map[int64]string{10_000_000: "100000.00", 10050: "100.50", 5: "0.05"} {
		if got := KoboToNaira(kobo); got != want {
			t.Errorf("KoboToNaira(%d) = %q, want %q", kobo, got, want)
		}
	}
}