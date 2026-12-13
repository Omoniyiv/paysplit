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
	FirstName  string    `json:"first_name"`
	LastName   string    `json:"last_name"`
	Email      string    `json:"email"`
	Reference  string    `json:"reference"`
	AmountKobo int64     `json:"amount_kobo"`
	Simulated  bool      `json:"simulated"`
	ReceivedAt time.Time `json:"received_at"`
}

type overview struct {
	TotalUsers        int64           `json:"total_users"`
	VerifiedUsers     int64           `json:"verified_users"`
	UnverifiedUsers   int64           `json:"unverified_users"`
	TotalSalaryKobo   int64           `json:"total_salary_kobo"`
	PaidUsers         int64           `json:"paid_users"`
	SimulationEnabled bool            `json:"simulation_enabled"`
	RecentUsers       []recentUser    `json:"recent_users"`
	RecentPayments    []recentPayment `json:"recent_salary_payments"`
}

func (h *Handler) Overview(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	o := overview{SimulationEnabled: h.AllowSimulated, RecentUsers: []recentUser{}, RecentPayments: []recentPayment{}}

	// One trip to the database for all four numbers.
	if err := h.Pool.QueryRow(ctx, `
		SELECT (SELECT COUNT(*) FROM users),
		       (SELECT COUNT(*) FROM users WHERE kyc_status = 'approved'),
		       (SELECT COUNT(*) FROM users WHERE kyc_status <> 'approved'),
		       (SELECT COALESCE(SUM(amount_kobo), 0)::bigint FROM salary_payments),
		       (SELECT COUNT(DISTINCT user_id) FROM salary_payments)`,
	).Scan(&o.TotalUsers, &o.VerifiedUsers, &o.UnverifiedUsers, &o.TotalSalaryKobo, &o.PaidUsers); err != nil {
		internalError(w, "admin overview totals", err)
		return
	}

	rows, err := h.Pool.Query(ctx,
		`SELECT id, first_name, last_name, email, kyc_status, role, created_at
		   FROM users ORDER BY created_at DESC LIMIT 5`)
	if err != nil {
		internalError(w, "admin recent users", err)
		return
	}
	for rows.Next() {
		var u recentUser
		if err := rows.Scan(&u.ID, &u.FirstName, &u.LastName, &u.Email, &u.KYCStatus, &u.Role, &u.CreatedAt); err != nil {
			rows.Close()
			internalError(w, "scan recent user", err)
			return
		}
		o.RecentUsers = append(o.RecentUsers, u)
	}
	rows.Close()

	rows, err = h.Pool.Query(ctx,
		`SELECT p.id, u.first_name, u.last_name, u.email, p.provider_reference, p.amount_kobo, p.simulated, p.received_at
		   FROM salary_payments p JOIN users u ON u.id = p.user_id
		  ORDER BY p.received_at DESC LIMIT 5`)
	if err != nil {
		internalError(w, "admin recent payments", err)
		return
	}
	for rows.Next() {
		var p recentPayment
		if err := rows.Scan(&p.ID, &p.FirstName, &p.LastName, &p.Email, &p.Reference, &p.AmountKobo, &p.Simulated, &p.ReceivedAt); err != nil {
			rows.Close()
			internalError(w, "scan recent payment", err)
			return
		}
		o.RecentPayments = append(o.RecentPayments, p)
	}
	rows.Close()

	httpx.WriteJSON(w, http.StatusOK, o)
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
	LastSalaryKobo      *int64    `json:"last_salary_kobo"`
	ExpectedSalaryDay   *int16    `json:"expected_salary_day"`
}

const pageSize = 10

// likeEscaper stops a search for "50%" or "a_b" from acting as a wildcard.
var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func (h *Handler) Users(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	search := strings.TrimSpace(q.Get("search"))
	if len(search) > 100 {
		search = search[:100]
	}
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
		       p.total, p.last_amount,
		       u.expected_salary_day,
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
		       SELECT COALESCE(SUM(amount_kobo), 0)::bigint AS total,
		              (ARRAY_AGG(amount_kobo ORDER BY received_at DESC))[1] AS last_amount
		         FROM salary_payments WHERE user_id = u.id) p ON true
		 WHERE ($1::text = '' OR u.email ILIKE '%' || $1::text || '%'
		                      OR (u.first_name || ' ' || u.last_name) ILIKE '%' || $1::text || '%')
		   AND ($2::text = 'all'
		        OR ($2::text = 'verified' AND u.kyc_status = 'approved')
		        OR ($2::text = 'unverified' AND u.kyc_status <> 'approved'))
		 ORDER BY u.created_at DESC
		 LIMIT $3 OFFSET $4`,
		likeEscaper.Replace(search), filter, pageSize, (page-1)*pageSize)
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
			&u.TotalPaidKobo, &u.LastSalaryKobo, &u.ExpectedSalaryDay, &total); err != nil {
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
