package profile

import (
	"bytes"
	"errors"
	"image"
	_ "image/jpeg" // teach image.DecodeConfig to read JPEG
	_ "image/png"  // and PNG
	"io"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"paysplit/internal/audit"
	"paysplit/internal/auth"
	"paysplit/internal/httpx"
)

// The browser shrinks the photo to 256x256 JPEG (about 20 KB) before sending it.
// These limits only stop someone sending something huge on purpose.
const (
	maxPhotoBytes = 300 * 1024
	maxPhotoSide  = 2048
)

// UploadPhoto stores the request body (the picture itself, not JSON) as the user's photo.
func (h *Handler) UploadPhoto(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFrom(ctx)

	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPhotoBytes+1))
	if err != nil || len(data) > maxPhotoBytes {
		httpx.WriteValidation(w, map[string]string{"photo": "The photo is too large. Choose one under 300 KB."})
		return
	}
	// Never trust the Content-Type the browser sends: look at the bytes themselves,
	// and make sure they really decode as a picture of a sensible size.
	kind := http.DetectContentType(data)
	cfg, _, decodeErr := image.DecodeConfig(bytes.NewReader(data))
	if (kind != "image/jpeg" && kind != "image/png") || decodeErr != nil ||
		cfg.Width < 1 || cfg.Height < 1 || cfg.Width > maxPhotoSide || cfg.Height > maxPhotoSide {
		httpx.WriteValidation(w, map[string]string{"photo": "Choose a JPG or PNG picture."})
		return
	}

	var updated time.Time
	if err := h.Pool.QueryRow(ctx,
		`INSERT INTO user_photos (user_id, content_type, data) VALUES ($1, $2, $3)
		 ON CONFLICT (user_id) DO UPDATE SET content_type = EXCLUDED.content_type, data = EXCLUDED.data, updated_at = now()
		 RETURNING updated_at`,
		user.ID, kind, data).Scan(&updated); err != nil {
		internalError(w, "save photo", err)
		return
	}
	audit.Record(ctx, h.Pool, &user.ID, "profile.photo_updated", r)
	httpx.WriteJSON(w, http.StatusOK, map[string]int64{"photo_version": updated.UnixMilli()})
}

// Photo sends the signed-in user's own photo. The page adds ?v=<version> to the address,
// so the browser may keep it for a long time and still fetches a new one after a change.
func (h *Handler) Photo(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	var kind string
	var data []byte
	err := h.Pool.QueryRow(r.Context(),
		`SELECT content_type, data FROM user_photos WHERE user_id = $1`, user.ID).Scan(&kind, &data)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "No photo yet.")
		return
	}
	if err != nil {
		internalError(w, "load photo", err)
		return
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	_, _ = w.Write(data)
}

func (h *Handler) DeletePhoto(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFrom(r.Context())
	if _, err := h.Pool.Exec(r.Context(), `DELETE FROM user_photos WHERE user_id = $1`, user.ID); err != nil {
		internalError(w, "delete photo", err)
		return
	}
	audit.Record(r.Context(), h.Pool, &user.ID, "profile.photo_removed", r)
	w.WriteHeader(http.StatusNoContent)
}
