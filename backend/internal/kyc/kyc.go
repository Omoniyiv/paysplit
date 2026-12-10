

package kyc

import (
	"context"
	"errors"
	"strings"
)

type IDType string

const (
	BVN IDType = "bvn"
	NIN IDType = "nin"
)

// Request is what PaySplit asks any provider to check.
type Request struct {
	IDType       IDType
	IDNumber     string
	SelfieBase64 string
}

type Outcome string

const (
	Approved Outcome = "approved"
	Rejected Outcome = "rejected"
)

// Reasons for rejection, in PaySplit's own words (never a provider's).
const (
	ReasonInvalidSelfie  = "invalid_selfie"
	ReasonLivenessFailed = "liveness_failed"
	ReasonSelfieMismatch = "selfie_mismatch"
	ReasonIDNotVerified  = "id_not_verified"
)

// Result is one normalized answer, whichever provider gave it.
type Result struct {
	Outcome         Outcome
	Reason          string
	LivenessPassed  bool
	LivenessScore   float64
	SelfieMatched   bool
	MatchConfidence float64
}

// Provider is the job description every KYC adapter must fit.
type Provider interface {
	Name() string
	Verify(ctx context.Context, req Request) (Result, error)
}

var (
	ErrUnsupportedCountry = errors.New("kyc: no verification provider for this country")
	// ErrProviderUnavailable means "we could not get an answer" (network, outage, our keys).
	// It is never the user's fault, so it must never count as a rejection.
	ErrProviderUnavailable = errors.New("kyc: verification provider unavailable")
)

// Router picks the right provider for a country.
type Router struct {
	providers map[string]Provider
}

func NewRouter(providers map[string]Provider) *Router {
	return &Router{providers: providers}
}

func (r *Router) For(country string) (Provider, error) {
	p, ok := r.providers[strings.ToUpper(country)]
	if !ok {
		return nil, ErrUnsupportedCountry
	}
	return p, nil
}

// ValidIDNumber: BVN and NIN are both exactly 11 digits.
func ValidIDNumber(s string) bool {
	if len(s) != 11 {
		return false
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

// Mask keeps the first 3 and last 3 digits: 22222222222 becomes 222*****222.
func Mask(id string) string {
	if len(id) <= 6 {
		return strings.Repeat("*", len(id))
	}
	return id[:3] + strings.Repeat("*", len(id)-6) + id[len(id)-3:]
}