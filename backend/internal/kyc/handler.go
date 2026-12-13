package kyc

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"html"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/email"
	"paysplit/internal/httpx"
)

type Handler struct {
	Pool   *pgxpool.Pool
	Router *Router
	Mailer email.Sender
}

const maxSelfieBytes = 3 << 20 // 3 MB once decoded

type submitRequest struct {
	IDType      string `json:"id_type"`
	IDNumber    string `json:"id_number"`
	SelfieImage string `json:"selfie_image"`
}

func (h *Handler) Submit(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	if user.KYCStatus == "approved" {
		httpx.WriteError(w, http.StatusConflict, "already_verified", "Your identity is already verified.")
		return
	}
	if user.Country == nil {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "profile_incomplete",
			"Add your country and phone number before verifying your identity.")
		return
	}
	provider, err := h.Router.For(*user.Country)
	if err != nil {
		// Nigeria is supported, so no provider for it means the server's Dojah keys are missing
		// (main.go only adds Dojah when DOJAH_APP_ID and DOJAH_SECRET_KEY are both set).
		// That's our setup problem, not the user's country, so say so and leave a clear log line.
		if strings.EqualFold(*user.Country, "NG") {
			log.Printf("kyc: no provider for NG: set DOJAH_APP_ID and DOJAH_SECRET_KEY")
			httpx.WriteError(w, http.StatusServiceUnavailable, "kyc_unavailable",
				"Identity verification is temporarily unavailable. Please try again later.")
			return
		}
		httpx.WriteError(w, http.StatusUnprocessableEntity, "unsupported_country",
			"Identity verification is not available for your country yet.")
		return
	}

	var req submitRequest
	if err := httpx.DecodeJSONLimit(w, r, &req, 5<<20); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request",
			"Request body is not valid JSON, or the photo is too large.")
		return
	}
	in, errs := req.clean()
	if len(errs) > 0 {
		httpx.WriteValidation(w, errs)
		return
	}

	// Claim the slot: only one verification per user at a time.
	// A claim older than 2 minutes is treated as abandoned (for example, a crash mid-check).
	tag, err := h.Pool.Exec(ctx,
		`UPDATE users SET kyc_status = 'in_progress', updated_at = now()
		  WHERE id = $1 AND kyc_status <> 'approved'
		    AND (kyc_status <> 'in_progress' OR updated_at < now() - interval '2 minutes')`,
		user.ID)
	if err != nil {
		h.internalError(w, "claim kyc slot", err)
		return
	}
	if tag.RowsAffected() == 0 {
		httpx.WriteError(w, http.StatusConflict, "kyc_in_progress",
			"A verification is already running. Please wait a moment.")
		return
	}

	result, verifyErr := provider.Verify(ctx, in)
	if verifyErr != nil {
		log.Printf("kyc provider %s failed for user %s: %v", provider.Name(), user.ID, verifyErr)
		// Record the attempt and put the user's status back where it was: an outage is not a rejection.
		if err := h.save(ctx, user.ID, provider.Name(), in, "provider_error", nil, user.KYCStatus); err != nil {
			log.Printf("record kyc provider error: %v", err)
		}
		httpx.WriteError(w, http.StatusServiceUnavailable, "provider_unavailable",
			"We couldn't reach the verification service. Please try again in a few minutes.")
		return
	}

	newStatus := string(result.Outcome)
	if err := h.save(ctx, user.ID, provider.Name(), in, newStatus, &result, newStatus); err != nil {
		h.internalError(w, "save kyc result", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "kyc."+newStatus, r)
	h.notify(ctx, user, result)

	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"status":  newStatus,
		"reason":  nilIfEmpty(result.Reason),
		"message": messageFor(result),
	})
}

func (h *Handler) Status(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	type attempt struct {
		IDType         string    `json:"id_type"`
		IDNumberMasked string    `json:"id_number_masked"`
		Status         string    `json:"status"`
		FailureReason  *string   `json:"failure_reason"`
		CreatedAt      time.Time `json:"created_at"`
	}
	var a attempt
	var last *attempt
	err := h.Pool.QueryRow(ctx,
		`SELECT id_type, id_number_masked, status, failure_reason, created_at
		   FROM kyc_verifications WHERE user_id = $1
		  ORDER BY created_at DESC LIMIT 1`,
		user.ID,
	).Scan(&a.IDType, &a.IDNumberMasked, &a.Status, &a.FailureReason, &a.CreatedAt)
	switch {
	case err == nil:
		last = &a
	case !errors.Is(err, pgx.ErrNoRows):
		h.internalError(w, "load kyc status", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"status": user.KYCStatus, "last_attempt": last})
}

