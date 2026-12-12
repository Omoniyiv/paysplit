package rules

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
)

type Handler struct {
	Pool     *pgxpool.Pool
	Timezone string // months for "allocated this month" are counted in local time
}

type Rule struct {
	ID                  string    `json:"id"`
	Name                string    `json:"name"`
	DestinationType     string    `json:"destination_type"`
	DestinationID       string    `json:"destination_id"`
	DestinationName     string    `json:"destination_name"`
	DestinationCategory string    `json:"destination_category"`
	Method              string    `json:"method"`
	AmountKobo          *int64    `json:"amount_kobo"`
	PercentageBps       *int32    `json:"percentage_bps"`
	Priority            int16     `json:"priority"`
	Status              string    `json:"status"`
	CreatedAt           time.Time `json:"created_at"`
	ConditionType       string    `json:"condition_type"`
	ConditionMinKobo    *int64    `json:"condition_min_kobo"`
	ConditionSender     *string   `json:"condition_sender"`
	ExecutionMode       string    `json:"execution_mode"`
	MonthlyTargetKobo   *int64    `json:"monthly_target_kobo"`
	// Only filled in by List: money this rule moved since the 1st of this month.
	AllocatedThisMonth *int64 `json:"allocated_this_month_kobo,omitempty"`
}

// Every rule read goes through here: this user's rules only, with the destination's name.
const ruleSelect = `
SELECT r.id, r.name,
       CASE WHEN r.wallet_id IS NOT NULL THEN 'wallet' ELSE 'beneficiary' END,
       COALESCE(r.wallet_id, r.beneficiary_id),
       COALESCE(w.name, b.name), COALESCE(w.category, b.category),
       r.method, r.amount_kobo, r.percentage_bps, r.priority, r.status, r.created_at,
       r.condition_type, r.condition_min_kobo, r.condition_sender, r.execution_mode, r.monthly_target_kobo
  FROM split_rules r
  LEFT JOIN wallets w       ON w.id = r.wallet_id
  LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id
 WHERE r.user_id = $1 AND r.archived_at IS NULL`

type scanner interface{ Scan(dest ...any) error }

func scanRule(s scanner) (Rule, error) {
	var r Rule
	err := s.Scan(&r.ID, &r.Name, &r.DestinationType, &r.DestinationID, &r.DestinationName,
		&r.DestinationCategory, &r.Method, &r.AmountKobo, &r.PercentageBps, &r.Priority, &r.Status, &r.CreatedAt,
		&r.ConditionType, &r.ConditionMinKobo, &r.ConditionSender, &r.ExecutionMode, &r.MonthlyTargetKobo)
	return r, err
}

// ---------- Input ----------

type valueInput struct {
	Name          string `json:"name"`
	Method        string `json:"method"`
	AmountKobo    *int64 `json:"amount_kobo"`
	PercentageBps *int32 `json:"percentage_bps"`
	Priority      int    `json:"priority"`

	// Figma "Create Split Rule": when the rule applies, and how often.
	ConditionType     string  `json:"condition_type"` // any | min_amount | sender
	ConditionMinKobo  *int64  `json:"condition_min_kobo"`
	ConditionSender   *string `json:"condition_sender"`
	ExecutionMode     string  `json:"execution_mode"` // per_inflow | monthly_target
	MonthlyTargetKobo *int64  `json:"monthly_target_kobo"`
}

