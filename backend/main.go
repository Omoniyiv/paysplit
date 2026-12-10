package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"time"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/httprate"
	"github.com/joho/godotenv"

	"paysplit/internal/auth"
	"paysplit/internal/config"
	"paysplit/internal/db"
	"paysplit/internal/email"
	"paysplit/internal/httpx"
	"paysplit/internal/profile"
)

func main() {
	_ = godotenv.Load()

	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}

	ctx := context.Background()
	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatal(err)
	}
	defer pool.Close()

	if err := db.Migrate(pool); err != nil {
		log.Fatal("migrations failed: ", err)
	}
	log.Println("database connected and migrations applied")

	var mailer email.Sender = email.LogSender{}
	if cfg.BrevoAPIKey != "" {
		mailer = email.NewBrevo(cfg.BrevoAPIKey, cfg.EmailFrom, cfg.EmailFromName)
	} else {
		log.Println("BREVO_API_KEY not set: emails will be printed in this terminal")
	}

	authHandler := &auth.Handler{
		Pool:          pool,
		Mailer:        mailer,
		AppURL:        cfg.AppURL,
		SecureCookies: strings.HasPrefix(cfg.AppURL, "https://"),
	}

	profileHandler := &profile.Handler{Pool: pool}

	router := chi.NewRouter()
	router.Use(middleware.RequestID)
	if cfg.TrustedProxyHops > 0 {
		router.Use(middleware.ClientIPFromXFFTrustedProxies(cfg.TrustedProxyHops))
	} else {
		router.Use(middleware.ClientIPFromRemoteAddr)
	}
	router.Use(middleware.Logger)
	router.Use(middleware.Recoverer)

	router.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if err := pool.Ping(r.Context()); err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			json.NewEncoder(w).Encode(map[string]string{"status": "db_unreachable"})
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})

	router.Route("/api", func(api chi.Router) {
		// Public roads, with a knock-counter
		api.Route("/auth", func(a chi.Router) {
			a.Use(httprate.LimitBy(10, time.Minute, httpx.ClientIPKey))
			a.Post("/register", authHandler.Register)
			a.Post("/verify-email", authHandler.VerifyEmail)
			a.Post("/resend-verification", authHandler.ResendVerification)
			a.Post("/login", authHandler.Login)
			a.Post("/logout", authHandler.Logout)
		})

		// Private roads: everything in here passes the wristband checkpoint
		api.Group(func(p chi.Router) {
			p.Use(authHandler.RequireUser)
			p.Get("/me", authHandler.Me)
			p.Put("/me/profile", profileHandler.Update)
		})
	})

	log.Println("PaySplit API listening on port " + cfg.Port)
	log.Fatal(http.ListenAndServe(":"+cfg.Port, router))
}