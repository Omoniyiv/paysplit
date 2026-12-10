

package email

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"time"
)

type Message struct {
	ToEmail string
	ToName  string
	Subject string
	HTML    string
}

// Sender is the job description. Any messenger that can Send fits.
type Sender interface {
	Send(ctx context.Context, m Message) error
}

// Brevo delivers real email through Brevo's API.
type Brevo struct {
	apiKey    string
	fromEmail string
	fromName  string
	client    *http.Client
}

func NewBrevo(apiKey, fromEmail, fromName string) *Brevo {
	return &Brevo{
		apiKey:    apiKey,
		fromEmail: fromEmail,
		fromName:  fromName,
		client:    &http.Client{Timeout: 10 * time.Second},
	}
}

func (b *Brevo) Send(ctx context.Context, m Message) error {
	payload := map[string]any{
		"sender":      map[string]string{"email": b.fromEmail, "name": b.fromName},
		"to":          []map[string]string{{"email": m.ToEmail, "name": m.ToName}},
		"subject":     m.Subject,
		"htmlContent": m.HTML,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		"https://api.brevo.com/v3/smtp/email", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("api-key", b.apiKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := b.client.Do(req)
	if err != nil {
		return fmt.Errorf("brevo request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		detail, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return fmt.Errorf("brevo returned %d: %s", resp.StatusCode, detail)
	}
	return nil
}

// LogSender is the practice messenger for local development only.
// It prints the letter instead of sending it. Never use it in production.
type LogSender struct{}

func (LogSender) Send(ctx context.Context, m Message) error {
	log.Printf("[DEV EMAIL] to=%s subject=%q\n%s", m.ToEmail, m.Subject, m.HTML)
	return nil
}