func (in *valueInput) validate(errs map[string]string) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 60 {
		errs["name"] = "Rule name is required (up to 60 characters)."
	}
	in.Method = strings.ToLower(strings.TrimSpace(in.Method))
	switch in.Method {
	case "fixed":
		in.PercentageBps = nil
		if in.AmountKobo == nil || *in.AmountKobo <= 0 {
			errs["amount_kobo"] = "Enter an amount greater than zero."
		}
	case "percentage":
		in.AmountKobo = nil
		if in.PercentageBps == nil || *in.PercentageBps < 1 || *in.PercentageBps > 10000 {
			errs["percentage_bps"] = "Enter a percentage between 0.01% and 100%."
		}
	default:
		errs["method"] = "Choose fixed amount or percentage."
	}
	if in.Priority < 1 || in.Priority > 10 {
		errs["priority"] = "Priority must be between 1 (first) and 10 (last)."
	}

	// Each choice keeps exactly the value it needs; anything else is cleared (the database checks this too).
	in.ConditionType = strings.ToLower(strings.TrimSpace(in.ConditionType))
	switch in.ConditionType {
	case "", "any":
		in.ConditionType, in.ConditionMinKobo, in.ConditionSender = "any", nil, nil
	case "min_amount":
		in.ConditionSender = nil
		if in.ConditionMinKobo == nil || *in.ConditionMinKobo <= 0 {
			errs["condition_min_kobo"] = "Enter the minimum inflow amount."
		}
	case "sender":
		in.ConditionMinKobo = nil
		name := ""
		if in.ConditionSender != nil {
			name = strings.TrimSpace(*in.ConditionSender)
		}
		if utf8.RuneCountInString(name) < 2 || utf8.RuneCountInString(name) > 100 {
			errs["condition_sender"] = "Enter the sender's name as it appears on their bank account."
		}
		in.ConditionSender = &name
	default:
		errs["condition_type"] = "Choose when this rule should apply."
	}

	in.ExecutionMode = strings.ToLower(strings.TrimSpace(in.ExecutionMode))
	switch in.ExecutionMode {
	case "", "per_inflow":
		in.ExecutionMode, in.MonthlyTargetKobo = "per_inflow", nil
	case "monthly_target":
		if in.MonthlyTargetKobo == nil || *in.MonthlyTargetKobo <= 0 {
			errs["monthly_target_kobo"] = "Enter the monthly allocation amount."
		}
	default:
		errs["execution_mode"] = "Choose how this rule runs."
	}
}

type createInput struct {
	valueInput
	DestinationType string `json:"destination_type"`
	DestinationID   string `json:"destination_id"`
}

func (in *createInput) validate() map[string]string {
	errs := map[string]string{}
	in.valueInput.validate(errs)
	in.DestinationType = strings.ToLower(strings.TrimSpace(in.DestinationType))
	if in.DestinationType != "wallet" && in.DestinationType != "beneficiary" {
		errs["destination_type"] = "Choose a wallet or a beneficiary."
	}
	if !httpx.IsUUID(in.DestinationID) {
		errs["destination_id"] = "Choose a destination."
	}
	return errs
}

// FormatBps shows basis points as a percentage: 1250 becomes "12.50%".
func FormatBps(bps int64) string {
	return fmt.Sprintf("%d.%02d%%", bps/100, bps%100)
}

// ---------- Read ----------

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	query := ruleSelect
	args := []any{user.ID}
	if status := r.URL.Query().Get("status"); status != "" {
		query += ` AND r.status = $2`
		args = append(args, status)
	}
	rows, err := h.Pool.Query(r.Context(), query+` ORDER BY r.priority, r.created_at`, args...)
	if err != nil {
		internalError(w, "list rules", err)
		return
	}
	defer rows.Close()

	list := []Rule{}
	for rows.Next() {
		rule, err := scanRule(rows)
		if err != nil {
			internalError(w, "scan rule", err)
			return
		}
		list = append(list, rule)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "list rules", err)
		return
	}

	// One extra query for all rules at once: how much each rule moved this month.
	// Wallet moves are "successful"; bank transfers count while "pending" and stay if they succeed
	// (a failed transfer's allocation is set back to 0, so it drops out by itself).
	totals := map[string]int64{}
	trows, err := h.Pool.Query(r.Context(), `
		SELECT a.rule_id::text, COALESCE(SUM(a.allocated_kobo), 0)::bigint
		  FROM split_allocations a
		  JOIN split_executions e ON e.id = a.execution_id
		 WHERE e.user_id = $1
		   AND a.status IN ('successful', 'pending')
		   AND a.created_at >= (date_trunc('month', now() AT TIME ZONE $2) AT TIME ZONE $2)
		 GROUP BY a.rule_id`, user.ID, h.tz())
	if err != nil {
		internalError(w, "rule month totals", err)
		return
	}
	for trows.Next() {
		var id string
		var sum int64
		if err := trows.Scan(&id, &sum); err != nil {
			trows.Close()
			internalError(w, "scan rule month totals", err)
			return
		}
		totals[id] = sum
	}
	trows.Close()
	for i := range list {
		v := totals[list[i].ID]
		list[i].AllocatedThisMonth = &v
	}
	httpx.WriteJSON(w, http.StatusOK, list)
}

