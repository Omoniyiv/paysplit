

package split

import (
	"sort"
	"time"
)

const (
	SkipInsufficientFunds = "insufficient_funds"
	SkipAmountTooSmall    = "amount_too_small"
)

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
}

// Line is the engine's decision for one rule.
type Line struct {
	Rule                Rule
	RequestedKobo       int64
	AvailableBeforeKobo int64
	AllocatedKobo       int64
	SkipReason          string // empty means the rule was paid in full
}

// Plan decides how much each rule receives. It never touches the database.
//
//   - Rules run by priority (1 first); equal priorities run oldest first.
//   - Percentages are taken from baseKobo (the original salary), rounded DOWN to the kobo.
//   - A rule that can't be paid in full is skipped, never part-paid; later rules still get their turn.
//   - The total allocated can never exceed availableKobo.
func Plan(rules []Rule, baseKobo, availableKobo int64) ([]Line, int64) {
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

// ExecutionStatus turns the lines into the overall status the PRD defines (FR-19).
func ExecutionStatus(lines []Line) string {
	var allocated, pending, skipped int
	for _, l := range lines {
		switch {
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