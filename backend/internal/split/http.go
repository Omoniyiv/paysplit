package split

import (
	"errors"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
)

type Handler struct {
	Engine *Engine
}

// ---------- Views (what the browser receives) ----------

type ExecutionSummary struct {
	ID                  string    `json:"id"`
	Trigger             string    `json:"trigger"`
	Status              string    `json:"status"`
	Note                *string   `json:"note"`
	SalaryPaymentID     *string   `json:"salary_payment_id"`
	BaseKobo            int64     `json:"base_kobo"`
	AvailableKobo       int64     `json:"available_kobo"`
	AllocatedKobo       int64     `json:"allocated_kobo"`
	RemainingKobo       int64     `json:"remaining_kobo"`
	ToWalletsKobo       int64     `json:"to_wallets_kobo"`
	ToBeneficiariesKobo int64     `json:"to_beneficiaries_kobo"`
	CreatedAt           time.Time `json:"created_at"`
}

type AllocationView struct {
	ID                  string  `json:"id"`
	RuleID              string  `json:"rule_id"`
	RuleName            string  `json:"rule_name"`
	DestinationType     string  `json:"destination_type"`
	DestinationID       string  `json:"destination_id"`
	DestinationName     string  `json:"destination_name"`
	Priority            int16   `json:"priority"`
	Method              string  `json:"method"`
	RuleValue           int64   `json:"rule_value"`
	RequestedKobo       int64   `json:"requested_kobo"`
	AllocatedKobo       int64   `json:"allocated_kobo"`
	AvailableBeforeKobo int64   `json:"available_before_kobo"`
	Status              string  `json:"status"`
	SkipReason          *string `json:"skip_reason"`
	TransferStatus      *string `json:"transfer_status"`
	TransferReference   *string `json:"transfer_reference"`
}

type previewLine struct {
	Priority            int    `json:"priority"`
	RuleName            string `json:"rule_name"`
	DestinationType     string `json:"destination_type"`
	DestinationName     string `json:"destination_name"`
	Method              string `json:"method"`
	RequestedKobo       int64  `json:"requested_kobo"`
	AllocatedKobo       int64  `json:"allocated_kobo"`
	AvailableBeforeKobo int64  `json:"available_before_kobo"`
	SkipReason          string `json:"skip_reason,omitempty"`
}

const summarySelect = `
SELECT e.id, e.trigger, e.status, e.note, e.salary_payment_id,
       e.base_kobo, e.available_kobo, e.allocated_kobo,
       COALESCE(SUM(a.allocated_kobo) FILTER (WHERE a.destination_type = 'wallet'
                                                AND a.status IN ('successful','pending')), 0),
       COALESCE(SUM(a.allocated_kobo) FILTER (WHERE a.destination_type = 'beneficiary'
                                                AND a.status IN ('successful','pending')), 0),
       e.created_at
  FROM split_executions e
  LEFT JOIN split_allocations a ON a.execution_id = e.id
 WHERE e.user_id = $1`

func scanSummary(s interface{ Scan(...any) error }) (ExecutionSummary, error) {
	var x ExecutionSummary
	err := s.Scan(&x.ID, &x.Trigger, &x.Status, &x.Note, &x.SalaryPaymentID,
		&x.BaseKobo, &x.AvailableKobo, &x.AllocatedKobo, &x.ToWalletsKobo, &x.ToBeneficiariesKobo, &x.CreatedAt)
	x.RemainingKobo = x.AvailableKobo - x.AllocatedKobo
	return x, err
}

// ---------- Preview ----------

func (h *Handler) Preview(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	p, err := h.Engine.Preview(r.Context(), user.ID, user.KYCStatus)
	if errors.Is(err, ErrNoSalaryAccount) {
		httpx.WriteError(w, http.StatusConflict, "no_salary_account", "Open your salary account first.")
		return
	}
	if err != nil {
		internalError(w, "split preview", err)
		return
	}

	lines := make([]previewLine, 0, len(p.Lines))
	for _, l := range p.Lines {
		lines = append(lines, previewLine{
			Priority: l.Rule.Priority, RuleName: l.Rule.Name, DestinationType: l.Rule.DestinationType,
			DestinationName: l.Rule.DestinationName, Method: l.Rule.Method, RequestedKobo: l.RequestedKobo,
			AllocatedKobo: l.AllocatedKobo, AvailableBeforeKobo: l.AvailableBeforeKobo, SkipReason: l.SkipReason,
		})
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"available_kobo": p.AvailableKobo,
		"allocated_kobo": p.AllocatedKobo,
		"remaining_kobo": p.RemainingKobo,
		"can_run":        p.CanRun,
		"reason":         p.Reason,
		"lines":          lines,
	})
}

// ---------- Run Now ----------

var keyPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{8,100}$`)

type runRequest struct {
	IdempotencyKey        string `json:"idempotency_key"`
	ExpectedAvailableKobo int64  `json:"expected_available_kobo"`
}

func (h *Handler) Run(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	var req runRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	if !keyPattern.MatchString(req.IdempotencyKey) {
		httpx.WriteValidation(w, map[string]string{"idempotency_key": "A valid idempotency key is required."})
		return
	}

	out, err := h.Engine.RunManual(ctx, user.ID, req.IdempotencyKey, req.ExpectedAvailableKobo)
	switch {
	case errors.Is(err, ErrNoSalaryAccount):
		httpx.WriteError(w, http.StatusConflict, "no_salary_account", "Open your salary account first.")
		return
	case errors.Is(err, ErrNothingToSplit):
		httpx.WriteError(w, http.StatusConflict, "nothing_to_split", "There's no unallocated salary to split right now.")
		return
	case errors.Is(err, ErrNoActiveRules):
		httpx.WriteError(w, http.StatusConflict, "no_active_rules", "Activate at least one split rule first.")
		return
	case errors.Is(err, ErrPreviewOutdated):
		httpx.WriteError(w, http.StatusConflict, "preview_outdated",
			"Your balance changed since you reviewed this split. Please review it again.")
		return
	case err != nil:
		internalError(w, "run split", err)
		return
	}

	status := http.StatusCreated
	if out.AlreadyExisted {
		status = http.StatusOK
	} else {
		audit.Record(ctx, h.Engine.Pool, &user.ID, "split.run_now", r)
	}
	h.writeDetail(w, r, status, out.ExecutionID)
}

// ---------- History ----------

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())

	limit := 20
	if v, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && v >= 1 && v <= 100 {
		limit = v
	}

	// First page: no time filter at all, so the app server's clock never matters.
	// Later pages: only splits older than the last one already shown.
	query := summarySelect
	args := []any{user.ID}
	// ?payment_id= finds the run(s) for one salary payment (used after an admin's sandbox pay-in).
	if v := r.URL.Query().Get("payment_id"); v != "" {
		if !httpx.IsUUID(v) {
			httpx.WriteValidation(w, map[string]string{"payment_id": "Not a valid payment id."})
			return
		}
		args = append(args, v)
		query += ` AND e.salary_payment_id = $` + strconv.Itoa(len(args))
	}
	if v := r.URL.Query().Get("before"); v != "" {
		t, err := time.Parse(time.RFC3339Nano, v)
		if err != nil {
			httpx.WriteValidation(w, map[string]string{"before": "Use the next_before value from the previous page."})
			return
		}
		args = append(args, t)
		query += ` AND e.created_at < $` + strconv.Itoa(len(args))
	}
	args = append(args, limit)
	query += ` GROUP BY e.id ORDER BY e.created_at DESC LIMIT $` + strconv.Itoa(len(args))

	rows, err := h.Engine.Pool.Query(r.Context(), query, args...)
	if err != nil {
		internalError(w, "list splits", err)
		return
	}
	defer rows.Close()

	items := []ExecutionSummary{}
	for rows.Next() {
		x, err := scanSummary(rows)
		if err != nil {
			internalError(w, "scan split", err)
			return
		}
		items = append(items, x)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "list splits", err)
		return
	}

	var next *string
	if len(items) == limit {
		s := items[len(items)-1].CreatedAt.Format(time.RFC3339Nano)
		next = &s
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "next_before": next})
}

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !httpx.IsUUID(id) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that split.")
		return
	}
	h.writeDetail(w, r, http.StatusOK, id)
}

func (h *Handler) writeDetail(w http.ResponseWriter, r *http.Request, status int, id string) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	summary, err := scanSummary(h.Engine.Pool.QueryRow(ctx, summarySelect+` AND e.id = $2 GROUP BY e.id`, user.ID, id))
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that split.")
		return
	}
	if err != nil {
		internalError(w, "get split", err)
		return
	}

	rows, err := h.Engine.Pool.Query(ctx,
		`SELECT a.id, a.rule_id, a.rule_name, a.destination_type, COALESCE(a.wallet_id, a.beneficiary_id),
		        a.destination_name, a.priority, a.method, a.rule_value, a.requested_kobo, a.allocated_kobo,
		        a.available_before_kobo, a.status, a.skip_reason, t.status, t.reference
		   FROM split_allocations a
		   LEFT JOIN transfers t ON t.allocation_id = a.id
		  WHERE a.execution_id = $1
		  ORDER BY a.priority, a.created_at`, id)
	if err != nil {
		internalError(w, "load allocations", err)
		return
	}
	defer rows.Close()

	lines := []AllocationView{}
	for rows.Next() {
		var a AllocationView
		if err := rows.Scan(&a.ID, &a.RuleID, &a.RuleName, &a.DestinationType, &a.DestinationID,
			&a.DestinationName, &a.Priority, &a.Method, &a.RuleValue, &a.RequestedKobo, &a.AllocatedKobo,
			&a.AvailableBeforeKobo, &a.Status, &a.SkipReason, &a.TransferStatus, &a.TransferReference); err != nil {
			internalError(w, "scan allocation", err)
			return
		}
		lines = append(lines, a)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "load allocations", err)
		return
	}
	httpx.WriteJSON(w, status, map[string]any{"execution": summary, "allocations": lines})
}

func internalError(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, http.StatusInternalServerError, "internal_error",
		"Something went wrong on our side. Please try again.")
}
