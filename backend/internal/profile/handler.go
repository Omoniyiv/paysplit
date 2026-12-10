

package profile

import (
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
)

type Handler struct {
	Pool *pgxpool.Pool
}

// Countries PaySplit can onboard today. Adding one means adding a KYC adapter for it.
var supportedCountries = map[string]bool{"NG": true}

type updateRequest struct {
	Country string `json:"country"`
	Phone   string `json:"phone"`
}

func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())

	var req updateRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "Request body is not valid JSON.")
		return
	}

	country := strings.ToUpper(strings.TrimSpace(req.Country))
	errs := map[string]string{}
	if !supportedCountries[country] {
		errs["country"] = "PaySplit currently supports Nigeria only."
	}
	phone, ok := NormalizeNigerianPhone(req.Phone)
	if !ok {
		errs["phone"] = "Enter a valid Nigerian mobile number, for example 0803 123 4567."
	}
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	_, err := h.Pool.Exec(r.Context(),
		`UPDATE users SET country = $1, phone = $2, updated_at = now() WHERE id = $3`,
		country, phone, user.ID,
	)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal_error",
			"Something went wrong on our side. Please try again.")
		return
	}

	audit.Record(r.Context(), h.Pool, &user.ID, "profile.updated", r)
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"country": country, "phone": phone})
}

// NormalizeNigerianPhone accepts 0803..., 234803..., +234 803... and returns +234XXXXXXXXXX.
func NormalizeNigerianPhone(raw string) (string, bool) {
	s := strings.Map(func(c rune) rune {
		if c == ' ' || c == '-' || c == '(' || c == ')' {
			return -1 // drop this character
		}
		return c
	}, strings.TrimSpace(raw))

	switch {
	case strings.HasPrefix(s, "+234"):
		s = s[4:]
	case strings.HasPrefix(s, "234"):
		s = s[3:]
	case strings.HasPrefix(s, "0"):
		s = s[1:]
	}

	if len(s) != 10 {
		return "", false
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return "", false
		}
	}
	if s[0] != '7' && s[0] != '8' && s[0] != '9' {
		return "", false
	}
	return "+234" + s, true
}