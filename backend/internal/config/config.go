package config

import (
	"fmt"
	"os"
	"strconv"
)

type Config struct {
	Port             string
	DatabaseURL      string
	AppURL           string
	BrevoAPIKey      string
	EmailFrom        string
	EmailFromName    string
	TrustedProxyHops int
	DojahBaseURL   string
	DojahAppID     string
	DojahSecretKey string
}

func Load() (Config, error) {
	cfg := Config{
		Port:          getEnv("PORT", "8080"),
		DatabaseURL:   os.Getenv("DATABASE_URL"),
		AppURL:        getEnv("APP_URL", "http://localhost:5173"),
		BrevoAPIKey:   os.Getenv("BREVO_API_KEY"),
		EmailFrom:     os.Getenv("EMAIL_FROM"),
		EmailFromName: getEnv("EMAIL_FROM_NAME", "PaySplit"),
		DojahBaseURL:   getEnv("DOJAH_BASE_URL", "https://sandbox.dojah.io"),
		DojahAppID:     os.Getenv("DOJAH_APP_ID"),
		DojahSecretKey: os.Getenv("DOJAH_SECRET_KEY"),
	}
	if cfg.DatabaseURL == "" {
		return cfg, fmt.Errorf("DATABASE_URL is not set")
	}
	if cfg.BrevoAPIKey != "" && cfg.EmailFrom == "" {
		return cfg, fmt.Errorf("EMAIL_FROM must be set when BREVO_API_KEY is set")
	}

	if v := os.Getenv("TRUSTED_PROXY_HOPS"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 {
			return cfg, fmt.Errorf("TRUSTED_PROXY_HOPS must be a whole number, 0 or more")
		}
		cfg.TrustedProxyHops = n
	}

	return cfg, nil
}

func getEnv(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}