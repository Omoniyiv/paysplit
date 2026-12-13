package profile

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
)

// Figma "Profile & Setting". Everything on that page that the user can change lives here,
// except the password (auth/password.go) and the photo (photo.go).

type Notifications struct {
	SalaryReceived  bool `json:"salary_received"`
	SplitSummary    bool `json:"split_summary"`
	TransferReceipt bool `json:"transfer_receipt"`
	TransferFailed  bool `json:"transfer_failed"`
}

type Settings struct {
	AccountID          string        `json:"account_id"`
	FirstName          string        `json:"first_name"`
	LastName           string        `json:"last_name"`
	Email              string        `json:"email"`
	Phone              *string       `json:"phone"`
	KYCStatus          string        `json:"kyc_status"`
	NamesLocked        bool          `json:"names_locked"`
	MemberSince        time.Time     `json:"member_since"`
	Employer           *string       `json:"employer"`
	ExpectedSalaryKobo *int64        `json:"expected_salary_kobo"`
	ExpectedSalaryDay  *int16        `json:"expected_salary_day"`
	PasswordUpdatedAt  time.Time     `json:"password_updated_at"`
	Notifications      Notifications `json:"notifications"`
}

// AccountID is a short, friendly ID to quote to support, made from the start of the user's UUID.
// It is not a secret and is never used to look anything up.
func AccountID(userID string) string {
	hex := strings.ToUpper(strings.ReplaceAll(userID, "-", ""))
	if len(hex) > 8 {
		hex = hex[:8]
	}
	return "USER" + hex
}

// Once KYC has checked the user's name against their ID (or is checking it), the name is locked.
// Otherwise someone could verify as one person and then rename the account to another.
func namesLocked(kycStatus string) bool {
	return kycStatus == "approved" || kycStatus == "pending_review"
}

