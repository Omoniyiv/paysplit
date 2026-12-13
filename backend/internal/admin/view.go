package admin

import (
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
)

// ViewAs is the admin's read-only window into one user's account (Figma: Manage Users → a user).
// Routes under /api/admin/users/{userID}/view/... reuse the user's own READ routes (activity, rules,
// wallets, beneficiaries, salary account, photo). This middleware swaps the "who is asking" slip for the
// chosen user, so those handlers show that user's data, exactly as the user sees it.
//
// Safety:
//   - it sits behind RequireUser + RequireAdmin, so only an admin gets here;
//   - it refuses anything except GET/HEAD, so nothing can be changed through it, even by mistake;
//   - only accounts with role "user" can be viewed (not other admins).
func (h *Handler) ViewAs(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			httpx.WriteError(w, http.StatusMethodNotAllowed, "read_only", "Admins can view a user's data, not change it.")
			return
		}
		u, err := h.loadUser(r, chi.URLParam(r, "userID"))
		if err != nil {
			writeUserLookupError(w, err)
			return
		}
		next.ServeHTTP(w, r.WithContext(auth.WithUser(r.Context(), u)))
	})
}

// ActAs is like ViewAs but for ONE change that Figma gives the admin: deleting a user's beneficiary
// (Manage Users → Beneficiary tab → bin icon). It is mounted only on that DELETE route, and the admin's own
// id is written to the audit log, so it's always clear that an admin did it.
func (h *Handler) ActAs(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		actor, _ := auth.UserFrom(r.Context()) // the admin, before the slip is swapped
		u, err := h.loadUser(r, chi.URLParam(r, "userID"))
		if err != nil {
			writeUserLookupError(w, err)
			return
		}
		audit.Record(r.Context(), h.Pool, &actor.ID, "admin."+r.Method+":"+r.URL.Path, r)
		next.ServeHTTP(w, r.WithContext(auth.WithUser(r.Context(), u)))
	})
}

var errNoSuchUser = errors.New("no such user")

func (h *Handler) loadUser(r *http.Request, id string) (auth.User, error) {
	var u auth.User
	if !httpx.IsUUID(id) {
		return u, errNoSuchUser
	}
	err := h.Pool.QueryRow(r.Context(),
		`SELECT u.id, u.first_name, u.last_name, u.email, u.country, u.phone, u.kyc_status, u.role,
		        (SELECT (extract(epoch FROM p.updated_at) * 1000)::bigint FROM user_photos p WHERE p.user_id = u.id)
		   FROM users u WHERE u.id = $1 AND u.role = 'user'`, id,
	).Scan(&u.ID, &u.FirstName, &u.LastName, &u.Email, &u.Country, &u.Phone, &u.KYCStatus, &u.Role, &u.PhotoVersion)
	if errors.Is(err, pgx.ErrNoRows) {
		return u, errNoSuchUser
	}
	return u, err
}

func writeUserLookupError(w http.ResponseWriter, err error) {
	if errors.Is(err, errNoSuchUser) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that user.")
		return
	}
	internalError(w, "load user", err)
}

// ---------- One user's header, cards and "Profile & Verification" tab ----------

type kycCheck struct {
	Provider       string    `json:"provider"`
	IDType         string    `json:"id_type"`
	IDNumberMasked string    `json:"id_number_masked"`
	Status         string    `json:"status"`
	LivenessPassed *bool     `json:"liveness_passed"`
	SelfieMatched  *bool     `json:"selfie_matched"`
	CreatedAt      time.Time `json:"created_at"`
}

type bankNumber struct {
	BankName      string `json:"bank_name"`
	AccountNumber string `json:"account_number"`
}

type userDetail struct {
	ID                 string       `json:"id"`
	FirstName          string       `json:"first_name"`
	LastName           string       `json:"last_name"`
	Email              string       `json:"email"`
	Country            *string      `json:"country"`
	PhoneMasked        *string      `json:"phone_masked"`
	KYCStatus          string       `json:"kyc_status"`
	JoinedAt           time.Time    `json:"joined_at"`
	PhotoVersion       *int64       `json:"photo_version"`
	Employer           *string      `json:"employer"`
	ExpectedSalaryKobo *int64       `json:"expected_salary_kobo"`
	ExpectedSalaryDay  *int16       `json:"expected_salary_day"`
	Wallets            int64        `json:"wallets"`
	WalletBalanceKobo  int64        `json:"wallet_balance_kobo"`
	Beneficiaries      int64        `json:"beneficiaries"`
	BeneficiaryCats    int64        `json:"beneficiary_categories"`
	ActiveRules        int64        `json:"active_rules"`
	AccountName        *string      `json:"account_name"`
	BankAccounts       []bankNumber `json:"bank_accounts"`
	KYC                []kycCheck   `json:"kyc"`
}

