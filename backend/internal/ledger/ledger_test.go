

package ledger

import (
	"errors"
	"testing"
)

func TestValidate(t *testing.T) {
	tests := []struct {
		name    string
		posting Posting
		wantErr error
	}{
		{
			name: "balanced salary posting is accepted",
			posting: Posting{Reference: "salary:1", Entries: []Entry{
				{AccountID: "bank", Direction: Debit, AmountKobo: 60_000_000},
				{AccountID: "salary", Direction: Credit, AmountKobo: 60_000_000},
			}},
			wantErr: nil,
		},
		{
			name: "one kobo off is rejected",
			posting: Posting{Reference: "salary:2", Entries: []Entry{
				{AccountID: "bank", Direction: Debit, AmountKobo: 60_000_000},
				{AccountID: "salary", Direction: Credit, AmountKobo: 59_999_999},
			}},
			wantErr: ErrUnbalanced,
		},
		{
			name: "split across three pages still balances",
			posting: Posting{Reference: "split:1", Entries: []Entry{
				{AccountID: "salary", Direction: Debit, AmountKobo: 30_000_000},
				{AccountID: "rent", Direction: Credit, AmountKobo: 20_000_000},
				{AccountID: "savings", Direction: Credit, AmountKobo: 10_000_000},
			}},
			wantErr: nil,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			err := Validate(tc.posting)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("got error %v, want %v", err, tc.wantErr)
			}
		})
	}

	t.Run("zero amount is rejected", func(t *testing.T) {
		p := Posting{Reference: "x", Entries: []Entry{
			{AccountID: "a", Direction: Debit, AmountKobo: 0},
			{AccountID: "b", Direction: Credit, AmountKobo: 0},
		}}
		if Validate(p) == nil {
			t.Fatal("expected an error for zero amounts")
		}
	})
}