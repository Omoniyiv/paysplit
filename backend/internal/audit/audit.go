


package audit

import (
	"context"
	"log"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"paysplit/internal/httpx"
)

// Record writes one line in the audit diary. A failure is logged, not fatal:
// the user's action has already happened and should not be undone because the diary is busy.
func Record(ctx context.Context, pool *pgxpool.Pool, userID *string, action string, r *http.Request) {
	_, err := pool.Exec(ctx,
		`INSERT INTO audit_log (user_id, action, ip) VALUES ($1, $2, $3)`,
		userID, action, httpx.ClientIP(r),
	)
	if err != nil {
		log.Printf("audit log write failed (%s): %v", action, err)
	}
}