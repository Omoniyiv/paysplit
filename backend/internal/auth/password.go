package auth

import (
	"fmt"
	"html"
	"log"
	"net/http"
	"time"

	"golang.org/x/crypto/bcrypt"

	"paysplit/internal/email"
	"paysplit/internal/httpx"
)

type changePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
	ConfirmPassword string `json:"confirm_password"`
}

// ChangePassword (Figma "Security → Change password").
// Like changing the lock on your hut: you must open the old lock first (current password),
// and every other key that was handed out (other signed-in devices) stops working.
func (h *Handler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := UserFrom(ctx)

	var req changePasswordRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}

	var hash string
	if err := h.Pool.QueryRow(ctx, `SELECT password_hash FROM users WHERE id = $1`, user.ID).Scan(&hash); err != nil {
		h.internalError(w, "load password", err)
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(req.CurrentPassword)) != nil {
		h.audit(ctx, &user.ID, "password.change_failed", r)
		httpx.WriteValidation(w, map[string]string{"current_password": "Your current password is incorrect."})
		return
	}

	errs := map[string]string{}
	if msg := passwordProblem(req.NewPassword); msg != "" {
		errs["new_password"] = msg
	} else if req.NewPassword == req.CurrentPassword {
		errs["new_password"] = "Choose a password different from your current one."
	}
	if req.NewPassword != req.ConfirmPassword {
		errs["confirm_password"] = "Passwords do not match."
	}
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	newHash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), 12)
	if err != nil {
		h.internalError(w, "hash password", err)
		return
	}

	current := ""
	if c, err := r.Cookie(sessionCookie); err == nil {
		current = hashToken(c.Value)
	}

	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		h.internalError(w, "begin", err)
		return
	}
	defer tx.Rollback(ctx)

	var changedAt time.Time
	if err := tx.QueryRow(ctx,
		`UPDATE users SET password_hash = $2, password_changed_at = now(), updated_at = now()
		  WHERE id = $1 RETURNING password_changed_at`, user.ID, string(newHash)).Scan(&changedAt); err != nil {
		h.internalError(w, "save password", err)
		return
	}
	// Sign out every other device; this one stays signed in.
	if _, err := tx.Exec(ctx,
		`DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2`, user.ID, current); err != nil {
		h.internalError(w, "end other sessions", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		h.internalError(w, "commit password", err)
		return
	}
	h.audit(ctx, &user.ID, "password.changed", r)

	// Security emails are always sent, whatever the notification switches say:
	// if someone else changed the password, the owner must find out.
	if err := h.Mailer.Send(ctx, email.Message{
		ToEmail: user.Email,
		ToName:  user.FirstName,
		Subject: "Your PaySplit password was changed",
		HTML: fmt.Sprintf("<p>Hi %s,</p><p>Your PaySplit password was changed on %s. Other devices have been signed out.</p>"+
			"<p>If this wasn't you, contact support immediately.</p>",
			html.EscapeString(user.FirstName), changedAt.Format("2 Jan 2006, 15:04 MST")),
	}); err != nil {
		log.Printf("password changed email for %s: %v", user.ID, err)
	}

	httpx.WriteJSON(w, http.StatusOK, map[string]any{"password_updated_at": changedAt})
}