func (h *Handler) tz() string {
	if h.Timezone == "" {
		return "UTC"
	}
	return h.Timezone
}

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !httpx.IsUUID(id) {
		notFound(w)
		return
	}
	h.writeRule(w, r, http.StatusOK, id)
}

func (h *Handler) writeRule(w http.ResponseWriter, r *http.Request, status int, id string) {
	user, _ := auth.UserFrom(r.Context())
	rule, err := scanRule(h.Pool.QueryRow(r.Context(), ruleSelect+` AND r.id = $2`, user.ID, id))
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w)
		return
	}
	if err != nil {
		internalError(w, "get rule", err)
		return
	}
	httpx.WriteJSON(w, status, rule)
}

// ---------- Create (always a draft) ----------

func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	var in createInput
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	if errs := in.validate(); len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	// The destination must be this user's, and not removed.
	table := "wallets"
	if in.DestinationType == "beneficiary" {
		table = "beneficiaries"
	}
	var owned bool
	if err := h.Pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM `+table+` WHERE id = $1 AND user_id = $2 AND archived_at IS NULL)`,
		in.DestinationID, user.ID).Scan(&owned); err != nil {
		internalError(w, "check destination", err)
		return
	}
	if !owned {
		httpx.WriteValidation(w, map[string]string{"destination_id": "Choose one of your wallets or beneficiaries."})
		return
	}

	var walletID, beneficiaryID *string
	if in.DestinationType == "wallet" {
		walletID = &in.DestinationID
	} else {
		beneficiaryID = &in.DestinationID
	}

	var id string
	err := h.Pool.QueryRow(ctx,
		`INSERT INTO split_rules (user_id, name, wallet_id, beneficiary_id, method, amount_kobo, percentage_bps, priority,
		                          condition_type, condition_min_kobo, condition_sender, execution_mode, monthly_target_kobo)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
		user.ID, in.Name, walletID, beneficiaryID, in.Method, in.AmountKobo, in.PercentageBps, in.Priority,
		in.ConditionType, in.ConditionMinKobo, in.ConditionSender, in.ExecutionMode, in.MonthlyTargetKobo,
	).Scan(&id)
	if isUniqueViolation(err) {
		httpx.WriteError(w, http.StatusConflict, "rule_exists",
			"This destination already has a split rule. Reconfigure that rule instead.")
		return
	}
	if err != nil {
		internalError(w, "create rule", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "rule.created", r)
	h.writeRule(w, r, http.StatusCreated, id)
}

// ---------- Reconfigure ----------

