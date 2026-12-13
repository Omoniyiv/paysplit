package auth

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"

	"paysplit/internal/httpx"
)

const (
	sessionCookie = "ps_session"
	// "Remember for 30 days" ticked: the cookie survives closing the browser for 30 days.
	rememberDuration = 30 * 24 * time.Hour
	// Not ticked: the browser forgets the cookie when it closes, and the server stops
	// accepting it after 12 hours anyway.
	shortDuration = 12 * time.Hour
)

// A real bcrypt hash used only to keep login timing equal when the email doesn't exist.
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("timing-equaliser-not-a-real-password"), 12)

// User is what the checkpoint writes on the slip for later jobs.
type User struct {
	ID        string  `json:"id"`
	FirstName string  `json:"first_name"`
	LastName  string  `json:"last_name"`
	Email     string  `json:"email"`
	Country   *string `json:"country"`
	Phone     *string `json:"phone"`
	KYCStatus string  `json:"kyc_status"`
	Role      string  `json:"role"`
	// PhotoVersion changes every time the profile photo changes (nil = no photo).
	// The page loads /api/me/photo?v=<PhotoVersion>, so a new photo is never hidden by the browser cache.
	PhotoVersion *int64 `json:"photo_version"`
}

type ctxKey struct{}

// WithUser writes a slip by hand. Only admin.ViewAs uses it, to let an admin LOOK at one user's
// data through that user's own read-only routes (GET only).
func WithUser(ctx context.Context, u User) context.Context {
	return context.WithValue(ctx, ctxKey{}, u)
}

// UserFrom reads the slip. Every protected job uses this to know who is asking.
func UserFrom(ctx context.Context) (User, bool) {
	u, ok := ctx.Value(ctxKey{}).(User)
	return u, ok
}

// ---------- Login ----------

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Remember bool   `json:"remember"` // Figma "Remember for 30 days"
}

func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if req.Email == "" || req.Password == "" {
		httpx.WriteValidation(w, map[string]string{"email": "Email and password are required."})
		return
	}

	ctx := r.Context()
	var (
		userID, passwordHash string
		verifiedAt           *time.Time
	)
	err := h.Pool.QueryRow(ctx,
		`SELECT id, password_hash, email_verified_at FROM users WHERE email = $1`,
		req.Email,
	).Scan(&userID, &passwordHash, &verifiedAt)

	if errors.Is(err, pgx.ErrNoRows) {
		bcrypt.CompareHashAndPassword(dummyHash, []byte(req.Password)) // same slowness as a real check
		writeBadCredentials(w)
		return
	}
	if err != nil {
		h.internalError(w, "load user for login", err)
		return
	}

	if bcrypt.CompareHashAndPassword([]byte(passwordHash), []byte(req.Password)) != nil {
		h.audit(ctx, &userID, "login.failed", r)
		writeBadCredentials(w)
		return
	}

	if verifiedAt == nil {
		httpx.WriteError(w, http.StatusForbidden, "email_not_verified",
			"Please verify your email before signing in. Enter the code we emailed you, or request a new one.")
		return
	}

	if !h.startSession(w, r, userID, req.Remember) {
		return
	}
	h.audit(ctx, &userID, "login.success", r)
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"message": "Signed in."})
}

// startSession stores a new session and sets the cookie. It returns false (after answering) on failure.
func (h *Handler) startSession(w http.ResponseWriter, r *http.Request, userID string, remember bool) bool {
	plain, hash, err := newToken()
	if err != nil {
		h.internalError(w, "create session token", err)
		return false
	}
	lifetime := shortDuration
	if remember {
		lifetime = rememberDuration
	}
	if _, err := h.Pool.Exec(r.Context(),
		`INSERT INTO sessions (token_hash, user_id, expires_at, user_agent, ip)
		 VALUES ($1, $2, $3, $4, $5)`,
		hash, userID, time.Now().Add(lifetime), r.UserAgent(), httpx.ClientIP(r),
	); err != nil {
		h.internalError(w, "store session", err)
		return false
	}
	cookie := &http.Cookie{
		Name:     sessionCookie,
		Value:    plain,
		Path:     "/",
		HttpOnly: true,
		Secure:   h.SecureCookies,
		SameSite: http.SameSiteLaxMode,
	}
	if remember {
		cookie.MaxAge = int(rememberDuration.Seconds())
	}
	http.SetCookie(w, cookie)
	return true
}

func writeBadCredentials(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusUnauthorized, "invalid_credentials", "Email or password is incorrect.")
}

// ---------- Logout ----------

func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookie); err == nil && c.Value != "" {
		_, err := h.Pool.Exec(r.Context(),
			`DELETE FROM sessions WHERE token_hash = $1`, hashToken(c.Value))
		if err != nil {
			h.internalError(w, "delete session", err)
			return
		}
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   h.SecureCookies,
		SameSite: http.SameSiteLaxMode,
	})
	w.WriteHeader(http.StatusNoContent)
}

// ---------- The checkpoint ----------

func (h *Handler) RequireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(sessionCookie)
		if err != nil || c.Value == "" {
			writeUnauthenticated(w)
			return
		}

		var u User
		err = h.Pool.QueryRow(r.Context(),
			`SELECT u.id, u.first_name, u.last_name, u.email, u.country, u.phone, u.kyc_status, u.role,
			        (SELECT (extract(epoch FROM p.updated_at) * 1000)::bigint FROM user_photos p WHERE p.user_id = u.id)
			   FROM sessions s
			   JOIN users u ON u.id = s.user_id
			  WHERE s.token_hash = $1 AND s.expires_at > now()`,
			hashToken(c.Value),
		).Scan(&u.ID, &u.FirstName, &u.LastName, &u.Email, &u.Country, &u.Phone, &u.KYCStatus, &u.Role, &u.PhotoVersion)
		if errors.Is(err, pgx.ErrNoRows) {
			writeUnauthenticated(w)
			return
		}
		if err != nil {
			h.internalError(w, "load session", err)
			return
		}

		ctx := context.WithValue(r.Context(), ctxKey{}, u)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func writeUnauthenticated(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusUnauthorized, "unauthenticated", "Please sign in to continue.")
}

// ---------- Me ----------

func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	u, _ := UserFrom(r.Context())
	httpx.WriteJSON(w, http.StatusOK, u)
}

// RequireKYCApproved blocks restricted financial actions until verification is approved.
// It must run after RequireUser.
func RequireKYCApproved(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := UserFrom(r.Context())
		if !ok || u.KYCStatus != "approved" {
			httpx.WriteError(w, http.StatusForbidden, "kyc_required",
				"Complete identity verification to use this feature.")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// RequireAdmin allows only administrators. It must run after RequireUser.
func RequireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := UserFrom(r.Context())
		if !ok || u.Role != "admin" {
			httpx.WriteError(w, http.StatusForbidden, "forbidden", "You don't have access to this.")
			return
		}
		next.ServeHTTP(w, r)
	})
}
