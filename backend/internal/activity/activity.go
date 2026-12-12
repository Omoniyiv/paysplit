// Package activity is the user's money diary: every salary that came in, every split into a wallet,
// and every bank transfer that went out, in one list. It also adds up totals per month for charts.
// It only READS. Nothing here moves money.
package activity

import (
	"encoding/csv"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/auth"
	"paysplit/internal/httpx"
)

type Handler struct {
	Pool     *pgxpool.Pool
	Timezone string // e.g. "Africa/Lagos": months are counted in the user's local time
}

type Item struct {
	Kind          string    `json:"kind"` // salary | wallet | withdrawal | transfer
	ID            string    `json:"id"`
	ExecutionID   *string   `json:"execution_id"`
	Title         string    `json:"title"`
	Destination   string    `json:"destination"`
	Category      string    `json:"category"`
	AmountKobo    int64     `json:"amount_kobo"`
	Direction     string    `json:"direction"` // in | internal | out
	Status        string    `json:"status"`
	Reference     string    `json:"reference"`
	Simulated     bool      `json:"simulated"`
	OccurredAt    time.Time `json:"occurred_at"`
	DestinationID *string   `json:"destination_id"` // the wallet, beneficiary or salary account involved
}

// The three kinds of event, written as one list. UNION ALL stacks the rows of each SELECT.
const itemsCTE = `
WITH items AS (
  SELECT 'salary'::text AS kind, p.id::text AS id, NULL::text AS execution_id,
         'Salary received'::text AS title, 'Salary account'::text AS destination, 'salary'::text AS category,
         p.amount_kobo, 'in'::text AS direction, 'success'::text AS status,
         p.provider_reference AS reference, p.simulated, p.received_at AS occurred_at,
         p.salary_account_id::text AS destination_id
    FROM salary_payments p
   WHERE p.user_id = $1
  UNION ALL
  SELECT 'wallet', a.id::text, a.execution_id::text,
         'Split to ' || a.destination_name, a.destination_name, COALESCE(w.category, 'other'),
         a.allocated_kobo, 'internal', 'success',
         'SPL-' || upper(left(replace(a.id::text, '-', ''), 12)), false, a.created_at,
         a.wallet_id::text
    FROM split_allocations a
    JOIN split_executions e ON e.id = a.execution_id
    LEFT JOIN wallets w ON w.id = a.wallet_id
   WHERE e.user_id = $1 AND a.destination_type = 'wallet' AND a.status = 'successful' AND a.allocated_kobo > 0
  UNION ALL
  SELECT 'withdrawal', d.id::text, NULL::text,
         'From ' || wl.name || ' to salary account', wl.name, wl.category,
         d.amount_kobo, 'return', 'success',
         'WDR-' || upper(left(replace(d.id::text, '-', ''), 12)), false, d.created_at,
         d.wallet_id::text
    FROM wallet_withdrawals d
    JOIN wallets wl ON wl.id = d.wallet_id
   WHERE d.user_id = $1
  UNION ALL
  SELECT 'transfer', t.id::text, a.execution_id::text,
         'Transfer to ' || t.beneficiary_name, t.beneficiary_name || ' · ' || t.bank_name, COALESCE(b.category, 'other'),
         t.amount_kobo, 'out', t.status, t.reference, false, t.created_at,
         t.beneficiary_id::text
    FROM transfers t
    JOIN split_allocations a ON a.id = t.allocation_id
    LEFT JOIN beneficiaries b ON b.id = t.beneficiary_id
   WHERE t.user_id = $1
)`

const itemsFilter = `
 WHERE ($2::text = 'all' OR kind = $2::text
        OR ($2::text = 'wallets' AND kind IN ('wallet', 'withdrawal')))
   AND ($3::text = '' OR title ILIKE '%' || $3::text || '%'
                      OR reference ILIKE '%' || $3::text || '%'
                      OR category ILIKE '%' || $3::text || '%')
   AND ($4::text = '' OR destination_id = $4::text)`

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func readFilters(r *http.Request) (kind, search, destination string) {
	kind = r.URL.Query().Get("type")
	switch kind {
	case "salary", "wallet", "withdrawal", "wallets", "transfer":
	default:
		kind = "all"
	}
	search = strings.TrimSpace(r.URL.Query().Get("search"))
	if len(search) > 100 {
		search = search[:100]
	}
	destination = r.URL.Query().Get("destination_id")
	if destination != "" && !httpx.IsUUID(destination) {
		destination = "" // not a valid id: ignore it rather than error
	}
	return kind, likeEscaper.Replace(search), destination
}

