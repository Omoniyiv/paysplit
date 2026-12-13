package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"time"

	"github.com/jackc/pgx/v5"
)

// 6-digit email codes (Figma "Please check your email"), used to verify an email and to reset a password.
//
// A 6-digit code has only a million possibilities, so it is protected three ways:
//   - it expires after 15 minutes;
//   - after 5 wrong guesses it stops working (a new code must be requested);
//   - only a hash is stored, mixed with the user's id, so a database leak doesn't reveal live codes.
//
// Village picture: a password is the key to your hut; this code is a one-time message sent by
// a runner. It only works once, only for a short time, and a stranger gets five guesses at most.

const (
	codeLifetime   = 15 * time.Minute
	maxCodeGuesses = 5
)

var (
	errCodeInvalid  = errors.New("code invalid or expired")
	errCodeTooMany  = errors.New("too many wrong codes")
	errCodeNotFound = errors.New("no such account")
)

// newCode returns a random 6-digit code, with leading zeros kept ("004215").
func newCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

func hashCode(userID, code string) string {
	sum := sha256.Sum256([]byte(userID + ":" + code))
	return hex.EncodeToString(sum[:])
}

// issueCode makes a fresh code for this purpose. Older unused codes for the same purpose stop working.
func (h *Handler) issueCode(ctx context.Context, userID, purpose string) (string, error) {
	code, err := newCode()
	if err != nil {
		return "", err
	}
	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx,
		`UPDATE email_codes SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`,
		userID, purpose); err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO email_codes (user_id, purpose, code_hash, expires_at) VALUES ($1, $2, $3, $4)`,
		userID, purpose, hashCode(userID, code), time.Now().Add(codeLifetime)); err != nil {
		return "", err
	}
	return code, tx.Commit(ctx)
}

// useCode checks a code inside the caller's transaction. On success the code is spent and the user id
// is returned. A wrong guess is counted even though the caller's transaction will roll back, because
// it is written in its own small transaction first.
func (h *Handler) useCode(ctx context.Context, tx pgx.Tx, email, purpose, code string) (string, error) {
	var userID string
	if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE email = $1`, email).Scan(&userID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", errCodeNotFound
		}
		return "", err
	}

	var id, stored string
	var attempts int
	err := tx.QueryRow(ctx,
		`SELECT id, code_hash, attempts FROM email_codes
		  WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
		  ORDER BY created_at DESC LIMIT 1
		  FOR UPDATE`, userID, purpose).Scan(&id, &stored, &attempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", errCodeInvalid
	}
	if err != nil {
		return "", err
	}
	if attempts >= maxCodeGuesses {
		return "", errCodeTooMany
	}
	// Compare in constant time, so the response time doesn't hint at how many digits were right.
	if subtle.ConstantTimeCompare([]byte(stored), []byte(hashCode(userID, code))) != 1 {
		// Count the wrong guess outside the caller's transaction so a rollback can't undo it.
		if _, err := h.Pool.Exec(ctx, `UPDATE email_codes SET attempts = attempts + 1 WHERE id = $1`, id); err != nil {
			return "", err
		}
		if attempts+1 >= maxCodeGuesses {
			return "", errCodeTooMany
		}
		return "", errCodeInvalid
	}
	if _, err := tx.Exec(ctx, `UPDATE email_codes SET used_at = now() WHERE id = $1`, id); err != nil {
		return "", err
	}
	return userID, nil
}

func validCodeFormat(code string) bool {
	if len(code) != 6 {
		return false
	}
	for _, c := range code {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}
