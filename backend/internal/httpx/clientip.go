

package httpx

import (
	"net"
	"net/http"

	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/httprate"
)

// ClientIP returns the visitor's address as decided by the ClientIP middleware.
// If that middleware didn't run, it falls back to the address the gatekeeper saw.
func ClientIP(r *http.Request) string {
	if ip := middleware.GetClientIP(r.Context()); ip != "" {
		return ip
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// ClientIPKey is the key the rate limiter counts knocks by.
func ClientIPKey(r *http.Request) (string, error) {
	return httprate.CanonicalizeIP(ClientIP(r)), nil
}