func scanItem(s interface{ Scan(...any) error }, extra ...any) (Item, error) {
	var it Item
	dest := []any{&it.Kind, &it.ID, &it.ExecutionID, &it.Title, &it.Destination, &it.Category,
		&it.AmountKobo, &it.Direction, &it.Status, &it.Reference, &it.Simulated, &it.OccurredAt, &it.DestinationID}
	return it, s.Scan(append(dest, extra...)...)
}

// List: GET /api/activity?type=all|salary|wallet|transfer&search=&page=1&limit=10
func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	kind, search, destination := readFilters(r)
	page, err := strconv.Atoi(r.URL.Query().Get("page"))
	if err != nil || page < 1 {
		page = 1
	}
	limit, err := strconv.Atoi(r.URL.Query().Get("limit"))
	if err != nil || limit < 1 || limit > 50 {
		limit = 10
	}

	rows, err := h.Pool.Query(r.Context(),
		itemsCTE+`SELECT *, COUNT(*) OVER () FROM items`+itemsFilter+
			` ORDER BY occurred_at DESC, id LIMIT $5 OFFSET $6`,
		user.ID, kind, search, destination, limit, (page-1)*limit)
	if err != nil {
		internalError(w, "list activity", err)
		return
	}
	defer rows.Close()

	items := []Item{}
	var total int64
	for rows.Next() {
		it, err := scanItem(rows, &total)
		if err != nil {
			internalError(w, "scan activity", err)
			return
		}
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "list activity", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "total": total, "page": page, "page_size": limit})
}

// Export: GET /api/activity/export?type=&search= : the same list as a CSV statement.
func (h *Handler) Export(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	kind, search, destination := readFilters(r)

	rows, err := h.Pool.Query(r.Context(),
		itemsCTE+`SELECT * FROM items`+itemsFilter+` ORDER BY occurred_at DESC, id LIMIT 5000`,
		user.ID, kind, search, destination)
	if err != nil {
		internalError(w, "export activity", err)
		return
	}
	defer rows.Close()

	loc, err := time.LoadLocation(h.Timezone)
	if err != nil {
		loc = time.UTC
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition",
		fmt.Sprintf(`attachment; filename="paysplit-statement-%s.csv"`, time.Now().In(loc).Format("2006-01-02")))
	w.Header().Set("Cache-Control", "no-store")

	out := csv.NewWriter(w)
	_ = out.Write([]string{"Date", "Reference", "Type", "Description", "Category", "Direction", "Amount (NGN)", "Status", "Sandbox"})
	for rows.Next() {
		it, err := scanItem(rows)
		if err != nil {
			log.Printf("export activity scan: %v", err)
			break // headers are already sent; stop rather than write a broken line
		}
		_ = out.Write([]string{
			it.OccurredAt.In(loc).Format("2006-01-02 15:04"),
			safeCell(it.Reference),
			it.Kind,
			safeCell(it.Title),
			it.Category,
			it.Direction,
			fmt.Sprintf("%d.%02d", it.AmountKobo/100, it.AmountKobo%100),
			it.Status,
			strconv.FormatBool(it.Simulated),
		})
	}
	out.Flush()
}

// safeCell stops "CSV injection": a cell starting with = + - @ could run as a formula in Excel.
func safeCell(s string) string {
	if s != "" && strings.ContainsRune("=+-@\t\r", rune(s[0])) {
		return "'" + s
	}
	return s
}

// ---------- Insights: totals for charts ----------

type MonthTotals struct {
	Month         string `json:"month"` // "2026-12"
	SalaryInKobo  int64  `json:"salary_in_kobo"`
	ToWalletsKobo int64  `json:"to_wallets_kobo"`
	ToBenefKobo   int64  `json:"to_beneficiaries_kobo"`
}

