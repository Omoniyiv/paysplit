

package transfers

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"paysplit/internal/payments"
)

func TestBackoff(t *testing.T) {
	want := map[int]time.Duration{1: 30 * time.Second, 2: time.Minute, 3: 2 * time.Minute, 7: 32 * time.Minute, 50: 32 * time.Minute}
	for attempt, d := range want {
		if got := backoff(attempt); got != d {
			t.Errorf("backoff(%d) = %s, want %s", attempt, got, d)
		}
	}
}

func TestOnlyClearRefusalsAreFinal(t *testing.T) {
	cases := []struct {
		err       error
		permanent bool
	}{
		{&payments.ProviderError{Status: 400, Code: "D03", Message: "Invalid account"}, true},
		{&payments.ProviderError{Status: 400, Code: "D04", Message: "Insufficient wallet balance"}, false},
		{&payments.ProviderError{Status: 401, Message: "Invalid token"}, false},
		{fmt.Errorf("%w: timeout", payments.ErrProviderUnavailable), false},
		{errors.New("connection reset"), false},
		{nil, false},
	}
	for _, c := range cases {
		if _, got := isPermanentRefusal(c.err); got != c.permanent {
			t.Errorf("isPermanentRefusal(%v) = %v, want %v", c.err, got, c.permanent)
		}
	}
}