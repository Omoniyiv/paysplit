package salary

import (
	"context"
	"errors"
	"fmt"
	"html"
	"log"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/email"
	"paysplit/internal/ledger"
	"paysplit/internal/money"
	"paysplit/internal/payments"
)

var (
	ErrUnknownAccount  = errors.New("salary: no salary account matches this payment")
	ErrAccountMismatch = errors.New("salary: account number does not belong to this salary account")
)

type PayInResult struct {
	PaymentID string
	UserID    string
	Duplicate bool
}

// Receiver records incoming salary payments.
type Receiver struct {
	Pool   *pgxpool.Pool
	Mailer email.Sender
}

// RecordPayIn writes one salary payment and its ledger entry, all or nothing, at most once.
func (rc *Receiver) RecordPayIn(ctx context.Context, provider string, evt payments.Event, simulated bool) (PayInResult, error) {
	if evt.AmountKobo <= 0 || evt.SettledKobo <= 0 || evt.SettledKobo > evt.AmountKobo {
		return PayInResult{}, fmt.Errorf("salary: invalid amounts paid=%d settled=%d", evt.AmountKobo, evt.SettledKobo)
	}
	if evt.Currency != "" && evt.Currency != "NGN" {
		return PayInResult{}, fmt.Errorf("salary: unsupported currency %q", evt.Currency)
	}

	tx, err := rc.Pool.Begin(ctx)
	if err != nil {
		return PayInResult{}, err
	}
	defer tx.Rollback(ctx)

	// 1. Whose salary is this?
	var userID, accountID, salaryLedgerID, firstName, emailAddr string
	var wantsEmail bool // the user's "Salary received" email switch (Profile & Setting)
	err = tx.QueryRow(ctx,
		`SELECT sa.user_id, sa.id, sa.ledger_account_id, u.first_name, u.email, u.notify_salary_received
		   FROM salary_accounts sa JOIN users u ON u.id = sa.user_id
		  WHERE sa.provider = $1 AND sa.provider_reference = $2`,
		provider, evt.AccountReference,
	).Scan(&userID, &accountID, &salaryLedgerID, &firstName, &emailAddr, &wantsEmail)
	if errors.Is(err, pgx.ErrNoRows) {
		return PayInResult{}, ErrUnknownAccount
	}
	if err != nil {
		return PayInResult{}, fmt.Errorf("find salary account: %w", err)
	}

	// 2. The money must have landed in one of THIS user's account numbers.
	if evt.AccountNumber != "" {
		var belongs bool
		if err := tx.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM salary_account_numbers
			                 WHERE salary_account_id = $1 AND account_number = $2)`,
			accountID, evt.AccountNumber).Scan(&belongs); err != nil {
			return PayInResult{}, fmt.Errorf("check account number: %w", err)
		}
		if !belongs {
			return PayInResult{}, ErrAccountMismatch
		}
	}

	// 3. Record the payment once. A repeated reference writes nothing.
	var paymentID string
	err = tx.QueryRow(ctx,
		`INSERT INTO salary_payments
		   (user_id, salary_account_id, provider, provider_reference, account_number,
		    amount_kobo, settled_kobo, currency, simulated, payer_name)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, 'NGN', $8, NULLIF($9, ''))
		 ON CONFLICT (provider, provider_reference) DO NOTHING
		 RETURNING id`,
		userID, accountID, provider, evt.ProviderReference, evt.AccountNumber,
		evt.AmountKobo, evt.SettledKobo, simulated, evt.PayerName,
	).Scan(&paymentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return PayInResult{UserID: userID, Duplicate: true}, nil
	}
	if err != nil {
		return PayInResult{}, fmt.Errorf("record salary payment: %w", err)
	}

	// 4. The ledger: bank (+ fee expense) on one side, the user's salary page on the other.
	var bankID, feesID string
	if err := tx.QueryRow(ctx,
		`SELECT (SELECT id FROM ledger_accounts WHERE kind = 'system_bank' AND user_id IS NULL),
		        (SELECT id FROM ledger_accounts WHERE kind = 'system_provider_fees' AND user_id IS NULL)`,
	).Scan(&bankID, &feesID); err != nil {
		return PayInResult{}, fmt.Errorf("load system ledger accounts: %w", err)
	}

	entries := []ledger.Entry{{AccountID: bankID, Direction: ledger.Debit, AmountKobo: evt.SettledKobo}}
	if fee := evt.AmountKobo - evt.SettledKobo; fee > 0 {
		entries = append(entries, ledger.Entry{AccountID: feesID, Direction: ledger.Debit, AmountKobo: fee})
	}
	entries = append(entries, ledger.Entry{AccountID: salaryLedgerID, Direction: ledger.Credit, AmountKobo: evt.AmountKobo})

	ledgerTxID, err := ledger.Post(ctx, tx, ledger.Posting{
		Reference:   "salary:" + provider + ":" + evt.ProviderReference,
		Kind:        "salary_received",
		Description: "Salary received",
		Entries:     entries,
	})
	if err != nil {
		return PayInResult{}, fmt.Errorf("post salary to ledger: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`UPDATE salary_payments SET ledger_transaction_id = $2 WHERE id = $1`, paymentID, ledgerTxID); err != nil {
		return PayInResult{}, fmt.Errorf("link ledger transaction: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return PayInResult{}, fmt.Errorf("commit salary payment: %w", err)
	}

	if wantsEmail {
		rc.notify(ctx, emailAddr, firstName, evt.AmountKobo)
	}
	return PayInResult{PaymentID: paymentID, UserID: userID}, nil
}

func (rc *Receiver) notify(ctx context.Context, to, firstName string, amountKobo int64) {
	err := rc.Mailer.Send(ctx, email.Message{
		ToEmail: to,
		ToName:  firstName,
		Subject: "Salary received: " + money.FormatNaira(amountKobo),
		HTML: fmt.Sprintf(
			"<p>Hi %s,</p><p><strong>%s</strong> has arrived in your PaySplit salary account.</p>"+
				"<p>Your active split rules will run on it shortly.</p>",
			html.EscapeString(firstName), money.FormatNaira(amountKobo)),
	})
	if err != nil {
		log.Printf("salary received email failed for %s: %v", to, err)
	}
}