func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	id := chi.URLParam(r, "id")
	if !httpx.IsUUID(id) {
		notFound(w)
		return
	}

	var in valueInput
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	errs := map[string]string{}
	in.validate(errs)
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	tx, status, ok := h.lockRule(w, r, user.ID, id)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)

	if status == "active" && in.Method == "percentage" {
		if !h.percentagesFit(w, ctx, tx, user.ID, id, int64(*in.PercentageBps)) {
			return
		}
	}
	if _, err := tx.Exec(ctx,
		`UPDATE split_rules SET name = $2, method = $3, amount_kobo = $4, percentage_bps = $5,
		        priority = $6, condition_type = $7, condition_min_kobo = $8, condition_sender = $9,
		        execution_mode = $10, monthly_target_kobo = $11, updated_at = now()
		  WHERE id = $1`,
		id, in.Name, in.Method, in.AmountKobo, in.PercentageBps, in.Priority,
		in.ConditionType, in.ConditionMinKobo, in.ConditionSender, in.ExecutionMode, in.MonthlyTargetKobo); err != nil {
		internalError(w, "update rule", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		internalError(w, "commit update rule", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "rule.updated", r)
	h.writeRule(w, r, http.StatusOK, id)
}

// ---------- Activate / resume (KYC required at the route) ----------

func (h *Handler) Activate(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	id := chi.URLParam(r, "id")
	if !httpx.IsUUID(id) {
		notFound(w)
		return
	}

	tx, status, ok := h.lockRule(w, r, user.ID, id)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)

	if status != "active" {
		var method string
		var bps *int32
		if err := tx.QueryRow(ctx,
			`SELECT method, percentage_bps FROM split_rules WHERE id = $1`, id).Scan(&method, &bps); err != nil {
			internalError(w, "load rule value", err)
			return
		}
		if method == "percentage" && !h.percentagesFit(w, ctx, tx, user.ID, id, int64(*bps)) {
			return
		}
		if _, err := tx.Exec(ctx,
			`UPDATE split_rules SET status = 'active', updated_at = now() WHERE id = $1`, id); err != nil {
			internalError(w, "activate rule", err)
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		internalError(w, "commit activate rule", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "rule.activated", r)
	h.writeRule(w, r, http.StatusOK, id)
}

func (h *Handler) Pause(w http.ResponseWriter, r *http.Request) {
	h.setSimpleStatus(w, r, "paused", "rule.paused")
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	id := chi.URLParam(r, "id")
	if !httpx.IsUUID(id) {
		notFound(w)
		return
	}
	tag, err := h.Pool.Exec(ctx,
		`UPDATE split_rules SET archived_at = now(), updated_at = now()
		  WHERE id = $1 AND user_id = $2 AND archived_at IS NULL`, id, user.ID)
	if err != nil {
		internalError(w, "archive rule", err)
		return
	}
	if tag.RowsAffected() == 0 {
		notFound(w)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "rule.archived", r)
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) setSimpleStatus(w http.ResponseWriter, r *http.Request, status, action string) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	id := chi.URLParam(r, "id")
	if !httpx.IsUUID(id) {
		notFound(w)
		return
	}
	tag, err := h.Pool.Exec(ctx,
		`UPDATE split_rules SET status = $3, updated_at = now()
		  WHERE id = $1 AND user_id = $2 AND archived_at IS NULL`, id, user.ID, status)
	if err != nil {
		internalError(w, "set rule status", err)
		return
	}
	if tag.RowsAffected() == 0 {
		notFound(w)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, action, r)
	h.writeRule(w, r, http.StatusOK, id)
}

// ---------- Helpers ----------

// lockRule starts a transaction, holds the user's row (so two rule changes can't race on the
// 100% check), and holds the rule. On failure it has already written the answer.
func (h *Handler) lockRule(w http.ResponseWriter, r *http.Request, userID, id string) (pgx.Tx, string, bool) {
	ctx := r.Context()
	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		internalError(w, "begin rule change", err)
		return nil, "", false
	}
	if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, userID); err != nil {
		tx.Rollback(ctx)
		internalError(w, "lock user", err)
		return nil, "", false
	}
	var status string
	err = tx.QueryRow(ctx,
		`SELECT status FROM split_rules WHERE id = $1 AND user_id = $2 AND archived_at IS NULL FOR UPDATE`,
		id, userID).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		tx.Rollback(ctx)
		notFound(w)
		return nil, "", false
	}
	if err != nil {
		tx.Rollback(ctx)
		internalError(w, "load rule", err)
		return nil, "", false
	}
	return tx, status, true
}

// percentagesFit checks the user's active percentage rules (other than this one) plus this one stay within 100%.
func (h *Handler) percentagesFit(w http.ResponseWriter, ctx context.Context, tx pgx.Tx, userID, ruleID string, adding int64) bool {
	var others int64
	if err := tx.QueryRow(ctx,
		`SELECT COALESCE(SUM(percentage_bps), 0) FROM split_rules
		  WHERE user_id = $1 AND id <> $2 AND status = 'active' AND method = 'percentage' AND archived_at IS NULL`,
		userID, ruleID).Scan(&others); err != nil {
		internalError(w, "sum percentages", err)
		return false
	}
	if others+adding > 10000 {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "over_allocated", fmt.Sprintf(
			"Your active percentage rules would total %s, which is more than 100%%. Lower a percentage or pause another rule.",
			FormatBps(others+adding)))
		return false
	}
	return true
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func notFound(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that rule.")
}

func internalError(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, http.StatusInternalServerError, "internal_error",
		"Something went wrong on our side. Please try again.")
}
