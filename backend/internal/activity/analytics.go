package activity

import (
	"net/http"
	"time"

	"paysplit/internal/auth"
	"paysplit/internal/httpx"
)

// Analytics (Figma "Analytics"): the four headline cards for a chosen period.
// The chart and the partition ring on the same page reuse /api/insights.

type Analytics struct {
	Period string    `json:"period"`
	From   time.Time `json:"from"`
	To     time.Time `json:"to"`

	// Card 1: Total Confirmed Inflow
	InflowKobo     int64 `json:"inflow_kobo"`
	InflowPayments int64 `json:"inflow_payments"`
	InflowSplit    int64 `json:"inflow_payments_split"` // payments the automatic split has already run on

	// Card 2: Total Funds Distributed (wallet moves + bank transfers that succeeded)
	ToWalletsKobo       int64 `json:"to_wallets_kobo"`
	ToBeneficiariesKobo int64 `json:"to_beneficiaries_kobo"`
	HeldKobo            int64 `json:"held_kobo"` // bank transfers not finished yet

	// Card 3: Rule Execution Success
	Settled        int64 `json:"settled"`         // rule allocations that completed
	Held           int64 `json:"held"`            // waiting (bank transfer in progress)
	Failed         int64 `json:"failed"`          // failed, or skipped for lack of money
	ConditionSkips int64 `json:"condition_skips"` // didn't apply (condition / monthly target): not counted as failures

	// Card 4: Monthly Target Attainment (always this calendar month)
	MonthlyRules int64 `json:"monthly_rules"`
	MonthlyMet   int64 `json:"monthly_rules_met"`
}

// periodBounds turns a period name into [from, to) in the app's time zone.
func periodBounds(period string, now time.Time) (string, time.Time, time.Time) {
	y, m, _ := now.Date()
	monthStart := time.Date(y, m, 1, 0, 0, 0, 0, now.Location())
	switch period {
	case "last_month":
		return period, monthStart.AddDate(0, -1, 0), monthStart
	case "last_3_months":
		return period, monthStart.AddDate(0, -2, 0), monthStart.AddDate(0, 1, 0)
	case "this_year":
		return period, time.Date(y, 1, 1, 0, 0, 0, 0, now.Location()), time.Date(y+1, 1, 1, 0, 0, 0, 0, now.Location())
	default:
		return "this_month", monthStart, monthStart.AddDate(0, 1, 0)
	}
}

// Analytics: GET /api/analytics?period=this_month|last_month|last_3_months|this_year
func (h *Handler) Analytics(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	loc, err := time.LoadLocation(h.Timezone)
	if err != nil {
		loc = time.UTC
	}
	var a Analytics
	a.Period, a.From, a.To = periodBounds(r.URL.Query().Get("period"), time.Now().In(loc))

	err = h.Pool.QueryRow(ctx, `
		SELECT
		  -- 1. salary that arrived in the period, and how many of those payments were split
		  (SELECT COALESCE(SUM(p.amount_kobo), 0)::bigint FROM salary_payments p
		    WHERE p.user_id = $1 AND p.received_at >= $2 AND p.received_at < $3),
		  (SELECT COUNT(*) FROM salary_payments p
		    WHERE p.user_id = $1 AND p.received_at >= $2 AND p.received_at < $3),
		  (SELECT COUNT(*) FROM salary_payments p
		    WHERE p.user_id = $1 AND p.received_at >= $2 AND p.received_at < $3
		      AND EXISTS (SELECT 1 FROM split_executions e WHERE e.salary_payment_id = p.id)),
		  -- 2. money moved: wallets (completed) and bank transfers (succeeded / still on the way)
		  (SELECT COALESCE(SUM(a.allocated_kobo), 0)::bigint FROM split_allocations a
		     JOIN split_executions e ON e.id = a.execution_id
		    WHERE e.user_id = $1 AND a.destination_type = 'wallet' AND a.status = 'successful'
		      AND a.created_at >= $2 AND a.created_at < $3),
		  (SELECT COALESCE(SUM(t.amount_kobo), 0)::bigint FROM transfers t
		    WHERE t.user_id = $1 AND t.status = 'success' AND t.created_at >= $2 AND t.created_at < $3),
		  (SELECT COALESCE(SUM(t.amount_kobo), 0)::bigint FROM transfers t
		    WHERE t.user_id = $1 AND t.status IN ('pending', 'processing', 'awaiting_authorization')
		      AND t.created_at >= $2 AND t.created_at < $3),
		  -- 3. how each rule's turn went
		  s.settled, s.held, s.failed, s.condition_skips,
		  -- 4. monthly-target rules that are active, and how many reached their target this month
		  (SELECT COUNT(*) FROM split_rules r
		    WHERE r.user_id = $1 AND r.status = 'active' AND r.archived_at IS NULL AND r.execution_mode = 'monthly_target'),
		  (SELECT COUNT(*) FROM split_rules r
		    WHERE r.user_id = $1 AND r.status = 'active' AND r.archived_at IS NULL AND r.execution_mode = 'monthly_target'
		      AND (SELECT COALESCE(SUM(a.allocated_kobo), 0) FROM split_allocations a
		            WHERE a.rule_id = r.id AND a.status IN ('successful', 'pending') AND a.created_at >= $4)
		          >= r.monthly_target_kobo)
		FROM (
		  SELECT COUNT(*) FILTER (WHERE a.status = 'successful') AS settled,
		         COUNT(*) FILTER (WHERE a.status = 'pending') AS held,
		         COUNT(*) FILTER (WHERE a.status = 'failed'
		                             OR (a.status = 'skipped' AND COALESCE(a.skip_reason, '') NOT IN
		                                 ('condition_not_met', 'monthly_target_reached'))) AS failed,
		         COUNT(*) FILTER (WHERE a.status = 'skipped'
		                            AND a.skip_reason IN ('condition_not_met', 'monthly_target_reached')) AS condition_skips
		    FROM split_allocations a JOIN split_executions e ON e.id = a.execution_id
		   WHERE e.user_id = $1 AND a.created_at >= $2 AND a.created_at < $3
		) s`,
		user.ID, a.From, a.To, monthStart(time.Now().In(loc)),
	).Scan(&a.InflowKobo, &a.InflowPayments, &a.InflowSplit,
		&a.ToWalletsKobo, &a.ToBeneficiariesKobo, &a.HeldKobo,
		&a.Settled, &a.Held, &a.Failed, &a.ConditionSkips,
		&a.MonthlyRules, &a.MonthlyMet)
	if err != nil {
		internalError(w, "analytics", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, a)
}

func monthStart(now time.Time) time.Time {
	y, m, _ := now.Date()
	return time.Date(y, m, 1, 0, 0, 0, 0, now.Location())
}
