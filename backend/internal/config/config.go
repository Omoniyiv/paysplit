package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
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
	MonnifyBaseURL      string
	MonnifyAPIKey       string
	MonnifySecretKey    string
	MonnifyContractCode string
	AppTimezone         string
	AllowSimulatedPayins bool
	MonnifyWalletAccountNumber string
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
		MonnifyBaseURL:      getEnv("MONNIFY_BASE_URL", "https://api.monnify.com"),
		MonnifyAPIKey:       os.Getenv("MONNIFY_API_KEY"),
		MonnifySecretKey:    os.Getenv("MONNIFY_SECRET_KEY"),
		MonnifyContractCode: os.Getenv("MONNIFY_CONTRACT_CODE"),
		AppTimezone:         getEnv("APP_TIMEZONE", "UTC"),
		AllowSimulatedPayins: os.Getenv("ALLOW_SIMULATED_PAYINS") == "true",
		MonnifyWalletAccountNumber: os.Getenv("MONNIFY_WALLET_ACCOUNT_NUMBER"),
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

	if !strings.Contains(cfg.MonnifyBaseURL, "sandbox") {
		return cfg, fmt.Errorf("MONNIFY_BASE_URL must be a sandbox address: this project must never move real money")
	}

	return cfg, nil
}

func getEnv(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}