

package rules

import "testing"

func i64(v int64) *int64 { return &v }
func i32(v int32) *int32 { return &v }

func TestValueValidate(t *testing.T) {
	cases := []struct {
		name    string
		in      valueInput
		wantErr string
	}{
		{"fixed needs an amount", valueInput{Name: "Mama", Method: "fixed", Priority: 2}, "amount_kobo"},
		{"percentage over 100%", valueInput{Name: "Tithe", Method: "percentage", PercentageBps: i32(10001), Priority: 1}, "percentage_bps"},
		{"priority out of range", valueInput{Name: "X", Method: "fixed", AmountKobo: i64(100), Priority: 11}, "priority"},
		{"unknown method", valueInput{Name: "X", Method: "half", Priority: 1}, "method"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			errs := map[string]string{}
			tc.in.validate(errs)
			if errs[tc.wantErr] == "" {
				t.Fatalf("expected an error for %s, got %v", tc.wantErr, errs)
			}
		})
	}

	t.Run("a fixed rule drops a stray percentage", func(t *testing.T) {
		in := valueInput{Name: " Mama ", Method: "FIXED", AmountKobo: i64(10_000_000), PercentageBps: i32(500), Priority: 2}
		errs := map[string]string{}
		in.validate(errs)
		if len(errs) != 0 || in.PercentageBps != nil || in.Name != "Mama" || in.Method != "fixed" {
			t.Fatalf("not cleaned: %+v %v", in, errs)
		}
	})
}

func TestFormatBps(t *testing.T) {
	for bps, want := range map[int64]string{1000: "10.00%", 1250: "12.50%", 10000: "100.00%", 1: "0.01%"} {
		if got := FormatBps(bps); got != want {
			t.Errorf("FormatBps(%d) = %q, want %q", bps, got, want)
		}
	}
}