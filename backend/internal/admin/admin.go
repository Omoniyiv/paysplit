// Package admin serves the administrator screens: overview, users, and sandbox salary payments.
// Every route here sits behind auth.RequireAdmin (see main.go).
package admin

import (
	"errors"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
	"paysplit/internal/payments"
	"paysplit/internal/salary"
	"paysplit/internal/split"
)

type Handler struct {
	Pool           *pgxpool.Pool
	Salary         *salary.Receiver
	Splitter       *split.Engine
	AllowSimulated bool
	Timezone       string // "this month" for the Paid label is counted in local time
}

func (h *Handler) tz() string {
	if h.Timezone == "" {
		return "Africa/Lagos"
	}
	return h.Timezone
}

// ---------- Overview ----------

type recentUser struct {
	ID        string    `json:"id"`
	FirstName string    `json:"first_name"`
	LastName  string    `json:"last_name"`
	Email     string    `json:"email"`
	KYCStatus string    `json:"kyc_status"`
	Role      string    `json:"role"`
	CreatedAt time.Time `json:"created_at"`
}

type recentPayment struct {
	ID         string    `json:"id"`
	UserID     string    `json:"user_id"`
	FirstName  string    `json:"first_name"`
	LastName   string    `json:"last_name"`
	Email      string    `json:"email"`
	Reference  string    `json:"reference"`
	PayID      string    `json:"pay_id"` // short display id like Figma's "pay-sal-8374"
	AmountKobo int64     `json:"amount_kobo"`
	Simulated  bool      `json:"simulated"`
	ReceivedAt time.Time `json:"received_at"`
}

type overview struct {
	TotalUsers        int64 `json:"total_users"`
	VerifiedUsers     int64 `json:"verified_users"`
	UnverifiedUsers   int64 `json:"unverified_users"`
	TotalSalaryKobo   int64 `json:"total_salary_kobo"`
	PaidUsers         int64 `json:"paid_users"`
	SimulationEnabled bool  `json:"simulation_enabled"`
}

// Overview: GET /api/admin/overview. The four numbers on the top cards.
// Figma counts "employees", so admins are left out of every count.
func (h *Handler) Overview(w http.ResponseWriter, r *http.Request) {
	o := overview{SimulationEnabled: h.AllowSimulated}

	// One trip to the database for all five numbers.
	if err := h.Pool.QueryRow(r.Context(), `
		SELECT (SELECT COUNT(*) FROM users WHERE role = 'user'),
		       (SELECT COUNT(*) FROM users WHERE role = 'user' AND kyc_status = 'approved'),
		       (SELECT COUNT(*) FROM users WHERE role = 'user' AND kyc_status <> 'approved'),
		       (SELECT COALESCE(SUM(amount_kobo), 0)::bigint FROM salary_payments),
		       (SELECT COUNT(DISTINCT user_id) FROM salary_payments)`,
	).Scan(&o.TotalUsers, &o.VerifiedUsers, &o.UnverifiedUsers, &o.TotalSalaryKobo, &o.PaidUsers); err != nil {
		internalError(w, "admin overview totals", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, o)
}

// recentLimit: the Overview boxes show five rows ("Showing 5 of 7 activity entries").
const recentLimit = 5

// cleanSearch trims a search box value and stops "50%" or "a_b" acting as a wildcard.
func cleanSearch(r *http.Request) string {
	search := strings.TrimSpace(r.URL.Query().Get("search"))
	if len(search) > 100 {
		search = search[:100]
	}
	return likeEscaper.Replace(search)
}

// RecentUsers: GET /api/admin/recent-users?search= → the newest five employees matching the search,
// plus how many match in total.
func (h *Handler) RecentUsers(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Pool.Query(r.Context(), `
		SELECT id, first_name, last_name, email, kyc_status, role, created_at, COUNT(*) OVER ()
		  FROM users
		 WHERE role = 'user'
		   AND ($1::text = '' OR email ILIKE '%' || $1::text || '%'
		                      OR (first_name || ' ' || last_name) ILIKE '%' || $1::text || '%')
		 ORDER BY created_at DESC
		 LIMIT $2`, cleanSearch(r), recentLimit)
	if err != nil {
		internalError(w, "admin recent users", err)
		return
	}
	defer rows.Close()
	items := []recentUser{}
	var total int64
	for rows.Next() {
		var u recentUser
		if err := rows.Scan(&u.ID, &u.FirstName, &u.LastName, &u.Email, &u.KYCStatus, &u.Role, &u.CreatedAt, &total); err != nil {
			internalError(w, "scan recent user", err)
			return
		}
		items = append(items, u)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "admin recent users", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "total": total})
}

