

package kyc

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type Dojah struct {
	baseURL string
	appID   string
	secret  string
	client  *http.Client
}

func NewDojah(baseURL, appID, secret string) *Dojah {
	return &Dojah{
		baseURL: strings.TrimRight(baseURL, "/"),
		appID:   appID,
		secret:  secret,
		client:  &http.Client{Timeout: 20 * time.Second},
	}
}

func (d *Dojah) Name() string { return "dojah" }

func (d *Dojah) Verify(ctx context.Context, req Request) (Result, error) {
	var res Result

	// Step 1: is this a live person in front of the camera?
	var live struct {
		Entity struct {
			Liveness struct {
				Check       bool    `json:"liveness_check"`
				Probability float64 `json:"liveness_probability"`
			} `json:"liveness"`
		} `json:"entity"`
	}
	status, err := d.post(ctx, "/api/v1/ml/liveness", map[string]string{"image": req.SelfieBase64}, &live)
	if err != nil {
		return res, err
	}
	if status >= 300 { // Dojah could not read a face in the photo
		res.Outcome, res.Reason = Rejected, ReasonInvalidSelfie
		return res, nil
	}
	res.LivenessPassed = live.Entity.Liveness.Check
	res.LivenessScore = live.Entity.Liveness.Probability
	if !res.LivenessPassed {
		res.Outcome, res.Reason = Rejected, ReasonLivenessFailed
		return res, nil
	}

	// Step 2: does the face match the photo on the BVN/NIN record?
	var match struct {
		Entity struct {
			Selfie struct {
				Confidence float64 `json:"confidence_value"`
				Match      bool    `json:"match"`
			} `json:"selfie_verification"`
		} `json:"entity"`
	}
	path := "/api/v1/kyc/bvn/verify"
	if req.IDType == NIN {
		path = "/api/v1/kyc/nin/verify"
	}
	body := map[string]string{string(req.IDType): req.IDNumber, "selfie_image": req.SelfieBase64}
	status, err = d.post(ctx, path, body, &match)
	if err != nil {
		return res, err
	}
	if status >= 300 { // unknown number, or Dojah refused this ID with this photo
		res.Outcome, res.Reason = Rejected, ReasonIDNotVerified
		return res, nil
	}
	res.SelfieMatched = match.Entity.Selfie.Match
	res.MatchConfidence = match.Entity.Selfie.Confidence
	if !res.SelfieMatched {
		res.Outcome, res.Reason = Rejected, ReasonSelfieMismatch
		return res, nil
	}

	res.Outcome = Approved
	return res, nil
}

// post sends one request. It returns (status, nil) for answers we can interpret
// (2xx, 400, 404) and ErrProviderUnavailable for everything else.
func (d *Dojah) post(ctx context.Context, path string, body any, out any) (int, error) {
	buf, err := json.Marshal(body)
	if err != nil {
		return 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, d.baseURL+path, bytes.NewReader(buf))
	if err != nil {
		return 0, err
	}
	req.Header.Set("AppId", d.appID)
	req.Header.Set("Authorization", d.secret)
	req.Header.Set("Content-Type", "application/json")

	resp, err := d.client.Do(req)
	if err != nil {
		return 0, fmt.Errorf("%w: %s: %v", ErrProviderUnavailable, path, err)
	}
	defer resp.Body.Close()

	switch {
	case resp.StatusCode >= 200 && resp.StatusCode < 300:
		if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
			return resp.StatusCode, fmt.Errorf("%w: %s: unreadable response: %v", ErrProviderUnavailable, path, err)
		}
		return resp.StatusCode, nil
	case resp.StatusCode == http.StatusBadRequest || resp.StatusCode == http.StatusNotFound:
		return resp.StatusCode, nil
	default: // 401/402 (our keys or wallet), 429 (too fast), 5xx (Dojah broken)
		detail, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return resp.StatusCode, fmt.Errorf("%w: %s returned %d: %s",
			ErrProviderUnavailable, path, resp.StatusCode, detail)
	}
}