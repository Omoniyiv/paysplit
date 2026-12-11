

package destinations

import (
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
)

var beneficiaryCategories = map[string]bool{
	"family": true, "personal": true, "rent": true, "utilities": true,
	"education": true, "bills": true, "other": true,
}

var nubanPattern = regexp.MustCompile(`^[0-9]{10}$`)

type Beneficiary struct {
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	Category      string    `json:"category"`
	BankCode      string    `json:"bank_code"`
	BankName      string    `json:"bank_name"`
	AccountNumber string    `json:"account_number"` // masked in lists, full in the detail view
	AccountName   *string   `json:"account_name"`
	Narration     *string   `json:"narration"`
	CreatedAt     time.Time `json:"created_at"`
}

type beneficiaryInput struct {
	Name          string  `json:"name"`
	Category      string  `json:"category"`
	BankCode      string  `json:"bank_code"`
	AccountNumber string  `json:"account_number"`
	AccountName   *string `json:"account_name"`
	Narration     *string `json:"narration"`
}

func (in *beneficiaryInput) validate() (Bank, map[string]string) {
	errs := map[string]string{}
	name, ok := cleanText(in.Name, 80)
	if !ok {
		errs["name"] = "Beneficiary name is required (up to 80 characters)."
	}
	in.Name = name

	in.Category = strings.ToLower(strings.TrimSpace(in.Category))
	if !beneficiaryCategories[in.Category] {
		errs["category"] = "Choose a category."
	}
	bank, ok := bankByCode[strings.TrimSpace(in.BankCode)]
	if !ok {
		errs["bank_code"] = "Choose a bank from the list."
	}
	in.AccountNumber = strings.TrimSpace(in.AccountNumber)
	if !nubanPattern.MatchString(in.AccountNumber) {
		errs["account_number"] = "Account number must be exactly 10 digits."
	}
	if in.AccountName, ok = optionalText(in.AccountName, 100); !ok {
		errs["account_name"] = "Account name can be up to 100 characters."
	}
	if in.Narration, ok = optionalText(in.Narration, 50); !ok {
		errs["narration"] = "Narration can be up to 50 characters."
	}
	return bank, errs
}

func maskAccount(n string) string {
	if len(n) < 4 {
		return "******"
	}
	return "******" + n[len(n)-4:]
}

const beneficiarySelect = `
SELECT id, name, category, bank_code, bank_name, account_number, account_name, narration, created_at
  FROM beneficiaries
 WHERE user_id = $1 AND archived_at IS NULL`

func scanBeneficiary(s scanner) (Beneficiary, error) {
	var b Beneficiary
	err := s.Scan(&b.ID, &b.Name, &b.Category, &b.BankCode, &b.BankName,
		&b.AccountNumber, &b.AccountName, &b.Narration, &b.CreatedAt)
	return b, err
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func (h *Handler) ListBeneficiaries(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	rows, err := h.Pool.Query(r.Context(), beneficiarySelect+` ORDER BY name`, user.ID)
	if err != nil {
		internalError(w, "list beneficiaries", err)
		return
	}
	defer rows.Close()

	list := []Beneficiary{}
	for rows.Next() {
		b, err := scanBeneficiary(rows)
		if err != nil {
			internalError(w, "scan beneficiary", err)
			return
		}
		b.AccountNumber = maskAccount(b.AccountNumber)
		list = append(list, b)
	}
	if err := rows.Err(); err != nil {
		internalError(w, "list beneficiaries", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, list)
}

func (h *Handler) GetBeneficiary(w http.ResponseWriter, r *http.Request) {
	id, ok := idParam(r)
	if !ok {
		notFound(w)
		return
	}
	h.writeBeneficiary(w, r, http.StatusOK, id)
}

func (h *Handler) writeBeneficiary(w http.ResponseWriter, r *http.Request, status int, id string) {
	user, _ := auth.UserFrom(r.Context())
	b, err := scanBeneficiary(h.Pool.QueryRow(r.Context(), beneficiarySelect+` AND id = $2`, user.ID, id))
	if errors.Is(err, pgx.ErrNoRows) {
		notFound(w)
		return
	}
	if err != nil {
		internalError(w, "get beneficiary", err)
		return
	}
	httpx.WriteJSON(w, status, b)
}

func (h *Handler) CreateBeneficiary(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	var in beneficiaryInput
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	bank, errs := in.validate()
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	var id string
	err := h.Pool.QueryRow(ctx,
		`INSERT INTO beneficiaries (user_id, name, category, bank_code, bank_name, account_number, account_name, narration)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
		user.ID, in.Name, in.Category, bank.Code, bank.Name, in.AccountNumber, in.AccountName, in.Narration,
	).Scan(&id)
	if isUniqueViolation(err) {
		httpx.WriteError(w, http.StatusConflict, "beneficiary_exists",
			"You've already saved this bank account as a beneficiary.")
		return
	}
	if err != nil {
		internalError(w, "create beneficiary", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "beneficiary.created", r)
	h.writeBeneficiary(w, r, http.StatusCreated, id)
}

func (h *Handler) UpdateBeneficiary(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	id, ok := idParam(r)
	if !ok {
		notFound(w)
		return
	}

	var in beneficiaryInput
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}
	bank, errs := in.validate()
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	tag, err := h.Pool.Exec(ctx,
		`UPDATE beneficiaries
		    SET name = $3, category = $4, bank_code = $5, bank_name = $6,
		        account_number = $7, account_name = $8, narration = $9, updated_at = now()
		  WHERE id = $1 AND user_id = $2 AND archived_at IS NULL`,
		id, user.ID, in.Name, in.Category, bank.Code, bank.Name, in.AccountNumber, in.AccountName, in.Narration)
	if isUniqueViolation(err) {
		httpx.WriteError(w, http.StatusConflict, "beneficiary_exists",
			"You've already saved this bank account as a beneficiary.")
		return
	}
	if err != nil {
		internalError(w, "update beneficiary", err)
		return
	}
	if tag.RowsAffected() == 0 {
		notFound(w)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "beneficiary.updated", r)
	h.writeBeneficiary(w, r, http.StatusOK, id)
}

func (h *Handler) DeleteBeneficiary(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)
	id, ok := idParam(r)
	if !ok {
		notFound(w)
		return
	}
	tag, err := h.Pool.Exec(ctx,
		`UPDATE beneficiaries SET archived_at = now()
		  WHERE id = $1 AND user_id = $2 AND archived_at IS NULL
		    AND NOT EXISTS (SELECT 1 FROM split_rules WHERE beneficiary_id = $1 AND archived_at IS NULL)`,
		id, user.ID)
	if err != nil {
		internalError(w, "archive beneficiary", err)
		return
	}
	if tag.RowsAffected() == 0 {
		var hasRule bool
		_ = h.Pool.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM split_rules r JOIN beneficiaries b ON b.id = r.beneficiary_id
			                 WHERE r.beneficiary_id = $1 AND b.user_id = $2 AND r.archived_at IS NULL)`,
			id, user.ID).Scan(&hasRule)
		if hasRule {
			httpx.WriteError(w, http.StatusConflict, "has_split_rule",
				"Delete this beneficiary's split rule before removing the beneficiary.")
			return
		}
		notFound(w)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "beneficiary.archived", r)
	w.WriteHeader(http.StatusNoContent)
}