// RecentPayments: GET /api/admin/recent-payments?search= → the newest five salary payments matching
// the search (name, email or Pay ID), plus how many match in total.
// Pay ID: "pay-sal-" + the start of the payment's id, short enough for the table (Figma "pay-sal-8374").
func (h *Handler) RecentPayments(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Pool.Query(r.Context(), `
		SELECT p.id, p.user_id, u.first_name, u.last_name, u.email, p.provider_reference,
		       'pay-sal-' || left(p.id::text, 4), p.amount_kobo,
		       p.simulated, p.received_at, COUNT(*) OVER ()
		  FROM salary_payments p JOIN users u ON u.id = p.user_id
		 WHERE ($1::text = '' OR u.email ILIKE '%' || $1::text || '%'
		                      OR (u.first_name || ' ' || u.last_name) ILIKE '%' || $1::text || '%'
		                      OR ('pay-sal-' || left(p.id::text, 4)) ILIKE '%' || $1::text || '%')
		 ORDER BY p.received_at DESC
		 LIMIT $2`, cleanSearch(r), recentLimit)
	if err != nil {
		internalError(w, "admin recent payments", err)
		return
	}
	defer rows.Close()
	items := []recentPayment{}
	var total int64
	for rows.Next() {
		var p recentPayment
		if err := rows.Scan(&p.ID, &p.UserID, &p.FirstName, &p.LastName, &p.Email, &p.Reference, &p.PayID, &p.AmountKobo,
			&p.Simulated, &p.ReceivedAt, &total); err != nil {
			internalError(w, "scan recent payment", err)
			return
		}
		items = append(items, p)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "admin recent payments", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "total": total})
}

// ---------- All salary payments (PRD FR-31) ----------

type salaryPaymentRow struct {
	ID               string    `json:"id"`
	UserID           string    `json:"user_id"`
	FirstName        string    `json:"first_name"`
	LastName         string    `json:"last_name"`
	Email            string    `json:"email"`
	PayID            string    `json:"pay_id"`
	Reference        string    `json:"reference"` // the provider's own reference for this payment
	Provider         string    `json:"provider"`
	AccountNumber    *string   `json:"account_number"`
	AmountKobo       int64     `json:"amount_kobo"`
	SettledKobo      int64     `json:"settled_kobo"`
	Simulated        bool      `json:"simulated"`
	ReceivedAt       time.Time `json:"received_at"`
	SplitExecutionID *string   `json:"split_execution_id"`
	SplitStatus      *string   `json:"split_status"` // null: the split hasn't run (yet)
}

var splitStatusFilter = map[string]bool{
	"successful": true, "partially_completed": true, "failed": true, "pending": true, "skipped": true, "none": true,
}

var dayPattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

// SalaryPayments: GET /api/admin/salary-payments?search=&split_status=&from=YYYY-MM-DD&to=YYYY-MM-DD&page=
// Every salary payment on the platform, newest first, with the result of the split it started.
// search matches the employee's name or email, the Pay ID or the provider reference.
// from/to are whole days in the app's time zone (to is included).
func (h *Handler) SalaryPayments(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	errs := map[string]string{}
	status := q.Get("split_status")
	if status != "" && !splitStatusFilter[status] {
		errs["split_status"] = "Unknown split status."
	}
	from, to := q.Get("from"), q.Get("to")
	if from != "" && !dayPattern.MatchString(from) {
		errs["from"] = "Use a date like 2026-12-01."
	}
	if to != "" && !dayPattern.MatchString(to) {
		errs["to"] = "Use a date like 2026-12-31."
	}
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}
	page, _ := strconv.Atoi(q.Get("page"))
	if page < 1 {
		page = 1
	}

	rows, err := h.Pool.Query(r.Context(), `
		SELECT p.id, p.user_id, u.first_name, u.last_name, u.email,
		       'pay-sal-' || left(p.id::text, 4), p.provider_reference, p.provider, p.account_number,
		       p.amount_kobo, p.settled_kobo, p.simulated, p.received_at,
		       x.id, x.status, COUNT(*) OVER ()
		  FROM salary_payments p
		  JOIN users u ON u.id = p.user_id
		  LEFT JOIN LATERAL (
		       SELECT e.id, e.status FROM split_executions e
		        WHERE e.salary_payment_id = p.id
		        ORDER BY e.created_at DESC LIMIT 1) x ON true
		 WHERE ($1::text = '' OR u.email ILIKE '%' || $1::text || '%'
		                      OR (u.first_name || ' ' || u.last_name) ILIKE '%' || $1::text || '%'
		                      OR ('pay-sal-' || left(p.id::text, 4)) ILIKE '%' || $1::text || '%'
		                      OR p.provider_reference ILIKE '%' || $1::text || '%')
		   AND ($2::text = '' OR ($2::text = 'none' AND x.id IS NULL) OR x.status = $2::text)
		   AND ($3::text = '' OR p.received_at >= ($3::text::date)::timestamp AT TIME ZONE $5::text)
		   AND ($4::text = '' OR p.received_at < ($4::text::date + 1)::timestamp AT TIME ZONE $5::text)
		 ORDER BY p.received_at DESC
		 LIMIT $6 OFFSET $7`,
		cleanSearch(r), status, from, to, h.tz(), pageSize, (page-1)*pageSize)
	if err != nil {
		internalError(w, "admin salary payments", err)
		return
	}
	defer rows.Close()

	items := []salaryPaymentRow{}
	var total int64
	for rows.Next() {
		var p salaryPaymentRow
		if err := rows.Scan(&p.ID, &p.UserID, &p.FirstName, &p.LastName, &p.Email,
			&p.PayID, &p.Reference, &p.Provider, &p.AccountNumber,
			&p.AmountKobo, &p.SettledKobo, &p.Simulated, &p.ReceivedAt,
			&p.SplitExecutionID, &p.SplitStatus, &total); err != nil {
			internalError(w, "scan salary payment", err)
			return
		}
		items = append(items, p)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "admin salary payments", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"items": items, "total": total, "page": page, "page_size": pageSize,
	})
}

