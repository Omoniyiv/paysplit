

package destinations

import (
	"log"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/httpx"
)

type Handler struct {
	Pool *pgxpool.Pool
}

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// idParam reads {id} from the address and checks it looks like a real id.
func idParam(r *http.Request) (string, bool) {
	id := chi.URLParam(r, "id")
	return id, uuidPattern.MatchString(id)
}

// cleanText trims spaces and checks the text is present and not too long.
func cleanText(s string, max int) (string, bool) {
	s = strings.TrimSpace(s)
	return s, s != "" && utf8.RuneCountInString(s) <= max
}

// optionalText trims; empty becomes nil. ok is false only when it's too long.
func optionalText(s *string, max int) (*string, bool) {
	if s == nil {
		return nil, true
	}
	t := strings.TrimSpace(*s)
	if t == "" {
		return nil, true
	}
	return &t, utf8.RuneCountInString(t) <= max
}

func notFound(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusNotFound, "not_found", "We couldn't find that item.")
}

func internalError(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, http.StatusInternalServerError, "internal_error",
		"Something went wrong on our side. Please try again.")
}