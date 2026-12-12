package split

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"paysplit/internal/ledger"
)

var (
	ErrNoSalaryAccount = errors.New("split: user has no salary account")
	ErrNoActiveRules   = errors.New("split: no active split rules")
	ErrNothingToSplit  = errors.New("split: no unallocated salary to split")
	ErrPreviewOutdated = errors.New("split: balance changed since the preview")
)

// queryer is anything that can run a multi-row query: the pool or a transaction.
type queryer interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

type Preview struct {
	AvailableKobo int64  `json:"available_kobo"`
	AllocatedKobo int64  `json:"allocated_kobo"`
	RemainingKobo int64  `json:"remaining_kobo"`
	CanRun        bool   `json:"can_run"`
	Reason        string `json:"reason,omitempty"`
	Lines         []Line `json:"-"`
}

// Preview shows what Run Now would do right now. It changes nothing.
func (e *Engine) Preview(ctx context.Context, userID, kycStatus string) (Preview, error) {
	var salaryLedgerID string
	err := e.Pool.QueryRow(ctx,
		`SELECT ledger_account_id FROM salary_accounts WHERE user_id = $1`, userID).Scan(&salaryLedgerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Preview{}, ErrNoSalaryAccount
	}
	if err != nil {
		return Preview{}, err
	}

	balance, err := ledger.Balance(ctx, e.Pool, salaryLedgerID)
	if err != nil {
		return Preview{}, err
	}
	rules, err := loadActiveRules(ctx, e.Pool, userID, e.tz())
	if err != nil {
		return Preview{}, err
	}

	p := Preview{AvailableKobo: max(balance, 0)}
	// Run Now has no single incoming payment: the balance is the "inflow" and the sender is unknown.
	p.Lines, p.AllocatedKobo = PlanFor(rules, p.AvailableKobo, p.AvailableKobo, Inflow{AmountKobo: p.AvailableKobo})
	p.RemainingKobo = p.AvailableKobo - p.AllocatedKobo

	switch {
	case kycStatus != "approved":
		p.Reason = "Complete identity verification to run a split."
	case len(rules) == 0:
		p.Reason = "Activate at least one split rule first."
	case p.AvailableKobo == 0:
		p.Reason = "There's no unallocated salary to split right now."
	default:
		p.CanRun = true
	}
	return p, nil
}

// RunManual carries out Run Now. The same idempotency key always returns the same execution.
func (e *Engine) RunManual(ctx context.Context, userID, key string, expectedAvailable int64) (Outcome, error) {
	tx, err := e.Pool.Begin(ctx)
	if err != nil {
		return Outcome{}, err
	}
	defer tx.Rollback(ctx)

	in, err := lockUser(ctx, tx, userID)
	if err != nil {
		return Outcome{}, err
	}

	// This button press was already handled: return the same result, run nothing.
	var existing Outcome
	err = tx.QueryRow(ctx,
		`SELECT id, status, allocated_kobo FROM split_executions WHERE user_id = $1 AND idempotency_key = $2`,
		userID, key).Scan(&existing.ExecutionID, &existing.Status, &existing.AllocatedKobo)
	if err == nil {
		existing.AlreadyExisted = true
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return Outcome{}, fmt.Errorf("check idempotency key: %w", err)
	}

	balance, err := ledger.Balance(ctx, tx, in.salaryLedgerID)
	if err != nil {
		return Outcome{}, err
	}
	if balance <= 0 {
		return Outcome{}, ErrNothingToSplit
	}
	if balance != expectedAvailable {
		return Outcome{}, ErrPreviewOutdated
	}
	rules, err := loadActiveRules(ctx, tx, userID, e.tz())
	if err != nil {
		return Outcome{}, err
	}
	if len(rules) == 0 {
		return Outcome{}, ErrNoActiveRules
	}

	in.trigger = "manual"
	in.idempotencyKey = &key
	in.baseKobo = balance
	in.availableKobo = balance

	out, lines, err := e.execute(ctx, tx, in)
	if err != nil {
		return Outcome{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Outcome{}, fmt.Errorf("commit manual split: %w", err)
	}
	e.notify(ctx, in, out, lines)
	return out, nil
}
