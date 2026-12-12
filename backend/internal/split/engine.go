package split

import (
	"context"
	"errors"
	"fmt"
	"html"
	"log"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/email"
	"paysplit/internal/ledger"
	"paysplit/internal/money"
)

type Engine struct {
	Pool     *pgxpool.Pool
	Mailer   email.Sender
	Timezone string // for "this month" in monthly-target rules
}

func (e *Engine) tz() string {
	if e.Timezone == "" {
		return "UTC"
	}
	return e.Timezone
}

type Outcome struct {
	ExecutionID    string
	Status         string
	AllocatedKobo  int64
	AlreadyExisted bool
}

type runInput struct {
	userID         string
	kycStatus      string
	salaryLedgerID string
	trigger        string
	paymentID      *string
	idempotencyKey *string
	baseKobo       int64
	availableKobo  int64
	sender         string // payer's name for automatic splits; empty for Run Now
}

// RunAutomatic splits one confirmed salary payment. Calling it twice for the same payment is harmless.
func (e *Engine) RunAutomatic(ctx context.Context, paymentID string) (Outcome, error) {
	tx, err := e.Pool.Begin(ctx)
	if err != nil {
		return Outcome{}, err
	}
	defer tx.Rollback(ctx)

	var userID, payer string
	var amount int64
	if err := tx.QueryRow(ctx,
		`SELECT user_id, amount_kobo, COALESCE(payer_name, '') FROM salary_payments WHERE id = $1`, paymentID,
	).Scan(&userID, &amount, &payer); err != nil {
		return Outcome{}, fmt.Errorf("load salary payment: %w", err)
	}

	in, err := lockUser(ctx, tx, userID)
	if err != nil {
		return Outcome{}, err
	}

	// Already split? Then there is nothing to do.
	var existing Outcome
	err = tx.QueryRow(ctx,
		`SELECT id, status, allocated_kobo FROM split_executions
		  WHERE salary_payment_id = $1 AND trigger = 'automatic'`, paymentID,
	).Scan(&existing.ExecutionID, &existing.Status, &existing.AllocatedKobo)
	if err == nil {
		existing.AlreadyExisted = true
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return Outcome{}, fmt.Errorf("check existing execution: %w", err)
	}

	balance, err := ledger.Balance(ctx, tx, in.salaryLedgerID)
	if err != nil {
		return Outcome{}, fmt.Errorf("salary balance: %w", err)
	}

	in.trigger = "automatic"
	in.paymentID = &paymentID
	in.baseKobo = amount
	in.sender = payer
	// Only this salary is split automatically; older leftovers stay put (PRD FR-19).
	in.availableKobo = min(amount, max(balance, 0))

	out, lines, err := e.execute(ctx, tx, in)
	if err != nil {
		return Outcome{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Outcome{}, fmt.Errorf("commit split: %w", err)
	}
	e.notify(ctx, in, out, lines)
	return out, nil
}

// lockUser holds the user's row for the whole split, so two splits for one user never run at once.
func lockUser(ctx context.Context, tx pgx.Tx, userID string) (runInput, error) {
	in := runInput{userID: userID}
	err := tx.QueryRow(ctx,
		`SELECT u.kyc_status, sa.ledger_account_id
		   FROM users u JOIN salary_accounts sa ON sa.user_id = u.id
		  WHERE u.id = $1
		  FOR UPDATE OF u`, userID,
	).Scan(&in.kycStatus, &in.salaryLedgerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return in, ErrNoSalaryAccount
	}
	if err != nil {
		return in, fmt.Errorf("lock user: %w", err)
	}
	return in, nil
}

// execute plans and records one split inside the caller's transaction.
func (e *Engine) execute(ctx context.Context, tx pgx.Tx, in runInput) (Outcome, []Line, error) {
	if in.kycStatus != "approved" {
		return recordSkipped(ctx, tx, in, "Identity verification is not approved, so no money was moved.")
	}
	rules, err := loadActiveRules(ctx, tx, in.userID, e.tz())
	if err != nil {
		return Outcome{}, nil, err
	}
	if len(rules) == 0 {
		return recordSkipped(ctx, tx, in, "There were no active split rules.")
	}
	if in.availableKobo <= 0 {
		return recordSkipped(ctx, tx, in, "There was no unallocated salary to split.")
	}

	// For an automatic split the inflow is the salary payment; for Run Now it's the balance being split.
	lines, allocated := PlanFor(rules, in.baseKobo, in.availableKobo, Inflow{AmountKobo: in.baseKobo, Sender: in.sender})
	status := ExecutionStatus(lines)

	var execID string
	if err := tx.QueryRow(ctx,
		`INSERT INTO split_executions
		   (user_id, salary_payment_id, trigger, idempotency_key, base_kobo, available_kobo, allocated_kobo, status)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
		in.userID, in.paymentID, in.trigger, in.idempotencyKey, in.baseKobo, in.availableKobo, allocated, status,
	).Scan(&execID); err != nil {
		return Outcome{}, nil, fmt.Errorf("insert execution: %w", err)
	}

	var payoutsID string
	if err := tx.QueryRow(ctx,
		`SELECT id FROM ledger_accounts WHERE kind = 'system_payouts_pending' AND user_id IS NULL`,
	).Scan(&payoutsID); err != nil {
		return Outcome{}, nil, fmt.Errorf("load payouts ledger account: %w", err)
	}

	for _, l := range lines {
		if err := recordLine(ctx, tx, in, execID, payoutsID, l); err != nil {
			return Outcome{}, nil, err
		}
	}

	// Defence in depth: whatever happened above, the salary page may never go below zero.
	bal, err := ledger.Balance(ctx, tx, in.salaryLedgerID)
	if err != nil {
		return Outcome{}, nil, err
	}
	if bal < 0 {
		return Outcome{}, nil, fmt.Errorf("split would overdraw the salary account (balance %d)", bal)
	}
	return Outcome{ExecutionID: execID, Status: status, AllocatedKobo: allocated}, lines, nil
}

func recordSkipped(ctx context.Context, tx pgx.Tx, in runInput, note string) (Outcome, []Line, error) {
	var execID string
	err := tx.QueryRow(ctx,
		`INSERT INTO split_executions
		   (user_id, salary_payment_id, trigger, idempotency_key, base_kobo, available_kobo, status, note)
		 VALUES ($1, $2, $3, $4, $5, $6, 'skipped', $7) RETURNING id`,
		in.userID, in.paymentID, in.trigger, in.idempotencyKey, in.baseKobo, max(in.availableKobo, 0), note,
	).Scan(&execID)
	if err != nil {
		return Outcome{}, nil, fmt.Errorf("record skipped execution: %w", err)
	}
	return Outcome{ExecutionID: execID, Status: "skipped"}, nil, nil
}

// recordLine writes one allocation and, if it was paid, its ledger entry (and transfer, for beneficiaries).
func recordLine(ctx context.Context, tx pgx.Tx, in runInput, execID, payoutsID string, l Line) error {
	status := "skipped"
	if l.SkipReason == "" {
		status = "successful"
		if l.Rule.DestinationType == "beneficiary" {
			status = "pending"
		}
	}
	ruleValue := l.Rule.AmountKobo
	if l.Rule.Method == "percentage" {
		ruleValue = l.Rule.PercentageBps
	}

	var allocID string
	err := tx.QueryRow(ctx,
		`INSERT INTO split_allocations
		   (execution_id, rule_id, rule_name, destination_type, wallet_id, beneficiary_id, destination_name,
		    priority, method, rule_value, requested_kobo, allocated_kobo, available_before_kobo, status, skip_reason)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
		execID, l.Rule.ID, l.Rule.Name, l.Rule.DestinationType, nilIfEmpty(l.Rule.WalletID),
		nilIfEmpty(l.Rule.BeneficiaryID), l.Rule.DestinationName, l.Rule.Priority, l.Rule.Method, ruleValue,
		l.RequestedKobo, l.AllocatedKobo, l.AvailableBeforeKobo, status, nilIfEmpty(l.SkipReason),
	).Scan(&allocID)
	if err != nil {
		return fmt.Errorf("insert allocation: %w", err)
	}
	if l.SkipReason != "" {
		return nil
	}

	posting := ledger.Posting{
		Reference: "alloc:" + allocID,
		Entries:   []ledger.Entry{{AccountID: in.salaryLedgerID, Direction: ledger.Debit, AmountKobo: l.AllocatedKobo}},
	}
	if l.Rule.DestinationType == "wallet" {
		posting.Kind = "wallet_allocation"
		posting.Description = "Split to wallet: " + l.Rule.DestinationName
		posting.Entries = append(posting.Entries,
			ledger.Entry{AccountID: l.Rule.WalletLedgerID, Direction: ledger.Credit, AmountKobo: l.AllocatedKobo})
	} else {
		posting.Kind = "payout_reserved"
		posting.Description = "Set aside for transfer to " + l.Rule.DestinationName
		posting.Entries = append(posting.Entries,
			ledger.Entry{AccountID: payoutsID, Direction: ledger.Credit, AmountKobo: l.AllocatedKobo})
	}

	ledgerTxID, err := ledger.Post(ctx, tx, posting)
	if err != nil {
		return fmt.Errorf("post allocation to ledger: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`UPDATE split_allocations SET ledger_transaction_id = $2 WHERE id = $1`, allocID, ledgerTxID); err != nil {
		return fmt.Errorf("link allocation ledger entry: %w", err)
	}

	if l.Rule.DestinationType == "beneficiary" {
		reference := "PS" + strings.ReplaceAll(allocID, "-", "")
		if _, err := tx.Exec(ctx,
			`INSERT INTO transfers
			   (user_id, allocation_id, beneficiary_id, amount_kobo, reference,
			    beneficiary_name, bank_code, bank_name, account_number, account_name, narration)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
			in.userID, allocID, l.Rule.BeneficiaryID, l.AllocatedKobo, reference,
			l.Rule.DestinationName, l.Rule.BankCode, l.Rule.BankName, l.Rule.AccountNumber,
			nilIfEmpty(l.Rule.AccountName), nilIfEmpty(l.Rule.Narration)); err != nil {
			return fmt.Errorf("create transfer: %w", err)
		}
	}
	return nil
}

// loadActiveRules reads the user's active rules whose destination still exists,
// with what each rule already received this month (for monthly targets).
func loadActiveRules(ctx context.Context, q queryer, userID, tz string) ([]Rule, error) {
	rows, err := q.Query(ctx,
		`SELECT r.id, r.name, r.priority, r.created_at, r.method,
		        COALESCE(r.amount_kobo, 0), COALESCE(r.percentage_bps, 0),
		        CASE WHEN r.wallet_id IS NOT NULL THEN 'wallet' ELSE 'beneficiary' END,
		        COALESCE(r.wallet_id::text, ''), COALESCE(r.beneficiary_id::text, ''),
		        COALESCE(w.name, b.name), COALESCE(w.ledger_account_id::text, ''),
		        COALESCE(b.bank_code, ''), COALESCE(b.bank_name, ''), COALESCE(b.account_number, ''),
		        COALESCE(b.account_name, ''), COALESCE(b.narration, ''),
		        r.condition_type, COALESCE(r.condition_min_kobo, 0), COALESCE(r.condition_sender, ''),
		        r.execution_mode, COALESCE(r.monthly_target_kobo, 0),
		        COALESCE((SELECT SUM(a.allocated_kobo) FROM split_allocations a
		                   WHERE a.rule_id = r.id AND a.status IN ('successful', 'pending')
		                     AND a.created_at >= (date_trunc('month', now() AT TIME ZONE $2) AT TIME ZONE $2)), 0)::bigint
		   FROM split_rules r
		   LEFT JOIN wallets w       ON w.id = r.wallet_id AND w.archived_at IS NULL
		   LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id AND b.archived_at IS NULL
		  WHERE r.user_id = $1 AND r.status = 'active' AND r.archived_at IS NULL
		    AND (w.id IS NOT NULL OR b.id IS NOT NULL)`, userID, tz)
	if err != nil {
		return nil, fmt.Errorf("load rules: %w", err)
	}
	defer rows.Close()

	var rules []Rule
	for rows.Next() {
		var r Rule
		var priority int16
		var bps int32
		if err := rows.Scan(&r.ID, &r.Name, &priority, &r.CreatedAt, &r.Method, &r.AmountKobo, &bps,
			&r.DestinationType, &r.WalletID, &r.BeneficiaryID, &r.DestinationName, &r.WalletLedgerID,
			&r.BankCode, &r.BankName, &r.AccountNumber, &r.AccountName, &r.Narration,
			&r.ConditionType, &r.ConditionMinKobo, &r.ConditionSender,
			&r.ExecutionMode, &r.MonthlyTargetKobo, &r.AllocatedThisMonthKobo); err != nil {
			return nil, fmt.Errorf("scan rule: %w", err)
		}
		r.Priority = int(priority)
		r.PercentageBps = int64(bps)
		rules = append(rules, r)
	}
	return rules, rows.Err()
}

// ---------- Background work ----------

// Trigger runs the automatic split in the background, so the provider's webhook gets its answer quickly.
// If it fails, the sweeper picks the payment up again.
func (e *Engine) Trigger(paymentID string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		defer cancel()
		out, err := e.RunAutomatic(ctx, paymentID)
		if err != nil {
			log.Printf("automatic split for payment %s failed (the sweeper will retry): %v", paymentID, err)
			return
		}
		log.Printf("automatic split for payment %s: status=%s allocated_kobo=%d", paymentID, out.Status, out.AllocatedKobo)
	}()
}

// StartSweeper finds salary payments that were never split (a crash, a network failure) and splits them.
func (e *Engine) StartSweeper(ctx context.Context, every time.Duration) {
	go func() {
		ticker := time.NewTicker(every)
		defer ticker.Stop()
		for {
			e.sweepOnce(ctx)
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
}

func (e *Engine) sweepOnce(ctx context.Context) {
	rows, err := e.Pool.Query(ctx,
		`SELECT sp.id FROM salary_payments sp
		  WHERE NOT EXISTS (SELECT 1 FROM split_executions se
		                     WHERE se.salary_payment_id = sp.id AND se.trigger = 'automatic')
		  ORDER BY sp.received_at LIMIT 20`)
	if err != nil {
		log.Printf("sweeper: %v", err)
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	for _, id := range ids {
		runCtx, cancel := context.WithTimeout(ctx, time.Minute)
		out, err := e.RunAutomatic(runCtx, id)
		cancel()
		if err != nil {
			log.Printf("sweeper: split for payment %s failed: %v", id, err)
			continue
		}
		log.Printf("sweeper: split payment %s: status=%s allocated_kobo=%d", id, out.Status, out.AllocatedKobo)
	}
}

// ---------- Notification ----------

var statusLabels = map[string]string{
	"successful": "completed", "partially_completed": "partially completed",
	"pending": "done, transfers on their way", "failed": "nothing could be allocated",
}

func (e *Engine) notify(ctx context.Context, in runInput, out Outcome, lines []Line) {
	if out.Status == "skipped" || len(lines) == 0 {
		return
	}
	var to, name string
	var wants bool // the user's "Split summary" email switch (Profile & Setting)
	if err := e.Pool.QueryRow(ctx,
		`SELECT email, first_name, notify_split_summary FROM users WHERE id = $1`, in.userID,
	).Scan(&to, &name, &wants); err != nil {
		log.Printf("split email: load user: %v", err)
		return
	}
	if !wants {
		return
	}

	var b strings.Builder
	fmt.Fprintf(&b, "<p>Hi %s,</p><p>Your salary split has run. <strong>%s</strong> was allocated and "+
		"<strong>%s</strong> stays in your salary account.</p><ul>",
		html.EscapeString(name), money.FormatNaira(out.AllocatedKobo),
		money.FormatNaira(in.availableKobo-out.AllocatedKobo))
	for _, l := range lines {
		dest := html.EscapeString(l.Rule.DestinationName)
		switch {
		case l.SkipReason == SkipInsufficientFunds:
			fmt.Fprintf(&b, "<li>%s: skipped. It needed %s but only %s was left.</li>",
				dest, money.FormatNaira(l.RequestedKobo), money.FormatNaira(l.AvailableBeforeKobo))
		case l.SkipReason == SkipConditionNotMet:
			fmt.Fprintf(&b, "<li>%s: not applied (this payment didn't meet the rule's condition).</li>", dest)
		case l.SkipReason == SkipMonthlyTargetReached:
			fmt.Fprintf(&b, "<li>%s: not applied (its monthly target is already reached).</li>", dest)
		case l.SkipReason != "":
			fmt.Fprintf(&b, "<li>%s: skipped (the amount was too small).</li>", dest)
		case l.Rule.DestinationType == "beneficiary":
			fmt.Fprintf(&b, "<li>%s: %s, transfer on its way.</li>", dest, money.FormatNaira(l.AllocatedKobo))
		default:
			fmt.Fprintf(&b, "<li>%s: %s moved to your wallet.</li>", dest, money.FormatNaira(l.AllocatedKobo))
		}
	}
	b.WriteString("</ul>")

	if err := e.Mailer.Send(ctx, email.Message{
		ToEmail: to, ToName: name,
		Subject: "Your salary split: " + statusLabels[out.Status],
		HTML:    b.String(),
	}); err != nil {
		log.Printf("split email failed for user %s: %v", in.userID, err)
	}
}

func nilIfEmpty(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
