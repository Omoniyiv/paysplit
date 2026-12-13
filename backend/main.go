package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/httprate"
	"github.com/joho/godotenv"

	_ "time/tzdata"

	"paysplit/internal/activity"
	"paysplit/internal/admin"
	"paysplit/internal/auth"
	"paysplit/internal/config"
	"paysplit/internal/db"
	"paysplit/internal/destinations"
	"paysplit/internal/email"
	"paysplit/internal/httpx"
	"paysplit/internal/kyc"
	"paysplit/internal/payments"
	"paysplit/internal/profile"
	"paysplit/internal/rules"
	"paysplit/internal/salary"
	"paysplit/internal/split"
	"paysplit/internal/transfers"
	"paysplit/internal/webhooks"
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

	providers := map[string]kyc.Provider{}
	if cfg.DojahAppID != "" && cfg.DojahSecretKey != "" {
		providers["NG"] = kyc.NewDojah(cfg.DojahBaseURL, cfg.DojahAppID, cfg.DojahSecretKey)
	} else {
		log.Println("Dojah keys not set: identity verification is unavailable")
	}

	kycHandler := &kyc.Handler{Pool: pool, Router: kyc.NewRouter(providers), Mailer: mailer}

	loc, err := time.LoadLocation(cfg.AppTimezone)
	if err != nil {
		log.Fatal("invalid APP_TIMEZONE: ", err)
	}

	var payProvider payments.Provider
	if cfg.MonnifyAPIKey != "" && cfg.MonnifySecretKey != "" && cfg.MonnifyContractCode != "" {
		mon := payments.NewMonnify(cfg.MonnifyBaseURL, cfg.MonnifyAPIKey, cfg.MonnifySecretKey, cfg.MonnifyContractCode)
		mon.WalletAccountNumber = cfg.MonnifyWalletAccountNumber
		payProvider = mon
	} else {
		log.Println("Monnify keys not set: salary accounts and transfers are unavailable")
	}

	salaryHandler := &salary.Handler{Pool: pool, Payments: payProvider, Location: loc}

	salaryReceiver := &salary.Receiver{Pool: pool, Mailer: mailer}

	splitEngine := &split.Engine{Pool: pool, Mailer: mailer, Timezone: cfg.AppTimezone}
	splitEngine.StartSweeper(context.Background(), time.Minute)

	splitHandler := &split.Handler{Engine: splitEngine}

	transferWorker := &transfers.Worker{Pool: pool, Provider: payProvider, Mailer: mailer}
	transferWorker.Start(context.Background(), 30*time.Second)
	transferHandler := &transfers.Handler{Worker: transferWorker}

	perUserKey := func(prefix string) httprate.KeyFunc {
		return func(r *http.Request) (string, error) {
			u, _ := auth.UserFrom(r.Context())
			return prefix + u.ID, nil
		}
	}

	webhookHandler := &webhooks.Handler{
		Provider:       payProvider,
		Salary:         salaryReceiver,
		Splitter:       splitEngine,
		AllowSimulated: cfg.AllowSimulatedPayins,
	}
	if cfg.AllowSimulatedPayins {
		log.Println("WARNING: simulated pay-ins are allowed (development only)")
	}

	activityHandler := &activity.Handler{Pool: pool, Timezone: cfg.AppTimezone}

	adminHandler := &admin.Handler{
		Pool:           pool,
		Salary:         salaryReceiver,
		Splitter:       splitEngine,
		AllowSimulated: cfg.AllowSimulatedPayins,
		Timezone:       cfg.AppTimezone,
	}

	destHandler := &destinations.Handler{Pool: pool}
	rulesHandler := &rules.Handler{Pool: pool, Timezone: cfg.AppTimezone}

	router := chi.NewRouter()
	router.Use(middleware.RequestID)
	if cfg.TrustedProxyHops > 0 {
		router.Use(middleware.ClientIPFromXFFTrustedProxies(cfg.TrustedProxyHops))
	} else {
		router.Use(middleware.ClientIPFromRemoteAddr)
	}
	// Temporary check for TRUSTED_PROXY_HOPS: with LOG_FORWARDED=true, each GET /api/me writes the
	// "forwarded for" list to the log, so we can count the middlemen (Vercel, Cloudflare, Render).
	// Turn it off again once TRUSTED_PROXY_HOPS is right: the log line contains the visitor's IP.
	if os.Getenv("LOG_FORWARDED") == "true" {
		router.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/api/me" {
					log.Printf("forwarded check: hops=%d chosen=%q xff=%q cf=%q vercel=%q remote=%q",
						cfg.TrustedProxyHops, httpx.ClientIP(r), r.Header.Get("X-Forwarded-For"),
						r.Header.Get("CF-Connecting-IP"), r.Header.Get("X-Vercel-Forwarded-For"), r.RemoteAddr)
				}
				next.ServeHTTP(w, r)
			})
		})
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

		api.Post("/webhooks/monnify", webhookHandler.Collection)

		// Public roads, with a knock-counter
		api.Route("/auth", func(a chi.Router) {
			a.Use(httprate.LimitBy(10, time.Minute, httpx.ClientIPKey))
			a.Post("/register", authHandler.Register)
			a.Post("/verify-email", authHandler.VerifyEmail)
			a.Post("/resend-verification", authHandler.ResendVerification)
			a.Post("/forgot-password", authHandler.ForgotPassword)
			a.Post("/reset-password", authHandler.ResetPassword)
			a.Post("/login", authHandler.Login)
			a.Post("/logout", authHandler.Logout)
		})

		// Private roads: everything in here passes the wristband checkpoint
		api.Group(func(p chi.Router) {
			p.Use(authHandler.RequireUser)
			p.Get("/me", authHandler.Me)
			p.Put("/me/profile", profileHandler.Update)
			// Profile & Setting (Figma)
			p.Get("/me/settings", profileHandler.Settings)
			p.Put("/me/details", profileHandler.UpdateDetails)
			p.Put("/me/salary-source", profileHandler.UpdateSalarySource)
			p.Put("/me/notifications", profileHandler.UpdateNotifications)
			p.With(httprate.LimitBy(5, 15*time.Minute, perUserKey("password:"))).Post("/me/password", authHandler.ChangePassword)
			p.Get("/me/photo", profileHandler.Photo)
			p.With(httprate.LimitBy(20, time.Hour, perUserKey("photo:"))).Put("/me/photo", profileHandler.UploadPhoto)
			p.Delete("/me/photo", profileHandler.DeletePhoto)
			p.Get("/kyc", kycHandler.Status)
			// KYC is counted per user: each real check costs money in live mode.
			p.With(httprate.LimitBy(5, 10*time.Minute, perUserKey("kyc:"))).Post("/kyc", kycHandler.Submit)
			p.Get("/salary-account", salaryHandler.Get)
			p.Put("/me/salary-day", salaryHandler.SetSalaryDay)
			p.With(auth.RequireKYCApproved).Post("/salary-account", salaryHandler.Provision)

			p.Get("/banks", destHandler.ListBanks)

			p.Get("/activity", activityHandler.List)
			p.Get("/activity/export", activityHandler.Export)
			p.Get("/activity/{kind}/{id}", activityHandler.Detail)
			p.Get("/insights", activityHandler.Insights)

			p.Route("/wallets", func(wr chi.Router) {
				wr.Get("/", destHandler.ListWallets)
				wr.Post("/", destHandler.CreateWallet)
				wr.Get("/{id}", destHandler.GetWallet)
				wr.Put("/{id}", destHandler.UpdateWallet)
				wr.Delete("/{id}", destHandler.DeleteWallet)
				wr.Post("/{id}/withdraw", destHandler.Withdraw)
				wr.Get("/{id}/summary", destHandler.WalletSummary)
			})

			p.Route("/beneficiaries", func(br chi.Router) {
				br.Get("/", destHandler.ListBeneficiaries)
				br.Post("/", destHandler.CreateBeneficiary)
				br.Get("/{id}", destHandler.GetBeneficiary)
				br.Put("/{id}", destHandler.UpdateBeneficiary)
				br.Delete("/{id}", destHandler.DeleteBeneficiary)
				br.Get("/{id}/summary", destHandler.BeneficiarySummary)
			})

			p.Route("/rules", func(rr chi.Router) {
				rr.Get("/", rulesHandler.List)
				rr.Post("/", rulesHandler.Create)
				rr.Get("/{id}", rulesHandler.Get)
				rr.Put("/{id}", rulesHandler.Update)
				rr.Delete("/{id}", rulesHandler.Delete)
				rr.With(auth.RequireKYCApproved).Post("/{id}/activate", rulesHandler.Activate)
				rr.Post("/{id}/pause", rulesHandler.Pause)
			})

			p.Route("/splits", func(sr chi.Router) {
				sr.Get("/", splitHandler.List)
				sr.Get("/preview", splitHandler.Preview)
				sr.With(auth.RequireKYCApproved).Post("/run", splitHandler.Run)
				sr.Get("/{id}", splitHandler.Get)
			})

			p.With(httprate.LimitBy(20, time.Minute, perUserKey("resolve:"))).Get("/banks/resolve", transferHandler.ResolveAccount)

			p.Route("/admin", func(ar chi.Router) {
				ar.Use(auth.RequireAdmin)
				ar.Get("/transfers", transferHandler.ListForAdmin)
				ar.Post("/transfers/{id}/authorize", transferHandler.Authorize)
				ar.Post("/transfers/{id}/resend-otp", transferHandler.ResendOTP)
				ar.Get("/overview", adminHandler.Overview)
				ar.Get("/recent-users", adminHandler.RecentUsers)
				ar.Get("/recent-payments", adminHandler.RecentPayments)
				ar.Get("/salary-payments", adminHandler.SalaryPayments)
				ar.Get("/users", adminHandler.Users)
				ar.Get("/users/{userID}", adminHandler.UserDetail)
				ar.With(adminHandler.ActAs).Delete("/users/{userID}/beneficiaries/{id}", destHandler.DeleteBeneficiary)
				// Read-only window into one user's data, through the user's own GET routes (see admin/view.go).
				ar.Route("/users/{userID}/view", func(v chi.Router) {
					v.Use(adminHandler.ViewAs)
					v.Get("/activity", activityHandler.List)
					v.Get("/activity/{kind}/{id}", activityHandler.Detail)
					v.Get("/insights", activityHandler.Insights)
					v.Get("/rules", rulesHandler.List)
					v.Get("/splits", splitHandler.List)     // ?payment_id= finds the run a pay-in started
					v.Get("/splits/{id}", splitHandler.Get) // each rule's requested/allocated amount and status
					v.Get("/wallets", destHandler.ListWallets)
					v.Get("/beneficiaries", destHandler.ListBeneficiaries)
					v.Get("/salary-account", salaryHandler.Get)
					v.Get("/photo", profileHandler.Photo)
				})
				ar.Post("/users/{userID}/pay-salary", adminHandler.PaySalary) // same {userID} name as the routes below
			})
		})
	})

	log.Println("PaySplit API listening on port " + cfg.Port)
	log.Fatal(http.ListenAndServe(":"+cfg.Port, router))
}
