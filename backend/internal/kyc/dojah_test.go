

package kyc

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

const (
	livePass = `{"entity":{"liveness":{"liveness_check":true,"liveness_probability":98}}}`
	liveFail = `{"entity":{"liveness":{"liveness_check":false,"liveness_probability":12}}}`
	matchYes = `{"entity":{"selfie_verification":{"confidence_value":99.8,"match":true}}}`
	matchNo  = `{"entity":{"selfie_verification":{"confidence_value":40.1,"match":false}}}`
)

func reply(status int, body string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(status)
		io.WriteString(w, body)
	}
}

// fakeDojah starts a tiny pretend Dojah on this computer for the length of one test.
func fakeDojah(t *testing.T, liveness, verify http.HandlerFunc) *Dojah {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/ml/liveness", liveness)
	mux.HandleFunc("/api/v1/kyc/bvn/verify", verify)
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return NewDojah(srv.URL, "test-app", "test-secret")
}

func TestDojahVerify(t *testing.T) {
	req := Request{IDType: BVN, IDNumber: "22222222222", SelfieBase64: "aGVsbG8="}

	cases := []struct {
		name            string
		liveness        http.HandlerFunc
		verify          http.HandlerFunc
		wantOutcome     Outcome
		wantReason      string
		wantUnavailable bool
	}{
		{"live person and matching face", reply(200, livePass), reply(200, matchYes), Approved, "", false},
		{"photo of a photo", reply(200, liveFail), reply(200, matchYes), Rejected, ReasonLivenessFailed, false},
		{"someone else's face", reply(200, livePass), reply(200, matchNo), Rejected, ReasonSelfieMismatch, false},
		{"unknown BVN", reply(200, livePass), reply(404, `{"error":"BVN not found"}`), Rejected, ReasonIDNotVerified, false},
		{"no face in photo", reply(400, `{"error":"no face"}`), reply(200, matchYes), Rejected, ReasonInvalidSelfie, false},
		{"Dojah is down", reply(503, `maintenance`), reply(200, matchYes), "", "", true},
		{"our wallet is empty", reply(200, livePass), reply(402, `insufficient balance`), "", "", true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			d := fakeDojah(t, tc.liveness, tc.verify)
			res, err := d.Verify(context.Background(), req)

			if tc.wantUnavailable {
				if !errors.Is(err, ErrProviderUnavailable) {
					t.Fatalf("want ErrProviderUnavailable, got %v", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if res.Outcome != tc.wantOutcome || res.Reason != tc.wantReason {
				t.Fatalf("got %s/%q, want %s/%q", res.Outcome, res.Reason, tc.wantOutcome, tc.wantReason)
			}
		})
	}
}

func TestMask(t *testing.T) {
	if got := Mask("22222222222"); got != "222*****222" {
		t.Fatalf("Mask = %q", got)
	}
}