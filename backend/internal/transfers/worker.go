package transfers

import (
	"context"
	"errors"
	"fmt"
	"html"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/email"
	"paysplit/internal/ledger"
	"paysplit/internal/money"
	"paysplit/internal/payments"
)

type Worker struct {
	Pool     *pgxpool.Pool
	Provider payments.Provider
	Mailer   email.Sender
}

type job struct {
	ID, UserID, Reference, Status            string
	AmountKobo                               int64
	Attempts                                 int // attempts made BEFORE this run
	BeneficiaryName, BankCode, AccountNumber string
	AccountName, Narration                   *string
}

// backoff: 30s, 1m, 2m, 4m … capped at 32 minutes.
func backoff(attempt int) time.Duration {
	if attempt < 1 {
		attempt = 1
	}
	return 30 * time.Second << min(attempt-1, 6)
}

// isPermanentRefusal: the provider clearly said no to THIS transfer, so the money never left.
// Problems on our side (keys, our wallet balance) are never the user's fault and are retried.
func isPermanentRefusal(err error) (string, bool) {
	var refused *payments.ProviderError
	if !errors.As(err, &refused) {
		return "", false
	}
	switch {
	case refused.Status == http.StatusUnauthorized, refused.Status == http.StatusForbidden:
		return "", false
	case refused.Code == "D04": // insufficient balance in OUR wallet
		return "", false
	case refused.Status >= 400 && refused.Status < 500, refused.Status == http.StatusOK:
		return refused.Message, true
	default:
		return "", false
	}
}

// ---------- The loop ----------

