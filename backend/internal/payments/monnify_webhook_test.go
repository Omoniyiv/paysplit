

package payments

import (
	"crypto/hmac"
	"crypto/sha512"
	"encoding/hex"
	"errors"
	"net/http"
	"testing"
)

func seal(body, secret string) string {
	mac := hmac.New(sha512.New, []byte(secret))
	mac.Write([]byte(body))
	return hex.EncodeToString(mac.Sum(nil))
}

const salaryPaid = `{"eventType":"SUCCESSFUL_TRANSACTION","eventData":{
  "product":{"type":"RESERVED_ACCOUNT","reference":"user-1"},
  "transactionReference":"MNFY|04|20261211|000170","paymentStatus":"PAID",
  "amountPaid":3000,"settlementAmount":"2990.00","currency":"NGN",
  "destinationAccountInformation":{"bankCode":"035","bankName":"Wema bank","accountNumber":"3394319619"}}}`

func TestParseWebhook(t *testing.T) {
	m := NewMonnify("http://unused", "key", "secret", "contract-1")

	t.Run("genuine salary payment", func(t *testing.T) {
		h := http.Header{}
		h.Set("monnify-signature", seal(salaryPaid, "secret"))
		evt, err := m.ParseWebhook(h, []byte(salaryPaid))
		if err != nil {
			t.Fatal(err)
		}
		if evt.Kind != EventPayInSucceeded || evt.AccountReference != "user-1" ||
			evt.AmountKobo != 300000 || evt.SettledKobo != 299000 {
			t.Fatalf("unexpected event: %+v", evt)
		}
	})

	t.Run("forged letter is rejected", func(t *testing.T) {
		h := http.Header{}
		h.Set("monnify-signature", seal(salaryPaid, "wrong-secret"))
		if _, err := m.ParseWebhook(h, []byte(salaryPaid)); !errors.Is(err, ErrInvalidSignature) {
			t.Fatalf("want ErrInvalidSignature, got %v", err)
		}
	})

	t.Run("letter changed after sealing is rejected", func(t *testing.T) {
		h := http.Header{}
		h.Set("monnify-signature", seal(salaryPaid, "secret"))
		tampered := []byte(salaryPaid[:len(salaryPaid)-2] + " }}")
		if _, err := m.ParseWebhook(h, tampered); !errors.Is(err, ErrInvalidSignature) {
			t.Fatalf("want ErrInvalidSignature, got %v", err)
		}
	})

	t.Run("missing seal is rejected", func(t *testing.T) {
		if _, err := m.ParseWebhook(http.Header{}, []byte(salaryPaid)); !errors.Is(err, ErrInvalidSignature) {
			t.Fatalf("want ErrInvalidSignature, got %v", err)
		}
	})
}

func TestNairaToKobo(t *testing.T) {
	good := map[string]int64{"3000": 300000, "2990.00": 299000, "1500.5": 150050, "0.01": 1, "600000": 60000000}
	for in, want := range good {
		if got, err := NairaToKobo(in); err != nil || got != want {
			t.Errorf("NairaToKobo(%q) = %d, %v; want %d", in, got, err, want)
		}
	}
	for _, in := range []string{"", "abc", "10.999", "-5", "1.2.3"} {
		if _, err := NairaToKobo(in); err == nil {
			t.Errorf("NairaToKobo(%q) should fail", in)
		}
	}
}

// The sender's name comes from Monnify's paymentSourceInformation (used by "only from this sender" rules).
func TestParseWebhookReadsPayerName(t *testing.T) {
	m := NewMonnify("http://unused", "key", "secret", "contract-1")
	body := `{"eventType":"SUCCESSFUL_TRANSACTION","eventData":{
  "product":{"type":"RESERVED_ACCOUNT","reference":"user-1"},
  "transactionReference":"MNFY|04|20261212|000200","paymentStatus":"PAID",
  "amountPaid":600000,"settlementAmount":"600000.00","currency":"NGN",
  "paymentSourceInformation":[{"bankCode":"058","amountPaid":600000,"accountName":" TALENT NATION LTD ","accountNumber":"0123456789"}],
  "destinationAccountInformation":{"bankCode":"035","bankName":"Wema bank","accountNumber":"3394319619"}}}`
	h := http.Header{}
	h.Set("monnify-signature", seal(body, "secret"))
	evt, err := m.ParseWebhook(h, []byte(body))
	if err != nil {
		t.Fatal(err)
	}
	if evt.PayerName != "TALENT NATION LTD" {
		t.Fatalf("payer name %q, want TALENT NATION LTD", evt.PayerName)
	}
}
