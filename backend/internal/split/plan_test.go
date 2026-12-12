


package split

import (
	"testing"
	"time"
)

var t0 = time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)

func pct(name string, priority int, bps int64) Rule {
	return Rule{ID: name, Name: name, Priority: priority, CreatedAt: t0, Method: "percentage", PercentageBps: bps, DestinationType: "wallet"}
}
func fixed(name string, priority int, kobo int64, dest string) Rule {
	return Rule{ID: name, Name: name, Priority: priority, CreatedAt: t0, Method: "fixed", AmountKobo: kobo, DestinationType: dest}
}

// The brief's own example: ₦600,000 salary.
func briefRules() []Rule {
	return []Rule{
		fixed("Emergency", 4, 20_000_000, "wallet"),
		fixed("Brother", 3, 5_000_000, "beneficiary"),
		pct("Savings", 1, 1000),
		fixed("Mama", 2, 10_000_000, "beneficiary"),
	}
}

func TestBriefExample(t *testing.T) {
	lines, allocated := Plan(briefRules(), 60_000_000, 60_000_000)

	want := []struct {
		name  string
		alloc int64
	}{{"Savings", 6_000_000}, {"Mama", 10_000_000}, {"Brother", 5_000_000}, {"Emergency", 20_000_000}}
	for i, w := range want {
		if lines[i].Rule.Name != w.name || lines[i].AllocatedKobo != w.alloc || lines[i].SkipReason != "" {
			t.Fatalf("line %d = %s %d %q, want %s %d", i, lines[i].Rule.Name, lines[i].AllocatedKobo, lines[i].SkipReason, w.name, w.alloc)
		}
	}
	if allocated != 41_000_000 {
		t.Fatalf("allocated %d, want 41,000,000 (₦190,000 must remain)", allocated)
	}
	if got := ExecutionStatus(lines); got != "pending" {
		t.Fatalf("status %s, want pending (beneficiary transfers are on their way)", got)
	}
}

func TestSmallSalarySkipsWhatDoesNotFit(t *testing.T) {
	lines, allocated := Plan(briefRules(), 15_000_000, 15_000_000)

	if lines[0].AllocatedKobo != 1_500_000 || lines[1].AllocatedKobo != 10_000_000 {
		t.Fatalf("Savings and Mama should be paid: %+v", lines[:2])
	}
	brother := lines[2]
	if brother.SkipReason != SkipInsufficientFunds || brother.RequestedKobo != 5_000_000 || brother.AvailableBeforeKobo != 3_500_000 {
		t.Fatalf("Brother should be skipped with requested/available recorded: %+v", brother)
	}
	if lines[3].SkipReason != SkipInsufficientFunds {
		t.Fatalf("Emergency should be skipped")
	}
	if allocated != 11_500_000 {
		t.Fatalf("allocated %d, want 11,500,000", allocated)
	}
}

func TestSkippedRuleDoesNotBlockLaterSmallerRule(t *testing.T) {
	rules := []Rule{fixed("Big", 1, 900, "wallet"), fixed("Small", 2, 100, "wallet")}
	lines, allocated := Plan(rules, 500, 500)
	if lines[0].SkipReason == "" || lines[1].AllocatedKobo != 100 || allocated != 100 {
		t.Fatalf("Big should skip and Small should still be paid: %+v", lines)
	}
}

func TestPercentageBaseDoesNotShrink(t *testing.T) {
	lines, _ := Plan([]Rule{pct("A", 1, 5000), pct("B", 2, 5000)}, 1000, 1000)
	if lines[0].AllocatedKobo != 500 || lines[1].AllocatedKobo != 500 {
		t.Fatalf("both 50%% rules should get 500 of the original 1000: %+v", lines)
	}
}

func TestRoundingNeverOverspends(t *testing.T) {
	rules := []Rule{pct("A", 1, 3333), pct("B", 1, 3333), pct("C", 1, 3334)}
	for base := int64(1); base <= 5000; base++ {
		_, allocated := Plan(rules, base, base)
		if allocated > base {
			t.Fatalf("base %d: allocated %d — rounding created money", base, allocated)
		}
	}
	lines, _ := Plan([]Rule{pct("Third", 1, 3333)}, 333, 333)
	if lines[0].AllocatedKobo != 110 {
		t.Fatalf("33.33%% of 333 kobo should round down to 110, got %d", lines[0].AllocatedKobo)
	}
}

func TestEqualPriorityRunsOldestFirst(t *testing.T) {
	older := fixed("Older", 1, 100, "wallet")
	newer := fixed("Newer", 1, 100, "wallet")
	newer.CreatedAt = t0.Add(time.Hour)
	lines, _ := Plan([]Rule{newer, older}, 150, 150)
	if lines[0].Rule.Name != "Older" || lines[1].SkipReason != SkipInsufficientFunds {
		t.Fatalf("the older rule should run first and win: %+v", lines)
	}
}

