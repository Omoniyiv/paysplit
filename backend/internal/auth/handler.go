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

	"paysplit/internal/audit"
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
		"message": "Check your email for a 6-digit code.",
	})
}

// sendVerification emails a 6-digit code (typed into the "Please check your email" window)
// and, for convenience, a link that does the same thing.
func (h *Handler) sendVerification(ctx context.Context, userID, toEmail, firstName string) error {
	code, err := h.issueCode(ctx, userID, "verify_email")
	if err != nil {
		return fmt.Errorf("issue code: %w", err)
	}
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
		 <p>Welcome to PaySplit. Your verification code is:</p>
		 <p style="font-size:28px;font-weight:bold;letter-spacing:6px">%s</p>
		 <p>Type it into the PaySplit window. It expires in 15 minutes. Or <a href="%s">verify with this link</a> (valid for 30 minutes).</p>
		 <p>If you did not create a PaySplit account, you can ignore this email.</p>`,
		html.EscapeString(firstName), code, link,
	)
	return h.Mailer.Send(ctx, email.Message{
		ToEmail: toEmail,
		ToName:  firstName,
		Subject: "Verify your PaySplit email",
		HTML:    body,
	})
}

// ---------- Verify email ----------

// Two ways to verify: the link ({token}), or the 6-digit code ({email, code}).
// The code is typed in the same browser that signed up, so a correct code also signs the user in
// (Figma goes straight to "Welcome to PaySplit").
type verifyRequest struct {
	Token string `json:"token"`
	Email string `json:"email"`
	Code  string `json:"code"`
}

func (h *Handler) VerifyEmail(w http.ResponseWriter, r *http.Request) {
	var req verifyRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	if req.Token == "" {
		h.verifyWithCode(w, r, req)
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
	audit.Record(ctx, h.Pool, userID, action, r)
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
		"message": "If that account needs verification, we've sent a new code.",
	})
}

func (h *Handler) verifyWithCode(w http.ResponseWriter, r *http.Request, req verifyRequest) {
	ctx := r.Context()
	email := strings.ToLower(strings.TrimSpace(req.Email))
	code := strings.TrimSpace(req.Code)
	if email == "" || !validCodeFormat(code) {
		httpx.WriteValidation(w, map[string]string{"code": "Enter the 6-digit code from the email."})
		return
	}

	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		h.internalError(w, "begin tx", err)
		return
	}
	defer tx.Rollback(ctx)

	userID, err := h.useCode(ctx, tx, email, "verify_email", code)
	if !h.writeCodeError(w, err) {
		return
	}
	if _, err := tx.Exec(ctx,
		`UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1`,
		userID); err != nil {
		h.internalError(w, "mark verified", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		h.internalError(w, "commit", err)
		return
	}
	h.audit(ctx, &userID, "user.email_verified", r)
	if !h.startSession(w, r, userID, false) {
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"message": "Email verified."})
}

// writeCodeError answers for a failed code check. It returns true when there was no error.
func (h *Handler) writeCodeError(w http.ResponseWriter, err error) bool {
	switch {
	case err == nil:
		return true
	case errors.Is(err, errCodeTooMany):
		httpx.WriteValidation(w, map[string]string{"code": "Too many wrong codes. Request a new code."})
	case errors.Is(err, errCodeInvalid), errors.Is(err, errCodeNotFound):
		// The same message whether or not the email exists, so this can't be used to find accounts.
		httpx.WriteValidation(w, map[string]string{"code": "That code is wrong or has expired."})
	default:
		h.internalError(w, "check code", err)
	}
	return false
}
