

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

func str(v string) *string { return &v }

func TestConditionAndModeValidate(t *testing.T) {
	base := func() valueInput {
		return valueInput{Name: "Rent", Method: "percentage", PercentageBps: i32(2000), Priority: 1}
	}

	t.Run("defaults: every inflow, as money comes in", func(t *testing.T) {
		in := base()
		in.ConditionMinKobo, in.MonthlyTargetKobo = i64(5), i64(5) // stray values are cleared
		errs := map[string]string{}
		in.validate(errs)
		if len(errs) != 0 || in.ConditionType != "any" || in.ExecutionMode != "per_inflow" ||
			in.ConditionMinKobo != nil || in.MonthlyTargetKobo != nil {
			t.Fatalf("not defaulted/cleaned: %+v %v", in, errs)
		}
	})

	for _, tc := range []struct {
		name    string
		edit    func(*valueInput)
		wantErr string
	}{
		{"minimum needs an amount", func(v *valueInput) { v.ConditionType = "min_amount" }, "condition_min_kobo"},
		{"sender needs a name", func(v *valueInput) { v.ConditionType, v.ConditionSender = "sender", str(" ") }, "condition_sender"},
		{"monthly target needs an amount", func(v *valueInput) { v.ExecutionMode = "monthly_target" }, "monthly_target_kobo"},
		{"unknown condition", func(v *valueInput) { v.ConditionType = "sometimes" }, "condition_type"},
		{"unknown mode", func(v *valueInput) { v.ExecutionMode = "weekly" }, "execution_mode"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			in := base()
			tc.edit(&in)
			errs := map[string]string{}
			in.validate(errs)
			if errs[tc.wantErr] == "" {
				t.Fatalf("expected an error for %s, got %v", tc.wantErr, errs)
			}
		})
	}

	t.Run("sender name is trimmed and the minimum is dropped", func(t *testing.T) {
		in := base()
		in.ConditionType, in.ConditionSender, in.ConditionMinKobo = "SENDER", str("  Talent Nation Ltd "), i64(100)
		errs := map[string]string{}
		in.validate(errs)
		if len(errs) != 0 || *in.ConditionSender != "Talent Nation Ltd" || in.ConditionMinKobo != nil {
			t.Fatalf("not cleaned: %+v %v", in, errs)
		}
	})
}
