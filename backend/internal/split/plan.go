package split

import (
	"sort"
	"strings"
	"time"
	"unicode"
)

const (
	SkipInsufficientFunds = "insufficient_funds"
	SkipAmountTooSmall    = "amount_too_small"
	// "Not applicable" reasons: the rule's own settings say it shouldn't run on this money.
	SkipConditionNotMet      = "condition_not_met"
	SkipMonthlyTargetReached = "monthly_target_reached"
)

// Inflow describes the money being split, for rules with a qualifying-inflow condition.
type Inflow struct {
	AmountKobo int64  // the incoming payment (or, for Run Now, the balance being split)
	Sender     string // the payer's account name; empty when unknown (e.g. Run Now)
}

// Rule is one active split rule, with everything the engine needs to carry it out.
type Rule struct {
	ID              string
	Name            string
	Priority        int
	CreatedAt       time.Time
	Method          string // "fixed" or "percentage"
	AmountKobo      int64
	PercentageBps   int64
	DestinationType string // "wallet" or "beneficiary"
	WalletID        string
	BeneficiaryID   string
	DestinationName string
	WalletLedgerID  string

	// Payout details of a beneficiary, copied at the moment the split runs.
	BankCode, BankName, AccountNumber, AccountName, Narration string

	// Qualifying-inflow condition (Figma): "any", "min_amount" or "sender".
	ConditionType    string
	ConditionMinKobo int64
	ConditionSender  string
	// Execution mode (Figma): "per_inflow" (as money comes in) or "monthly_target".
	ExecutionMode          string
	MonthlyTargetKobo      int64
	AllocatedThisMonthKobo int64 // what this rule already received since the 1st (for monthly targets)
}

// Line is the engine's decision for one rule.
type Line struct {
	Rule                Rule
	RequestedKobo       int64
	AvailableBeforeKobo int64
	AllocatedKobo       int64
	SkipReason          string // empty means the rule was paid in full
}

// Plan is PlanFor with no special inflow details: the amount being split is the inflow.
func Plan(rules []Rule, baseKobo, availableKobo int64) ([]Line, int64) {
	return PlanFor(rules, baseKobo, availableKobo, Inflow{AmountKobo: baseKobo})
}

// PlanFor decides how much each rule receives. It never touches the database.
//
//   - Rules run by priority (1 first); equal priorities run oldest first.
//   - A rule whose condition doesn't match this inflow is skipped as "not applicable".
//   - Percentages are taken from baseKobo (the original salary), rounded DOWN to the kobo.
//   - A monthly-target rule takes at most what is left of its target this month.
//   - A rule that can't be paid in full is skipped, never part-paid; later rules still get their turn.
//   - The total allocated can never exceed availableKobo.
func PlanFor(rules []Rule, baseKobo, availableKobo int64, in Inflow) ([]Line, int64) {
	sorted := append([]Rule(nil), rules...)
	sort.SliceStable(sorted, func(i, j int) bool {
		if sorted[i].Priority != sorted[j].Priority {
			return sorted[i].Priority < sorted[j].Priority
		}
		return sorted[i].CreatedAt.Before(sorted[j].CreatedAt)
	})

	lines := make([]Line, 0, len(sorted))
	remaining := availableKobo
	var allocated int64

	for _, r := range sorted {
		line := Line{Rule: r, AvailableBeforeKobo: remaining}
		switch r.Method {
		case "fixed":
			line.RequestedKobo = r.AmountKobo
		case "percentage":
			line.RequestedKobo = baseKobo * r.PercentageBps / 10000 // integer division rounds down
		}

		if !conditionMet(r, in) {
			line.SkipReason = SkipConditionNotMet
			lines = append(lines, line)
			continue
		}
		if r.ExecutionMode == "monthly_target" {
			left := r.MonthlyTargetKobo - r.AllocatedThisMonthKobo
			if left <= 0 {
				line.SkipReason = SkipMonthlyTargetReached
				lines = append(lines, line)
				continue
			}
			if line.RequestedKobo > left {
				line.RequestedKobo = left // only top the target up, never past it
			}
		}

		switch {
		case line.RequestedKobo <= 0:
			line.SkipReason = SkipAmountTooSmall
		case line.RequestedKobo > remaining:
			line.SkipReason = SkipInsufficientFunds
		default:
			line.AllocatedKobo = line.RequestedKobo
			remaining -= line.RequestedKobo
			allocated += line.RequestedKobo
		}
		lines = append(lines, line)
	}
	return lines, allocated
}

// conditionMet checks a rule's qualifying-inflow condition against the money being split.
func conditionMet(r Rule, in Inflow) bool {
	switch r.ConditionType {
	case "min_amount":
		return in.AmountKobo >= r.ConditionMinKobo
	case "sender":
		return in.Sender != "" && SameName(in.Sender, r.ConditionSender)
	default: // "any" or empty
		return true
	}
}

// SameName compares two people's names the way a person would: case, punctuation, extra spaces and
// word order don't matter. "ADEBAYO, Funke" matches "Funke Adebayo".
func SameName(a, b string) bool {
	wa, wb := nameWords(a), nameWords(b)
	if len(wa) == 0 || len(wa) != len(wb) {
		return false
	}
	for w, n := range wa {
		if wb[w] != n {
			return false
		}
	}
	return true
}

func nameWords(s string) map[string]int {
	words := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
	m := make(map[string]int, len(words))
	for _, w := range words {
		m[w]++
	}
	return m
}

// NotApplicable reports skip reasons that come from the rule's own settings, not from missing money.
func NotApplicable(reason string) bool {
	return reason == SkipConditionNotMet || reason == SkipMonthlyTargetReached
}

// ExecutionStatus turns the lines into the overall status the PRD defines (FR-19).
// Rules that were "not applicable" (condition, monthly target) don't count as failures.
func ExecutionStatus(lines []Line) string {
	var allocated, pending, skipped, notApplicable int
	for _, l := range lines {
		switch {
		case NotApplicable(l.SkipReason):
			notApplicable++
		case l.SkipReason != "":
			skipped++
		case l.Rule.DestinationType == "beneficiary":
			allocated++
			pending++ // money is set aside; the bank transfer happens later
		default:
			allocated++
		}
	}
	switch {
	case allocated == 0 && skipped == 0 && notApplicable > 0:
		return "skipped" // no rule applied to this money: nothing went wrong
	case allocated == 0:
		return "failed"
	case pending > 0:
		return "pending"
	case skipped > 0:
		return "partially_completed"
	default:
		return "successful"
	}
}
