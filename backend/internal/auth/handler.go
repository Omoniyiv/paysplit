

package auth

import (
	"context"
	"errors"
	"fmt"
	"html"
	"log"
	"net/http"
	"net/mail"
	"strings"
	"unicode"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"paysplit/internal/email"
	"paysplit/internal/httpx"
)

type Handler struct {
	Pool          *pgxpool.Pool
	Mailer        email.Sender
	AppURL        string
	SecureCookies bool
}

// ---------- Register ----------

type registerRequest struct {
	FirstName       string `json:"first_name"`
	LastName        string `json:"last_name"`
	Email           string `json:"email"`
	Password        string `json:"password"`
	ConfirmPassword string `json:"confirm_password"`
}

func (req *registerRequest) normalize() {
	req.FirstName = strings.TrimSpace(req.FirstName)
	req.LastName = strings.TrimSpace(req.LastName)
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
}

func (req *registerRequest) validate() map[string]string {
	errs := map[string]string{}
	if req.FirstName == "" || len(req.FirstName) > 100 {
		errs["first_name"] = "First name is required (up to 100 characters)."
	}
	if req.LastName == "" || len(req.LastName) > 100 {
		errs["last_name"] = "Last name is required (up to 100 characters)."
	}
	if addr, err := mail.ParseAddress(req.Email); err != nil || addr.Address != req.Email || len(req.Email) > 254 {
		errs["email"] = "Enter a valid email address."
	}
	if msg := passwordProblem(req.Password); msg != "" {
		errs["password"] = msg
	}
	if req.Password != req.ConfirmPassword {
		errs["confirm_password"] = "Passwords do not match."
	}
	return errs
}

func passwordProblem(p string) string {
	if len(p) < 8 {
		return "Password must be at least 8 characters."
	}
	if len(p) > 72 {
		return "Password must be at most 72 characters."
	}
	var hasLetter, hasDigit bool
	for _, c := range p {
		if unicode.IsLetter(c) {
			hasLetter = true
		}
		if unicode.IsDigit(c) {
			hasDigit = true
		}
	}
	if !hasLetter || !hasDigit {
		return "Password must contain at least one letter and one number."
	}
	return ""
}

func (h *Handler) Register(w http.ResponseWriter, r *http.Request) {
	var req registerRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	req.normalize()
	if errs := req.validate(); len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), 12)
	if err != nil {
		h.internalError(w, "hash password", err)
		return
	}

	ctx := r.Context()
	var userID string
	err = h.Pool.QueryRow(ctx,
		`INSERT INTO users (first_name, last_name, email, password_hash)
		 VALUES ($1, $2, $3, $4)
		 ON CONFLICT (email) DO NOTHING
		 RETURNING id`,
		req.FirstName, req.LastName, req.Email, string(hash),
	).Scan(&userID)

	if errors.Is(err, pgx.ErrNoRows) {
		// Email already registered: answer exactly like success so nobody
		// can use this form to discover who has a PaySplit account.
		writeRegisterAccepted(w)
		return
	}
	if err != nil {
		h.internalError(w, "insert user", err)
		return
	}

	if err := h.sendVerification(ctx, userID, req.Email, req.FirstName); err != nil {
		// The account exists; the user can request a new email later.
		log.Printf("verification email failed for user %s: %v", userID, err)
	}
	h.audit(ctx, &userID, "user.registered", r)
	writeRegisterAccepted(w)
}

func writeRegisterAccepted(w http.ResponseWriter) {
	httpx.WriteJSON(w, http.StatusAccepted, map[string]string{
		"message": "Check your email for a verification link.",
	})
}

func (h *Handler) sendVerification(ctx context.Context, userID, toEmail, firstName string) error {
	plain, hash, err := newToken()
	if err != nil {
		return err
	}
	_, err = h.Pool.Exec(ctx,
		`INSERT INTO email_verification_tokens (token_hash, user_id, expires_at)
		 VALUES ($1, $2, now() + interval '30 minutes')`,
		hash, userID,
	)
	if err != nil {
		return fmt.Errorf("store token: %w", err)
	}

	link := h.AppURL + "/verify-email?token=" + plain
	body := fmt.Sprintf(
		`<p>Hi %s,</p>
		 <p>Welcome to PaySplit. Please confirm your email address:</p>
		 <p><a href="%s">Verify my email</a></p>
		 <p>This link expires in 30 minutes. If you did not create a PaySplit account, you can ignore this email.</p>`,
		html.EscapeString(firstName), link,
	)
	return h.Mailer.Send(ctx, email.Message{
		ToEmail: toEmail,
		ToName:  firstName,
		Subject: "Verify your PaySplit email",
		HTML:    body,
	})
}

// ---------- Verify email ----------

type verifyRequest struct {
	Token string `json:"token"`
}

func (h *Handler) VerifyEmail(w http.ResponseWriter, r *http.Request) {
	var req verifyRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil || req.Token == "" {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "A verification token is required.")
		return
	}

	ctx := r.Context()
	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		h.internalError(w, "begin tx", err)
		return
	}
	defer tx.Rollback(ctx) // does nothing if Commit already succeeded

	var userID string
	err = tx.QueryRow(ctx,
		`UPDATE email_verification_tokens
		    SET used_at = now()
		  WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
		  RETURNING user_id`,
		hashToken(req.Token),
	).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusBadRequest, "invalid_token",
			"This link is invalid or has expired. Request a new verification email.")
		return
	}
	if err != nil {
		h.internalError(w, "use token", err)
		return
	}

	_, err = tx.Exec(ctx,
		`UPDATE users
		    SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
		  WHERE id = $1`,
		userID,
	)
	if err != nil {
		h.internalError(w, "mark verified", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		h.internalError(w, "commit", err)
		return
	}

	h.audit(ctx, &userID, "user.email_verified", r)
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"message": "Email verified."})
}

// ---------- Helpers ----------

func (h *Handler) audit(ctx context.Context, userID *string, action string, r *http.Request) {
	_, err := h.Pool.Exec(ctx,
		`INSERT INTO audit_log (user_id, action, ip) VALUES ($1, $2, $3)`,
		userID, action, httpx.ClientIP(r),
	)
	if err != nil {
		log.Printf("audit log write failed (%s): %v", action, err)
	}
}

func (h *Handler) internalError(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, http.StatusInternalServerError, "internal_error",
		"Something went wrong on our side. Please try again.")
}


// ---------- Resend verification ----------

type resendRequest struct {
	Email string `json:"email"`
}

func (h *Handler) ResendVerification(w http.ResponseWriter, r *http.Request) {
	var req resendRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))

	ctx := r.Context()
	var userID, firstName string
	err := h.Pool.QueryRow(ctx,
		`SELECT id, first_name FROM users WHERE email = $1 AND email_verified_at IS NULL`,
		req.Email,
	).Scan(&userID, &firstName)

	if err == nil {
		if err := h.sendVerification(ctx, userID, req.Email, firstName); err != nil {
			log.Printf("resend verification failed for user %s: %v", userID, err)
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		h.internalError(w, "load user for resend", err)
		return
	}
	// Same answer whether or not the account exists or is already verified.
	httpx.WriteJSON(w, http.StatusAccepted, map[string]string{
		"message": "If that account needs verification, we've sent a new link.",
	})
}