func (w *Worker) Start(ctx context.Context, every time.Duration) {
	if w.Provider == nil {
		log.Println("transfer worker disabled: no payment provider configured")
		return
	}
	go func() {
		ticker := time.NewTicker(every)
		defer ticker.Stop()
		for {
			w.RunOnce(ctx)
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
}

func (w *Worker) RunOnce(ctx context.Context) {
	rows, err := w.Pool.Query(ctx,
		`SELECT id FROM transfers
		  WHERE status IN ('pending','processing') AND next_attempt_at <= now()
		  ORDER BY next_attempt_at LIMIT 10`)
	if err != nil {
		log.Printf("transfer worker: %v", err)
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
		jobCtx, cancel := context.WithTimeout(ctx, time.Minute)
		if err := w.process(jobCtx, id); err != nil {
			log.Printf("transfer %s: %v", id, err)
		}
		cancel()
	}
}

// ---------- One transfer ----------

func (w *Worker) process(ctx context.Context, id string) error {
	j, err := w.claim(ctx, id)
	if err != nil || j == nil {
		return err
	}

	res, err := w.attempt(ctx, j)
	if err != nil {
		// No clear answer. Mark it "processing" so the next attempt ASKS before sending.
		_, dbErr := w.Pool.Exec(ctx,
			`UPDATE transfers SET status = 'processing', last_error = $2, updated_at = now()
			  WHERE id = $1 AND status IN ('pending','processing')`, j.ID, truncate(err.Error(), 500))
		log.Printf("transfer %s (%s): will retry: %v", j.ID, j.Reference, err)
		return dbErr
	}
	log.Printf("transfer %s (%s): provider says %s", j.ID, j.Reference, res.State)
	return w.Apply(ctx, j.ID, res)
}

// claim takes one due transfer and books the next attempt time, so no other worker takes it meanwhile.
func (w *Worker) claim(ctx context.Context, id string) (*job, error) {
	tx, err := w.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var j job
	err = tx.QueryRow(ctx,
		`SELECT id, user_id, reference, status, amount_kobo, attempts,
		        beneficiary_name, bank_code, account_number, account_name, narration
		   FROM transfers
		  WHERE id = $1 AND status IN ('pending','processing') AND next_attempt_at <= now()
		  FOR UPDATE SKIP LOCKED`, id,
	).Scan(&j.ID, &j.UserID, &j.Reference, &j.Status, &j.AmountKobo, &j.Attempts,
		&j.BeneficiaryName, &j.BankCode, &j.AccountNumber, &j.AccountName, &j.Narration)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil // another worker has it, or it's no longer due
	}
	if err != nil {
		return nil, fmt.Errorf("claim: %w", err)
	}

	if _, err := tx.Exec(ctx,
		`UPDATE transfers SET attempts = attempts + 1,
		        next_attempt_at = now() + make_interval(secs => $2), updated_at = now()
		  WHERE id = $1`, j.ID, backoff(j.Attempts+1).Seconds()); err != nil {
		return nil, fmt.Errorf("book next attempt: %w", err)
	}
	return &j, tx.Commit(ctx)
}

// attempt asks or sends, and never sends a transfer the provider might already have.
func (w *Worker) attempt(ctx context.Context, j *job) (payments.TransferResult, error) {
	if j.Status == "processing" || j.Attempts > 0 {
		res, err := w.Provider.TransferStatus(ctx, j.Reference)
		if err != nil {
			return res, err
		}
		if res.State != payments.TransferNotFound {
			return res, nil
		}
		// The provider has never seen this reference: the money certainly hasn't left. Safe to send.
	}

	name, err := w.accountName(ctx, j)
	if reason, permanent := isPermanentRefusal(err); permanent {
		return payments.TransferResult{State: payments.TransferFailed,
			Message: "The beneficiary's account could not be verified: " + reason}, nil
	}
	if err != nil {
		return payments.TransferResult{}, err
	}

	narration := "PaySplit salary split"
	if j.Narration != nil {
		narration = *j.Narration
	}
	res, err := w.Provider.SendTransfer(ctx, payments.TransferRequest{
		Reference: j.Reference, AmountKobo: j.AmountKobo, Narration: narration,
		BankCode: j.BankCode, AccountNumber: j.AccountNumber, AccountName: name,
	})
	if errors.Is(err, payments.ErrDuplicateReference) {
		return w.Provider.TransferStatus(ctx, j.Reference) // it was already sent: ask, never resend
	}
	if reason, permanent := isPermanentRefusal(err); permanent {
		return payments.TransferResult{State: payments.TransferFailed, Message: reason}, nil
	}
	return res, err
}

// accountName uses the saved name, or looks it up once and saves it.
func (w *Worker) accountName(ctx context.Context, j *job) (string, error) {
	if j.AccountName != nil && *j.AccountName != "" {
		return *j.AccountName, nil
	}
	name, err := w.Provider.ResolveAccount(ctx, j.BankCode, j.AccountNumber)
	if err != nil {
		return "", err
	}
	_, _ = w.Pool.Exec(ctx, `UPDATE transfers SET account_name = $2 WHERE id = $1`, j.ID, name)

	return name, nil
}

// ---------- Acting on the provider's answer ----------

// Apply records a provider answer. Final answers are applied once; repeats are ignored.
func (w *Worker) Apply(ctx context.Context, transferID string, res payments.TransferResult) error {
	switch res.State {
	case payments.TransferSuccess:
		return w.settle(ctx, transferID, res)
	case payments.TransferFailed:
		return w.reverse(ctx, transferID, res)
	case payments.TransferAwaitingAuth:
		_, err := w.Pool.Exec(ctx,
			`UPDATE transfers SET status = 'awaiting_authorization', fee_kobo = $2,
			        provider_reference = COALESCE(NULLIF($3, ''), provider_reference),
			        last_error = NULL, updated_at = now()
			  WHERE id = $1 AND status IN ('pending','processing','awaiting_authorization')`,
			transferID, res.FeeKobo, res.ProviderReference)
		return err
	default: // pending, or not found right after an authorization: keep checking
		_, err := w.Pool.Exec(ctx,
			`UPDATE transfers SET status = 'processing', updated_at = now(),
			        provider_reference = COALESCE(NULLIF($2, ''), provider_reference)
			  WHERE id = $1 AND status IN ('pending','processing','awaiting_authorization')`,
			transferID, res.ProviderReference)
		return err
	}
}

type finalRow struct {
	userID, allocationID, executionID, status string
	amount                                    int64
}

// lockForFinal holds the transfer. ok is false if it's already final (nothing more to do).
func lockForFinal(ctx context.Context, tx pgx.Tx, id string) (finalRow, bool, error) {
	var f finalRow
	err := tx.QueryRow(ctx,
		`SELECT t.user_id, t.allocation_id, a.execution_id, t.status, t.amount_kobo
		   FROM transfers t JOIN split_allocations a ON a.id = t.allocation_id
		  WHERE t.id = $1 FOR UPDATE OF t`, id,
	).Scan(&f.userID, &f.allocationID, &f.executionID, &f.status, &f.amount)
	if err != nil {
		return f, false, fmt.Errorf("lock transfer: %w", err)
	}
	return f, f.status != "success" && f.status != "failed" && f.status != "reversed", nil
}

func systemAccount(ctx context.Context, tx pgx.Tx, kind string) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `SELECT id FROM ledger_accounts WHERE kind = $1 AND user_id IS NULL`, kind).Scan(&id)
	return id, err
}