// ---------- Manage users ----------

type userRow struct {
	ID                  string    `json:"id"`
	FirstName           string    `json:"first_name"`
	LastName            string    `json:"last_name"`
	Email               string    `json:"email"`
	Role                string    `json:"role"`
	Country             *string   `json:"country"`
	CreatedAt           time.Time `json:"created_at"`
	KYCStatus           string    `json:"kyc_status"`
	KYCIDType           *string   `json:"kyc_id_type"`
	HasSalaryAccount    bool      `json:"has_salary_account"`
	SalaryBankName      *string   `json:"salary_bank_name"`
	SalaryAccountMasked *string   `json:"salary_account_masked"`
	TotalPaidKobo       int64     `json:"total_paid_kobo"`
	ExpectedSalaryKobo  *int64    `json:"expected_salary_kobo"`
	ExpectedSalaryDay   *int16    `json:"expected_salary_day"`
	PaidThisMonth       bool      `json:"paid_this_month"`
}

const pageSize = 10

// likeEscaper stops a search for "50%" or "a_b" from acting as a wildcard.
var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func (h *Handler) Users(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	search := cleanSearch(r)
	filter := q.Get("filter")
	if filter != "verified" && filter != "unverified" {
		filter = "all"
	}
	page, err := strconv.Atoi(q.Get("page"))
	if err != nil || page < 1 {
		page = 1
	}

	rows, err := h.Pool.Query(r.Context(), `
		SELECT u.id, u.first_name, u.last_name, u.email, u.role, u.country, u.created_at, u.kyc_status,
		       k.id_type,
		       sa.id IS NOT NULL,
		       san.bank_name,
		       CASE WHEN san.account_number IS NULL THEN NULL ELSE '******' || right(san.account_number, 4) END,
		       p.total, u.expected_salary_kobo,
		       u.expected_salary_day,
		       EXISTS (SELECT 1 FROM salary_payments sp
		                WHERE sp.user_id = u.id
		                  AND sp.received_at >= date_trunc('month', now() AT TIME ZONE $5::text) AT TIME ZONE $5::text),
		       COUNT(*) OVER ()
		  FROM users u
		  LEFT JOIN LATERAL (
		       SELECT id_type FROM kyc_verifications
		        WHERE user_id = u.id AND status = 'approved'
		        ORDER BY created_at DESC LIMIT 1) k ON true
		  LEFT JOIN salary_accounts sa ON sa.user_id = u.id
		  LEFT JOIN LATERAL (
		       SELECT bank_name, account_number FROM salary_account_numbers
		        WHERE salary_account_id = sa.id ORDER BY bank_name LIMIT 1) san ON true
		  LEFT JOIN LATERAL (
		       SELECT COALESCE(SUM(amount_kobo), 0)::bigint AS total
		         FROM salary_payments WHERE user_id = u.id) p ON true
		 WHERE u.role = 'user'
		   AND ($1::text = '' OR u.email ILIKE '%' || $1::text || '%'
		                      OR (u.first_name || ' ' || u.last_name) ILIKE '%' || $1::text || '%')
		   AND ($2::text = 'all'
		        OR ($2::text = 'verified' AND u.kyc_status = 'approved')
		        OR ($2::text = 'unverified' AND u.kyc_status <> 'approved'))
		 ORDER BY u.created_at DESC
		 LIMIT $3 OFFSET $4`,
		search, filter, pageSize, (page-1)*pageSize, h.tz())
	if err != nil {
		internalError(w, "admin list users", err)
		return
	}
	defer rows.Close()

	items := []userRow{}
	var total int64
	for rows.Next() {
		var u userRow
		if err := rows.Scan(&u.ID, &u.FirstName, &u.LastName, &u.Email, &u.Role, &u.Country, &u.CreatedAt, &u.KYCStatus,
			&u.KYCIDType, &u.HasSalaryAccount, &u.SalaryBankName, &u.SalaryAccountMasked,
			&u.TotalPaidKobo, &u.ExpectedSalaryKobo, &u.ExpectedSalaryDay, &u.PaidThisMonth, &total); err != nil {
			internalError(w, "scan admin user", err)
			return
		}
		items = append(items, u)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "admin list users", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"items": items, "total": total, "page": page, "page_size": pageSize,
	})
}

