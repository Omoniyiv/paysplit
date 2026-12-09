
package ledger

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

type Direction string

const (
	Debit  Direction = "debit"
	Credit Direction = "credit"
)

type Entry struct {
	AccountID  string
	Direction  Direction
	AmountKobo int64
}

type Posting struct {
	Reference   string
	Kind        string
	Description string
	Entries     []Entry
}

var (
	ErrUnbalanced = errors.New("ledger: debits and credits do not match")
	ErrDuplicate  = errors.New("ledger: a transaction with this reference already exists")
)

// Validate checks a posting before we touch the database.
func Validate(p Posting) error {
	if p.Reference == "" {
		return errors.New("ledger: reference is required")
	}
	if len(p.Entries) < 2 {
		return errors.New("ledger: a posting needs at least two entries")
	}
	var debits, credits int64
	for _, e := range p.Entries {
		if e.AmountKobo <= 0 {
			return errors.New("ledger: every amount must be positive")
		}
		switch e.Direction {
		case Debit:
			debits += e.AmountKobo
		case Credit:
			credits += e.AmountKobo
		default:
			return fmt.Errorf("ledger: unknown direction %q", e.Direction)
		}
	}
	if debits != credits {
		return ErrUnbalanced
	}
	return nil
}

// Post writes a posting inside a database transaction that the caller controls.
func Post(ctx context.Context, tx pgx.Tx, p Posting) (string, error) {
	if err := Validate(p); err != nil {
		return "", err
	}

	var txID string
	err := tx.QueryRow(ctx,
		`INSERT INTO ledger_transactions (reference, kind, description)
		 VALUES ($1, $2, $3)
		 ON CONFLICT (reference) DO NOTHING
		 RETURNING id`,
		p.Reference, p.Kind, p.Description,
	).Scan(&txID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrDuplicate
	}
	if err != nil {
		return "", fmt.Errorf("insert ledger transaction: %w", err)
	}

	for _, e := range p.Entries {
		_, err := tx.Exec(ctx,
			`INSERT INTO ledger_entries (transaction_id, account_id, direction, amount_kobo)
			 VALUES ($1, $2, $3, $4)`,
			txID, e.AccountID, string(e.Direction), e.AmountKobo,
		)
		if err != nil {
			return "", fmt.Errorf("insert ledger entry: %w", err)
		}
	}
	return txID, nil
}

// Querier is anything that can run a query: the pool or a transaction.
type Querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Balance adds up every line on a page. Balances are never stored.
func Balance(ctx context.Context, q Querier, accountID string) (int64, error) {
	var balance int64
	err := q.QueryRow(ctx,
		`SELECT COALESCE(SUM(CASE WHEN e.direction = a.normal_side
		                          THEN e.amount_kobo ELSE -e.amount_kobo END), 0)
		   FROM ledger_accounts a
		   LEFT JOIN ledger_entries e ON e.account_id = a.id
		  WHERE a.id = $1`,
		accountID,
	).Scan(&balance)
	return balance, err
}