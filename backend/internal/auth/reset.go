package auth

import (
	"errors"
	"fmt"
	"html"
	"log"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"

	"paysplit/internal/email"
	"paysplit/internal/httpx"
)

// Forgot password (Figma "Forgot password" link on the login window).
// 1. POST /api/auth/forgot-password {email}            → a 6-digit code is emailed (if the account exists)
// 2. POST /api/auth/reset-password  {email, code, new_password, confirm_password}
//    → new password saved, every session signed out, confirmation email sent.

type forgotRequest struct {
	Email string `json:"email"`
}

func (h *Handler) ForgotPassword(w http.ResponseWriter, r *http.Request) {
	var req forgotRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	ctx := r.Context()
	addr := strings.ToLower(strings.TrimSpace(req.Email))

	var userID, firstName string
	err := h.Pool.QueryRow(ctx, `SELECT id, first_name FROM users WHERE email = $1`, addr).Scan(&userID, &firstName)
	switch {
	case err == nil:
		code, err := h.issueCode(ctx, userID, "reset_password")
		if err != nil {
			h.internalError(w, "issue reset code", err)
			return
		}
		if err := h.Mailer.Send(ctx, email.Message{
			ToEmail: addr,
			ToName:  firstName,
			Subject: "Your PaySplit password reset code",
			HTML: fmt.Sprintf(`<p>Hi %s,</p><p>Your password reset code is:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">%s</p>
<p>It expires in 15 minutes. If you didn't ask to reset your password, you can ignore this email: your password hasn't changed.</p>`,
				html.EscapeString(firstName), code),
		}); err != nil {
			log.Printf("reset email failed for %s: %v", userID, err)
		}
		h.audit(ctx, &userID, "password.reset_requested", r)
	case errors.Is(err, pgx.ErrNoRows):
		// Nothing to send, but answer exactly the same, so this can't be used to find who has an account.
	default:
		h.internalError(w, "load user for reset", err)
		return
	}
	httpx.WriteJSON(w, http.StatusAccepted, map[string]string{
		"message": "If an account uses that email, we've sent a 6-digit code to it.",
	})
}

type resetRequest struct {
	Email           string `json:"email"`
	Code            string `json:"code"`
	NewPassword     string `json:"new_password"`
	ConfirmPassword string `json:"confirm_password"`
}

func (h *Handler) ResetPassword(w http.ResponseWriter, r *http.Request) {
	var req resetRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	ctx := r.Context()
	addr := strings.ToLower(strings.TrimSpace(req.Email))
	code := strings.TrimSpace(req.Code)

	// Check the shape of everything first, so a bad password doesn't use up a code guess.
	errs := map[string]string{}
	if !validCodeFormat(code) {
		errs["code"] = "Enter the 6-digit code from the email."
	}
	if msg := passwordProblem(req.NewPassword); msg != "" {
		errs["new_password"] = msg
	}
	if req.NewPassword != req.ConfirmPassword {
		errs["confirm_password"] = "Passwords do not match."
	}
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), 12)
	if err != nil {
		h.internalError(w, "hash password", err)
		return
	}

	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		h.internalError(w, "begin tx", err)
		return
	}
	defer tx.Rollback(ctx)

	userID, err := h.useCode(ctx, tx, addr, "reset_password", code)
	if !h.writeCodeError(w, err) {
		return
	}
	var firstName string
	// The code reached their inbox, so this also proves the email address.
	if err := tx.QueryRow(ctx,
		`UPDATE users SET password_hash = $2, password_changed_at = now(),
		        email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
		  WHERE id = $1 RETURNING first_name`, userID, string(hash)).Scan(&firstName); err != nil {
		h.internalError(w, "save password", err)
		return
	}
	// Whoever had the old password is signed out everywhere.
	if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1`, userID); err != nil {
		h.internalError(w, "end sessions", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		h.internalError(w, "commit reset", err)
		return
	}
	h.audit(ctx, &userID, "password.reset", r)

	if err := h.Mailer.Send(ctx, email.Message{
		ToEmail: addr,
		ToName:  firstName,
		Subject: "Your PaySplit password was reset",
		HTML: fmt.Sprintf("<p>Hi %s,</p><p>Your PaySplit password was just reset, and every device was signed out.</p>"+
			"<p>If this wasn't you, contact support immediately.</p>", html.EscapeString(firstName)),
	}); err != nil {
		log.Printf("password reset email for %s: %v", userID, err)
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"message": "Password reset. You can sign in now."})
}