// Insights: GET /api/insights?months=9
func (h *Handler) Insights(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	months, err := strconv.Atoi(r.URL.Query().Get("months"))
	if err != nil || months < 1 || months > 24 {
		months = 9
	}

	// generate_series makes one row per month, so months with no activity still appear (as zero).
	rows, err := h.Pool.Query(r.Context(), `
		WITH m AS (
		  SELECT generate_series(
		           date_trunc('month', now() AT TIME ZONE $2) - ($3::int - 1) * interval '1 month',
		           date_trunc('month', now() AT TIME ZONE $2),
		           interval '1 month') AS month)
		SELECT to_char(m.month, 'YYYY-MM'),
		       COALESCE((SELECT SUM(p.amount_kobo) FROM salary_payments p
		                  WHERE p.user_id = $1
		                    AND date_trunc('month', p.received_at AT TIME ZONE $2) = m.month), 0)::bigint,
		       COALESCE((SELECT SUM(a.allocated_kobo) FROM split_allocations a
		                   JOIN split_executions e ON e.id = a.execution_id
		                  WHERE e.user_id = $1 AND a.destination_type = 'wallet' AND a.status = 'successful'
		                    AND date_trunc('month', a.created_at AT TIME ZONE $2) = m.month), 0)::bigint,
		       COALESCE((SELECT SUM(t.amount_kobo) FROM transfers t
		                  WHERE t.user_id = $1 AND t.status NOT IN ('failed', 'reversed')
		                    AND date_trunc('month', t.created_at AT TIME ZONE $2) = m.month), 0)::bigint
		  FROM m ORDER BY m.month`,
		user.ID, h.Timezone, months)
	if err != nil {
		internalError(w, "insights", err)
		return
	}
	defer rows.Close()

	series := []MonthTotals{}
	for rows.Next() {
		var mt MonthTotals
		if err := rows.Scan(&mt.Month, &mt.SalaryInKobo, &mt.ToWalletsKobo, &mt.ToBenefKobo); err != nil {
			internalError(w, "scan insights", err)
			return
		}
		series = append(series, mt)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "insights", err)
		return
	}

	var activeRules int64
	if err := h.Pool.QueryRow(r.Context(),
		`SELECT COUNT(*) FROM split_rules WHERE user_id = $1 AND status = 'active' AND archived_at IS NULL`,
		user.ID).Scan(&activeRules); err != nil {
		internalError(w, "count active rules", err)
		return
	}

	httpx.WriteJSON(w, http.StatusOK, map[string]any{"months": series, "active_rules": activeRules})
}

// ---------- One item, with its receipt details ----------

type Details struct {
	BankName            *string    `json:"bank_name,omitempty"`
	AccountNumberMasked *string    `json:"account_number_masked,omitempty"`
	AccountName         *string    `json:"account_name,omitempty"`
	Narration           *string    `json:"narration,omitempty"`
	ProviderReference   *string    `json:"provider_reference,omitempty"`
	FailureReason       *string    `json:"failure_reason,omitempty"`
	FeeKobo             *int64     `json:"fee_kobo,omitempty"`
	CompletedAt         *time.Time `json:"completed_at,omitempty"`
	RuleName            *string    `json:"rule_name,omitempty"`
}

func mask(n *string) *string {
	if n == nil || len(*n) < 4 {
		return n
	}
	m := "******" + (*n)[len(*n)-4:]
	return &m
}

// Detail: GET /api/activity/{kind}/{id} : the receipt for one line of the list.
// The same itemsCTE is used, so a user can only ever open their own items (anyone else's id gives 404).
func (h *Handler) Detail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	kind := chi.URLParam(r, "kind")
	id := chi.URLParam(r, "id")
	if (kind != "salary" && kind != "wallet" && kind != "withdrawal" && kind != "transfer") || !httpx.IsUUID(id) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that transaction.")
		return
	}

	it, err := scanItem(h.Pool.QueryRow(ctx, itemsCTE+`SELECT * FROM items WHERE kind = $2 AND id = $3`, user.ID, kind, id))
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that transaction.")
		return
	}
	if err != nil {
		internalError(w, "activity detail", err)
		return
	}

	var d Details
	switch kind {
	case "transfer":
		var bank, acct string
		var fee int64
		err = h.Pool.QueryRow(ctx,
			`SELECT bank_name, account_number, account_name, narration, provider_reference, last_error, fee_kobo, completed_at
			   FROM transfers WHERE id = $1 AND user_id = $2`, id, user.ID,
		).Scan(&bank, &acct, &d.AccountName, &d.Narration, &d.ProviderReference, &d.FailureReason, &fee, &d.CompletedAt)
		d.BankName, d.AccountNumberMasked, d.FeeKobo = &bank, mask(&acct), &fee
		if it.Status == "success" {
			d.FailureReason = nil // an old retry error is not a failure reason once the transfer succeeded
		}
	case "salary":
		var acct *string
		err = h.Pool.QueryRow(ctx,
			`SELECT account_number FROM salary_payments WHERE id = $1 AND user_id = $2`, id, user.ID).Scan(&acct)
		d.AccountNumberMasked = mask(acct)
	case "wallet":
		var rule string
		err = h.Pool.QueryRow(ctx,
			`SELECT a.rule_name FROM split_allocations a JOIN split_executions e ON e.id = a.execution_id
			  WHERE a.id = $1 AND e.user_id = $2`, id, user.ID).Scan(&rule)
		d.RuleName = &rule
	}
	if err != nil {
		internalError(w, "activity detail extras", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"item": it, "details": d})
}

func internalError(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, http.StatusInternalServerError, "internal_error",
		"Something went wrong on our side. Please try again.")
}