func (h *Handler) Settings(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	s, err := h.loadSettings(r.Context(), user.ID)
	if err != nil {
		internalError(w, "load settings", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, s)
}

func (h *Handler) loadSettings(ctx context.Context, userID string) (Settings, error) {
	s := Settings{AccountID: AccountID(userID)}
	err := h.Pool.QueryRow(ctx,
		`SELECT first_name, last_name, email, phone, kyc_status, created_at,
		        employer, expected_salary_kobo, expected_salary_day,
		        COALESCE(password_changed_at, created_at),
		        notify_salary_received, notify_split_summary, notify_transfer_receipt, notify_transfer_failed
		   FROM users WHERE id = $1`, userID,
	).Scan(&s.FirstName, &s.LastName, &s.Email, &s.Phone, &s.KYCStatus, &s.MemberSince,
		&s.Employer, &s.ExpectedSalaryKobo, &s.ExpectedSalaryDay,
		&s.PasswordUpdatedAt,
		&s.Notifications.SalaryReceived, &s.Notifications.SplitSummary,
		&s.Notifications.TransferReceipt, &s.Notifications.TransferFailed)
	s.NamesLocked = namesLocked(s.KYCStatus)
	return s, err
}

// ---------- Personal details ----------

type detailsRequest struct {
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
	Phone     string `json:"phone"`

	phoneOptional bool // set by the server, never from JSON: admins may leave the phone empty
}

func (req *detailsRequest) validate(locked bool, current Settings) (string, map[string]string) {
	errs := map[string]string{}
	req.FirstName = strings.Join(strings.Fields(req.FirstName), " ")
	req.LastName = strings.Join(strings.Fields(req.LastName), " ")
	if req.FirstName == "" || utf8.RuneCountInString(req.FirstName) > 100 {
		errs["first_name"] = "Enter your first name."
	}
	if req.LastName == "" || utf8.RuneCountInString(req.LastName) > 100 {
		errs["last_name"] = "Enter your last name."
	}
	if locked && req.FirstName != current.FirstName {
		errs["first_name"] = "Your name was checked against your ID, so it can't be changed here. Contact support if it's wrong."
	}
	if locked && req.LastName != current.LastName {
		errs["last_name"] = "Your name was checked against your ID, so it can't be changed here. Contact support if it's wrong."
	}
	if req.phoneOptional && strings.TrimSpace(req.Phone) == "" {
		return "", errs
	}
	phone, ok := NormalizePhone(req.Phone)
	if !ok {
		errs["phone"] = "Enter a valid phone number, for example 0803 123 4567."
	}
	return phone, errs
}

// NormalizePhone: the Settings phone field has a country-code picker (Figma "+1 ▾").
// A Nigerian number may be written any usual way (0803…, 234803…, +234 803…).
// Any other country's number arrives as "+<code><number>": we keep 8 to 15 digits (the world standard, E.164).
func NormalizePhone(raw string) (string, bool) {
	s := strings.Map(func(c rune) rune {
		if c == ' ' || c == '-' || c == '(' || c == ')' {
			return -1
		}
		return c
	}, strings.TrimSpace(raw))
	if !strings.HasPrefix(s, "+") || strings.HasPrefix(s, "+234") {
		return NormalizeNigerianPhone(s)
	}
	d := s[1:]
	if len(d) < 8 || len(d) > 15 || d[0] == '0' {
		return "", false
	}
	for _, c := range d {
		if c < '0' || c > '9' {
			return "", false
		}
	}
	return "+" + d, true
}

func (h *Handler) UpdateDetails(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	var req detailsRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	current, err := h.loadSettings(ctx, user.ID)
	if err != nil {
		internalError(w, "load settings", err)
		return
	}
	req.phoneOptional = user.Role == "admin"
	phone, errs := req.validate(current.NamesLocked, current)
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}
	if _, err := h.Pool.Exec(ctx,
		`UPDATE users SET first_name = $2, last_name = $3, phone = NULLIF($4, ''), updated_at = now() WHERE id = $1`,
		user.ID, req.FirstName, req.LastName, phone); err != nil {
		internalError(w, "update details", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "profile.details_updated", r)
	h.writeSettings(w, r, user.ID)
}

// ---------- Salary income source ----------

type salarySourceRequest struct {
	Employer           string `json:"employer"`
	ExpectedSalaryKobo *int64 `json:"expected_salary_kobo"`
	ExpectedSalaryDay  *int   `json:"expected_salary_day"`
}

// ₦1 billion a month is far above any real salary; it only stops typing mistakes.
const maxSalaryKobo = 100_000_000_000

func (req *salarySourceRequest) validate() map[string]string {
	errs := map[string]string{}
	req.Employer = strings.Join(strings.Fields(req.Employer), " ")
	if utf8.RuneCountInString(req.Employer) > 100 {
		errs["employer"] = "Employer name can be up to 100 characters."
	}
	if k := req.ExpectedSalaryKobo; k != nil && (*k <= 0 || *k > maxSalaryKobo) {
		errs["expected_salary_kobo"] = "Enter your monthly salary, like 850,000."
	}
	if d := req.ExpectedSalaryDay; d != nil && (*d < 1 || *d > 31) {
		errs["expected_salary_day"] = "Choose a day between 1 and 31."
	}
	return errs
}

func (h *Handler) UpdateSalarySource(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	var req salarySourceRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	if errs := req.validate(); len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}
	if _, err := h.Pool.Exec(ctx,
		`UPDATE users SET employer = NULLIF($2, ''), expected_salary_kobo = $3, expected_salary_day = $4,
		        updated_at = now()
		  WHERE id = $1`,
		user.ID, req.Employer, req.ExpectedSalaryKobo, req.ExpectedSalaryDay); err != nil {
		internalError(w, "update salary source", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "profile.salary_source_updated", r)
	h.writeSettings(w, r, user.ID)
}

// ---------- Notifications ----------

func (h *Handler) UpdateNotifications(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	var req Notifications
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	if _, err := h.Pool.Exec(ctx,
		`UPDATE users SET notify_salary_received = $2, notify_split_summary = $3,
		        notify_transfer_receipt = $4, notify_transfer_failed = $5, updated_at = now()
		  WHERE id = $1`,
		user.ID, req.SalaryReceived, req.SplitSummary, req.TransferReceipt, req.TransferFailed); err != nil {
		internalError(w, "update notifications", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "profile.notifications_updated", r)
	h.writeSettings(w, r, user.ID)
}

func (h *Handler) writeSettings(w http.ResponseWriter, r *http.Request, userID string) {
	s, err := h.loadSettings(r.Context(), userID)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "Account not found.")
		return
	}
	if err != nil {
		internalError(w, "load settings", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, s)
}

func internalError(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, http.StatusInternalServerError, "internal_error",
		"Something went wrong on our side. Please try again.")
}