func TestTinyPercentageOfTinySalaryIsSkipped(t *testing.T) {
	lines, _ := Plan([]Rule{pct("Tiny", 1, 1)}, 50, 50) // 0.01% of 50 kobo is 0.005 kobo
	if lines[0].SkipReason != SkipAmountTooSmall {
		t.Fatalf("want amount_too_small, got %+v", lines[0])
	}
}

func TestStatuses(t *testing.T) {
	wallet := Line{Rule: Rule{DestinationType: "wallet"}, AllocatedKobo: 1}
	ben := Line{Rule: Rule{DestinationType: "beneficiary"}, AllocatedKobo: 1}
	skip := Line{Rule: Rule{DestinationType: "wallet"}, SkipReason: SkipInsufficientFunds}

	cases := map[string][]Line{
		"successful":          {wallet, wallet},
		"partially_completed": {wallet, skip},
		"pending":             {wallet, ben, skip},
		"failed":              {skip, skip},
	}
	for want, lines := range cases {
		if got := ExecutionStatus(lines); got != want {
			t.Errorf("ExecutionStatus = %s, want %s", got, want)
		}
	}
}
// ---------- Qualifying-inflow conditions and monthly targets ----------

func TestMinimumInflowCondition(t *testing.T) {
	bonus := pct("Bonus savings", 1, 5000)
	bonus.ConditionType, bonus.ConditionMinKobo = "min_amount", 50_000_000 // only inflows of ₦500,000 or more

	lines, allocated := PlanFor([]Rule{bonus}, 20_000_000, 20_000_000, Inflow{AmountKobo: 20_000_000})
	if lines[0].SkipReason != SkipConditionNotMet || allocated != 0 {
		t.Fatalf("a ₦200,000 inflow is below the minimum: %+v", lines[0])
	}
	lines, allocated = PlanFor([]Rule{bonus}, 60_000_000, 60_000_000, Inflow{AmountKobo: 60_000_000})
	if lines[0].SkipReason != "" || allocated != 30_000_000 {
		t.Fatalf("a ₦600,000 inflow qualifies: %+v", lines[0])
	}
}

func TestSenderCondition(t *testing.T) {
	r := fixed("Tithe", 1, 1_000_000, "wallet")
	r.ConditionType, r.ConditionSender = "sender", "Talent Nation Ltd"

	for _, c := range []struct {
		sender string
		ok     bool
	}{
		{"TALENT NATION LTD", true},
		{"Ltd, Talent Nation", true}, // word order and punctuation don't matter
		{"Talent Nation", false},     // a missing word is a different sender
		{"Another Company", false},
		{"", false}, // unknown sender (e.g. Run Now) never qualifies
	} {
		lines, _ := PlanFor([]Rule{r}, 5_000_000, 5_000_000, Inflow{AmountKobo: 5_000_000, Sender: c.sender})
		if got := lines[0].SkipReason == ""; got != c.ok {
			t.Errorf("sender %q: paid=%v, want %v", c.sender, got, c.ok)
		}
	}
}

func TestMonthlyTargetTopsUpThenRests(t *testing.T) {
	rent := pct("Rent", 1, 5000) // 50% of each inflow...
	rent.ExecutionMode, rent.MonthlyTargetKobo = "monthly_target", 30_000_000 // ...until ₦300,000 this month

	rent.AllocatedThisMonthKobo = 0
	lines, _ := Plan([]Rule{rent}, 40_000_000, 40_000_000)
	if lines[0].AllocatedKobo != 20_000_000 {
		t.Fatalf("first inflow: 50%% of ₦400,000 = ₦200,000, got %d", lines[0].AllocatedKobo)
	}

	rent.AllocatedThisMonthKobo = 20_000_000
	lines, _ = Plan([]Rule{rent}, 40_000_000, 40_000_000)
	if lines[0].AllocatedKobo != 10_000_000 {
		t.Fatalf("second inflow only tops up the remaining ₦100,000, got %d", lines[0].AllocatedKobo)
	}

	rent.AllocatedThisMonthKobo = 30_000_000
	lines, _ = Plan([]Rule{rent}, 40_000_000, 40_000_000)
	if lines[0].SkipReason != SkipMonthlyTargetReached {
		t.Fatalf("target reached: the rule rests until next month: %+v", lines[0])
	}
}

func TestNotApplicableIsNotAFailure(t *testing.T) {
	r := pct("Bonus", 1, 1000)
	r.ConditionType, r.ConditionMinKobo = "min_amount", 100_000_000
	lines, _ := PlanFor([]Rule{r}, 1_000_000, 1_000_000, Inflow{AmountKobo: 1_000_000})
	if got := ExecutionStatus(lines); got != "skipped" {
		t.Fatalf("no rule applied: status %s, want skipped (not failed)", got)
	}

	ok := pct("Savings", 2, 1000)
	lines, _ = PlanFor([]Rule{r, ok}, 1_000_000, 1_000_000, Inflow{AmountKobo: 1_000_000})
	if got := ExecutionStatus(lines); got != "successful" {
		t.Fatalf("one rule paid, one not applicable: status %s, want successful", got)
	}
}