// settle: the money really left. Payouts-in-flight and the bank both go down; the fee is PaySplit's expense.
func (w *Worker) settle(ctx context.Context, id string, res payments.TransferResult) error {
	tx, err := w.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	f, open, err := lockForFinal(ctx, tx, id)
	if err != nil || !open {
		return err
	}
	bankID, err := systemAccount(ctx, tx, "system_bank")
	if err != nil {
		return err
	}
	payoutsID, err := systemAccount(ctx, tx, "system_payouts_pending")
	if err != nil {
		return err
	}
	feesID, err := systemAccount(ctx, tx, "system_provider_fees")
	if err != nil {
		return err
	}

	entries := []ledger.Entry{{AccountID: payoutsID, Direction: ledger.Debit, AmountKobo: f.amount}}
	if res.FeeKobo > 0 {
		entries = append(entries, ledger.Entry{AccountID: feesID, Direction: ledger.Debit, AmountKobo: res.FeeKobo})
	}
	entries = append(entries, ledger.Entry{AccountID: bankID, Direction: ledger.Credit, AmountKobo: f.amount + res.FeeKobo})

	if _, err := ledger.Post(ctx, tx, ledger.Posting{
		Reference: "transfer:" + id + ":settled", Kind: "payout_settled",
		Description: "Transfer completed", Entries: entries,
	}); err != nil {
		return fmt.Errorf("post settlement: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`UPDATE transfers SET status = 'success', fee_kobo = $2,
		        provider_reference = COALESCE(NULLIF($3, ''), provider_reference),
		        last_error = NULL, completed_at = now(), updated_at = now()
		  WHERE id = $1`, id, res.FeeKobo, res.ProviderReference); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE split_allocations SET status = 'successful' WHERE id = $1`, f.allocationID); err != nil {
		return err
	}
	if err := recomputeExecution(ctx, tx, f.executionID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	w.notify(ctx, id, true, "")
	return nil
}

// reverse: the money never left. It comes back from payouts-in-flight to the user's salary account.
func (w *Worker) reverse(ctx context.Context, id string, res payments.TransferResult) error {
	tx, err := w.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	f, open, err := lockForFinal(ctx, tx, id)
	if err != nil || !open {
		return err
	}
	payoutsID, err := systemAccount(ctx, tx, "system_payouts_pending")
	if err != nil {
		return err
	}
	var salaryLedgerID string
	if err := tx.QueryRow(ctx,
		`SELECT ledger_account_id FROM salary_accounts WHERE user_id = $1`, f.userID).Scan(&salaryLedgerID); err != nil {
		return fmt.Errorf("load salary ledger account: %w", err)
	}

	if _, err := ledger.Post(ctx, tx, ledger.Posting{
		Reference: "transfer:" + id + ":reversed", Kind: "payout_reversed",
		Description: "Transfer failed; money returned to salary account",
		Entries: []ledger.Entry{
			{AccountID: payoutsID, Direction: ledger.Debit, AmountKobo: f.amount},
			{AccountID: salaryLedgerID, Direction: ledger.Credit, AmountKobo: f.amount},
		},
	}); err != nil {
		return fmt.Errorf("post reversal: %w", err)
	}

	reason := res.Message
	if reason == "" {
		reason = "The transfer was declined."
	}
	if _, err := tx.Exec(ctx,
		`UPDATE transfers SET status = 'failed', last_error = $2, completed_at = now(), updated_at = now()
		  WHERE id = $1`, id, truncate(reason, 500)); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE split_allocations SET status = 'failed', allocated_kobo = 0 WHERE id = $1`, f.allocationID); err != nil {
		return err
	}
	if err := recomputeExecution(ctx, tx, f.executionID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	w.notify(ctx, id, false, reason)
	return nil
}

// recomputeExecution refreshes a split's totals and overall status from its allocations (PRD FR-19).
func recomputeExecution(ctx context.Context, tx pgx.Tx, executionID string) error {
	_, err := tx.Exec(ctx, `
		UPDATE split_executions e SET
		  allocated_kobo = s.allocated,
		  status = CASE WHEN s.pending > 0 THEN 'pending'
		                WHEN s.ok = 0      THEN 'failed'
		                WHEN s.bad > 0     THEN 'partially_completed'
		                ELSE 'successful' END
		  FROM (SELECT COALESCE(SUM(allocated_kobo) FILTER (WHERE status IN ('successful','pending')), 0) AS allocated,
		               count(*) FILTER (WHERE status = 'pending')                AS pending,
		               count(*) FILTER (WHERE status = 'successful')             AS ok,
		               -- skipped because the rule didn't apply (condition, monthly target) is not "bad"
		               count(*) FILTER (WHERE status = 'failed'
		                                   OR (status = 'skipped' AND COALESCE(skip_reason, '') NOT IN
		                                       ('condition_not_met', 'monthly_target_reached'))) AS bad
		          FROM split_allocations WHERE execution_id = $1) s
		 WHERE e.id = $1 AND e.status <> 'skipped'`, executionID)
	return err
}

// ---------- Emails ----------

func (w *Worker) notify(ctx context.Context, transferID string, success bool, reason string) {
	var to, first, benName, bankName, acct, ref string
	var amount, fee int64
	var wantsReceipt, wantsFailure bool // the user's email switches (Profile & Setting)
	err := w.Pool.QueryRow(ctx,
		`SELECT u.email, u.first_name, t.beneficiary_name, t.bank_name, t.account_number,
		        t.reference, t.amount_kobo, t.fee_kobo, u.notify_transfer_receipt, u.notify_transfer_failed
		   FROM transfers t JOIN users u ON u.id = t.user_id
		  WHERE t.id = $1`, transferID,
	).Scan(&to, &first, &benName, &bankName, &acct, &ref, &amount, &fee, &wantsReceipt, &wantsFailure)
	if err != nil {
		log.Printf("transfer email: %v", err)
		return
	}
	if (success && !wantsReceipt) || (!success && !wantsFailure) {
		return
	}
	masked := "******" + acct[max(len(acct)-4, 0):]
	esc := html.EscapeString

	var subject, body string
	if success {
		subject = "Receipt: " + money.FormatNaira(amount) + " sent to " + benName
		body = fmt.Sprintf(`<p>Hi %s,</p><p>Your transfer was successful.</p>
<table cellpadding="4">
<tr><td>Amount</td><td><strong>%s</strong></td></tr>
<tr><td>To</td><td>%s, %s %s</td></tr>
<tr><td>Reference</td><td>%s</td></tr>
<tr><td>Date</td><td>%s</td></tr>
<tr><td>Fee</td><td>%s (paid by PaySplit)</td></tr>
</table>`,
			esc(first), money.FormatNaira(amount), esc(benName), esc(bankName), masked, esc(ref),
			time.Now().Format("2 Jan 2006, 15:04"), money.FormatNaira(fee))
	} else {
		subject = "Transfer to " + benName + " failed"
		body = fmt.Sprintf(`<p>Hi %s,</p><p>Your transfer of <strong>%s</strong> to %s (%s %s) did not go through.</p>
<p>Reason: %s</p><p>The money has been returned to your PaySplit salary account. Check the beneficiary's details, then use Run Now to try again.</p>`,
			esc(first), money.FormatNaira(amount), esc(benName), esc(bankName), masked, esc(reason))
	}
	if err := w.Mailer.Send(ctx, email.Message{ToEmail: to, ToName: first, Subject: subject, HTML: body}); err != nil {
		log.Printf("transfer email failed for %s: %v", transferID, err)
	}
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}