// ---------- Sandbox salary payment ----------

var keyPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{8,100}$`)

const maxSalaryKobo = 100_000_000_00 // ₦100,000,000

type payRequest struct {
	AmountKobo     int64  `json:"amount_kobo"`
	IdempotencyKey string `json:"idempotency_key"`
	PayerName      string `json:"payer_name"` // optional: who "sent" it, to test sender-based rules
}

// PaySalary records a SANDBOX salary for a user through the same path a real provider payment takes.
func (h *Handler) PaySalary(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	adminUser, _ := auth.UserFrom(ctx)

	if !h.AllowSimulated {
		httpx.WriteError(w, http.StatusForbidden, "simulation_disabled",
			"Sandbox salary payments are turned off on this server.")
		return
	}
	id := chi.URLParam(r, "userID")
	if !httpx.IsUUID(id) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that user.")
		return
	}

	var req payRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	errs := map[string]string{}
	if req.AmountKobo <= 0 || req.AmountKobo > maxSalaryKobo {
		errs["amount_kobo"] = "Enter an amount between ₦0.01 and ₦100,000,000."
	}
	if !keyPattern.MatchString(req.IdempotencyKey) {
		errs["idempotency_key"] = "A valid idempotency key is required."
	}
	req.PayerName = strings.TrimSpace(req.PayerName)
	if len(req.PayerName) > 100 {
		errs["payer_name"] = "Sender name can be up to 100 characters."
	}
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	var provider, accountRef, accountNumber string
	err := h.Pool.QueryRow(ctx,
		`SELECT sa.provider, sa.provider_reference,
		        COALESCE((SELECT account_number FROM salary_account_numbers
		                   WHERE salary_account_id = sa.id ORDER BY bank_name LIMIT 1), '')
		   FROM salary_accounts sa WHERE sa.user_id = $1`, id,
	).Scan(&provider, &accountRef, &accountNumber)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusConflict, "no_salary_account", "This user hasn't opened a salary account yet.")
		return
	}
	if err != nil {
		internalError(w, "load salary account", err)
		return
	}

	// "SIM|" marks it as simulated everywhere. User id + key makes a double-click land on the same payment.
	evt := payments.Event{
		Kind:              payments.EventPayInSucceeded,
		ProviderReference: "SIM|ADMIN|" + id + "|" + req.IdempotencyKey,
		AccountReference:  accountRef,
		AccountNumber:     accountNumber,
		AmountKobo:        req.AmountKobo,
		SettledKobo:       req.AmountKobo,
		Currency:          "NGN",
		PayerName:         req.PayerName,
	}
	res, err := h.Salary.RecordPayIn(ctx, provider, evt, true)
	if err != nil {
		internalError(w, "record sandbox salary", err)
		return
	}
	if !res.Duplicate {
		audit.Record(ctx, h.Pool, &adminUser.ID, "admin.salary_simulated", r)
		if h.Splitter != nil {
			h.Splitter.Trigger(res.PaymentID)
		}
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"payment_id": res.PaymentID, "duplicate": res.Duplicate, "amount_kobo": req.AmountKobo,
	})
}

func internalError(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, http.StatusInternalServerError, "internal_error",
		"Something went wrong on our side. Please try again.")
}