// maskPhone: "+2348031231928" → "+234 803 ••• 1928" (enough to recognise it, not enough to call it).
func maskPhone(p *string) *string {
	if p == nil || len(*p) < 11 {
		return p
	}
	s := *p
	m := s[:4] + " " + s[4:7] + " ••• " + s[len(s)-4:]
	return &m
}

// UserDetail: GET /api/admin/users/{userID}
func (h *Handler) UserDetail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "userID")
	if _, err := h.loadUser(r, id); err != nil {
		writeUserLookupError(w, err)
		return
	}

	var d userDetail
	var phone *string
	err := h.Pool.QueryRow(ctx, `
		SELECT u.id, u.first_name, u.last_name, u.email, u.country, u.phone, u.kyc_status, u.created_at,
		       (SELECT (extract(epoch FROM p.updated_at) * 1000)::bigint FROM user_photos p WHERE p.user_id = u.id),
		       u.employer, u.expected_salary_kobo, u.expected_salary_day,
		       (SELECT COUNT(*) FROM wallets w WHERE w.user_id = u.id AND w.archived_at IS NULL),
		       (SELECT COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount_kobo ELSE -e.amount_kobo END), 0)::bigint
		          FROM wallets w JOIN ledger_entries e ON e.account_id = w.ledger_account_id
		         WHERE w.user_id = u.id AND w.archived_at IS NULL),
		       (SELECT COUNT(*) FROM beneficiaries b WHERE b.user_id = u.id AND b.archived_at IS NULL),
		       (SELECT COUNT(DISTINCT b.category) FROM beneficiaries b WHERE b.user_id = u.id AND b.archived_at IS NULL),
		       (SELECT COUNT(*) FROM split_rules s WHERE s.user_id = u.id AND s.status = 'active' AND s.archived_at IS NULL),
		       (SELECT sa.account_name FROM salary_accounts sa WHERE sa.user_id = u.id)
		  FROM users u WHERE u.id = $1`, id,
	).Scan(&d.ID, &d.FirstName, &d.LastName, &d.Email, &d.Country, &phone, &d.KYCStatus, &d.JoinedAt,
		&d.PhotoVersion, &d.Employer, &d.ExpectedSalaryKobo, &d.ExpectedSalaryDay,
		&d.Wallets, &d.WalletBalanceKobo, &d.Beneficiaries, &d.BeneficiaryCats, &d.ActiveRules, &d.AccountName)
	if err != nil {
		internalError(w, "user detail", err)
		return
	}
	d.PhoneMasked = maskPhone(phone)

	d.BankAccounts = []bankNumber{}
	rows, err := h.Pool.Query(ctx, `
		SELECT n.bank_name, n.account_number FROM salary_account_numbers n
		  JOIN salary_accounts sa ON sa.id = n.salary_account_id
		 WHERE sa.user_id = $1 ORDER BY n.bank_name`, id)
	if err != nil {
		internalError(w, "user detail accounts", err)
		return
	}
	for rows.Next() {
		var b bankNumber
		if err := rows.Scan(&b.BankName, &b.AccountNumber); err != nil {
			rows.Close()
			internalError(w, "user detail accounts", err)
			return
		}
		d.BankAccounts = append(d.BankAccounts, b)
	}
	rows.Close()

	d.KYC = []kycCheck{}
	rows, err = h.Pool.Query(ctx, `
		SELECT provider, id_type, id_number_masked, status, liveness_passed, selfie_matched, created_at
		  FROM kyc_verifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5`, id)
	if err != nil {
		internalError(w, "user detail kyc", err)
		return
	}
	for rows.Next() {
		var k kycCheck
		if err := rows.Scan(&k.Provider, &k.IDType, &k.IDNumberMasked, &k.Status, &k.LivenessPassed, &k.SelfieMatched, &k.CreatedAt); err != nil {
			rows.Close()
			internalError(w, "user detail kyc", err)
			return
		}
		d.KYC = append(d.KYC, k)
	}
	rows.Close()

	viewer, _ := auth.UserFrom(ctx) // the admin (this route is not behind ViewAs)
	audit.Record(ctx, h.Pool, &viewer.ID, "admin.viewed_user:"+id, r)
	httpx.WriteJSON(w, http.StatusOK, d)
}