// save records one attempt and sets the user's status, all or nothing.
func (h *Handler) save(ctx context.Context, userID, provider string, in Request,
	attemptStatus string, res *Result, userStatus string) error {

	tx, err := h.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var livePassed, selfieMatched *bool
	var liveScore, confidence *float64
	var reason *string
	if res != nil {
		livePassed, liveScore = &res.LivenessPassed, &res.LivenessScore
		selfieMatched, confidence = &res.SelfieMatched, &res.MatchConfidence
		reason = nilIfEmpty(res.Reason)
	}

	_, err = tx.Exec(ctx,
		`INSERT INTO kyc_verifications
		   (user_id, provider, id_type, id_number_masked, status,
		    liveness_passed, liveness_score, selfie_matched, match_confidence, failure_reason)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		userID, provider, string(in.IDType), Mask(in.IDNumber), attemptStatus,
		livePassed, liveScore, selfieMatched, confidence, reason)
	if err != nil {
		return fmt.Errorf("insert attempt: %w", err)
	}
	_, err = tx.Exec(ctx,
		`UPDATE users SET kyc_status = $2, updated_at = now() WHERE id = $1`, userID, userStatus)
	if err != nil {
		return fmt.Errorf("update user status: %w", err)
	}
	return tx.Commit(ctx)
}

func (req submitRequest) clean() (Request, map[string]string) {
	errs := map[string]string{}

	idType := IDType(strings.ToLower(strings.TrimSpace(req.IDType)))
	if idType != BVN && idType != NIN {
		errs["id_type"] = "Choose BVN or NIN."
	}
	idNumber := strings.TrimSpace(req.IDNumber)
	if !ValidIDNumber(idNumber) {
		errs["id_number"] = "Enter your 11-digit BVN or NIN."
	}

	selfie := strings.TrimSpace(req.SelfieImage)
	if strings.HasPrefix(selfie, "data:") { // browsers send "data:image/jpeg;base64,...."
		if i := strings.Index(selfie, ","); i >= 0 {
			selfie = selfie[i+1:]
		}
	}
	raw, err := base64.StdEncoding.DecodeString(selfie)
	switch {
	case selfie == "" || err != nil || len(raw) == 0:
		errs["selfie_image"] = "Take a selfie to continue."
	case len(raw) > maxSelfieBytes:
		errs["selfie_image"] = "The photo is too large. Please retake it."
	}

	return Request{IDType: idType, IDNumber: idNumber, SelfieBase64: selfie}, errs
}

func messageFor(res Result) string {
	switch res.Reason {
	case "":
		return "Your identity has been verified."
	case ReasonLivenessFailed:
		return "We couldn't confirm a live photo. Use good lighting, face the camera and try again."
	case ReasonSelfieMismatch:
		return "Your selfie didn't match the photo on your BVN/NIN record. Try again with a clear, front-facing photo."
	case ReasonIDNotVerified:
		return "We couldn't verify that BVN/NIN with this photo. Check the number and try again."
	case ReasonInvalidSelfie:
		return "We couldn't find a face in that photo. Please retake your selfie."
	default:
		return "Verification was not successful. Please try again."
	}
}

func (h *Handler) notify(ctx context.Context, user auth.User, res Result) {
	subject := "Your PaySplit identity is verified"
	body := "<p>Hi %s,</p><p>Good news: your identity has been verified. " +
		"You can now set up your salary account and splits.</p>"
	if res.Outcome != Approved {
		subject = "Your PaySplit verification needs another try"
		body = "<p>Hi %s,</p><p>" + html.EscapeString(messageFor(res)) +
			"</p><p>You can try again from your dashboard.</p>"
	}
	err := h.Mailer.Send(ctx, email.Message{
		ToEmail: user.Email,
		ToName:  user.FirstName,
		Subject: subject,
		HTML:    fmt.Sprintf(body, html.EscapeString(user.FirstName)),
	})
	if err != nil {
		log.Printf("kyc result email failed for user %s: %v", user.ID, err)
	}
}

func (h *Handler) internalError(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, http.StatusInternalServerError, "internal_error",
		"Something went wrong on our side. Please try again.")
}

func nilIfEmpty(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
