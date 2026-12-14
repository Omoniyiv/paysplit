| **Demo video** |https://www.loom.com/share/565a6eb12892457780148cf16233939d |






# PaySplit

**Automatic salary splitting.** Each user gets their own salary account number. When salary lands in it, PaySplit
shares it out by the user's rules (₦50,000 to a savings wallet, 10% to an emergency fund, ₦20,000 by bank transfer
to Mum) and keeps an exact, auditable record of every naira.

> **Sandbox only: no real money ever moves.** Every payment provider runs in test mode, and the server refuses to
> start with a live payment address.

| | |
|---|---|
| **Live app** | https://paysplit-eta.vercel.app |
| **Admin sign-in** | https://paysplit-eta.vercel.app/admin/login (credentials are in the submission, not in this public repo) |
| **API health check** | https://paysplit-3q0u.onrender.com/health |
| **Stack** | Go · React (Vite + TypeScript) · PostgreSQL (Neon) · Tailwind CSS v4 |
| **Providers (sandbox)** | Monnify (salary accounts, transfers) · Dojah (identity checks) · Brevo (email) |

> **First visit may be slow.** The API runs on Render's free plan, which sleeps after about 15 minutes without
> visitors. The first request can take up to a minute; after that it's fast.

---

## Try it

### As a user

1. Open the live app and click **Get Started**. Sign up with your email and a password.
2. Enter the **6-digit code** sent to your email (check spam if it doesn't arrive within a minute).
3. **Verify your identity** (KYC) with Dojah's sandbox test numbers: BVN `22222222222` or NIN `70123456789`,
   then take or upload a selfie.
4. **Open your salary account** (re-enter the same BVN/NIN). You get a sandbox account number.
5. **Create destinations** (Destination tab): wallets inside PaySplit, and beneficiaries (bank accounts, checked
   by name enquiry).
6. **Create split rules** (Split Rules tab): a fixed amount or a percentage, each sent to a wallet or beneficiary,
   in priority order. The page previews how your salary would be shared.
7. **Receive a salary.** Ask the admin to use **Pay salary** (below). The split runs automatically and appears on
   your dashboard and in Transactions.

### As an admin

Sign in at `/admin/login` with the demo admin account from the submission. Admins can:

- see totals, the newest employees and salary payments (**Overview**);
- search and filter all employees, open any employee's read-only view (transactions, rules, wallets,
  beneficiaries, KYC), and download salary receipts (**Manage Users**);
- record a **sandbox salary** for an employee (**Pay salary**, or click a green **Paid** to pay again). The window
  first shows the employee's salary account and active split rules, and afterwards the split result rule by rule
  (requested and allocated amounts, skipped reasons, what's left, overall status). Employees who can't be paid show
  why ("Not verified", "No salary account");
- see **every salary payment** on the platform (**Salary Payments**, from the Overview's "View Full Ledger"), filter
  by employee, date and split result, and open one to see its provider reference and split;
- approve sandbox bank transfers that need an OTP (**Transfers**).

Admins can't be created through sign-up. An existing account is promoted in the database.

---

## Features

**Users**
- Sign-up with email verification codes; sign-in with "Remember for 30 days"; forgot/reset password.
- Identity verification (BVN or NIN + selfie liveness) through Dojah.
- A personal salary account (Monnify reserved account).
- Wallets with optional savings targets; beneficiaries with bank name enquiry; move money out of a wallet.
- Split rules: fixed amount or percentage, priority order, pause/resume, draft until identity is verified,
  never more than 100% of salary.
- Dashboard: balance, cash-flow chart, salary partition, wallets, recent activity; onboarding checklist.
- Transactions with search, filters, receipts (printable as PDF) and CSV export.
- Profile & settings: photo, personal details (international phone codes), salary source and payday, email
  notification switches, password change (signs out other devices).

**Admins**
- Overview, Manage Users, a read-only view of any employee, sandbox Pay salary, transfer approvals, settings.
- Every admin action is written to an audit log.

---

## How it works

```
Browser ──▶ Vercel (React app)
               │  /api/* passed on (same website, so the sign-in cookie is first-party)
               ▼
            Render (Go API) ──▶ Neon (PostgreSQL)
               │ ├──▶ Monnify  salary accounts, bank transfers   (sandbox)
               │ ├──▶ Dojah    BVN/NIN + selfie checks            (sandbox)
               │ └──▶ Brevo    emails
Monnify ──webhook──▶ Render   "money arrived in account X"
```

1. **Salary arrives.** Monnify calls `POST /api/webhooks/monnify`. The server checks the HMAC-SHA512 signature,
   confirms the payment with Monnify's own records, and records it once (duplicates are ignored).
2. **The split runs.** A pure planning function decides each rule's share. The money moves in the ledger in one
   database transaction.
3. **Wallet shares** are booked immediately. **Bank transfers** go to a background worker that sends them to
   Monnify, retries with backoff, and checks the result with Monnify before ever resending.

### Keeping the money right

- **Whole kobo, never decimals.** Every amount is an integer number of kobo (₦1 = 100 kobo). Percentages are basis
  points (1% = 100).
- **Double-entry ledger.** Every movement is a transaction whose debits equal its credits. Entries are append-only
  (database triggers forbid edits and deletes), a deferred constraint checks each transaction balances, and
  balances are always calculated from entries, never stored.
- **At most once.** Webhooks are unique per provider reference; manual actions carry idempotency keys; one
  automatic split per salary.
- **No races.** Steps that must happen together run in one database transaction, with `SELECT … FOR UPDATE` row
  locks. The transfer worker claims jobs with `FOR UPDATE SKIP LOCKED`.
- **Clear split rules.** Rules run by priority. Percentages come from the original salary, rounded down. A rule
  that can't be paid in full is skipped, never part-paid, and later rules still get their turn.
- **Transfers can't be redirected.** A transfer keeps a snapshot of the beneficiary's bank details from the moment
  it was created. If a transfer fails, the ledger is reversed and the money returns to the salary account.
- **Provider fees.** Monnify's ₦35 transfer fee is booked as PaySplit's own expense.

### Security

- Passwords hashed with bcrypt (cost 12). Sessions are random tokens; only their SHA-256 hash is stored. The cookie
  is HttpOnly, SameSite=Lax and Secure.
- Email and reset codes are 6 digits, hashed, valid 15 minutes, with at most 5 wrong guesses.
- Rate limits on sign-in, sign-up, codes, KYC, password and photo changes, counted per real visitor IP (the
  number of trusted proxies was measured on the live deployment).
- The server enforces every rule (signed in, identity verified, admin, owns the record); hiding a button in the
  browser is never the protection. Another user's record returns 404.
- Admin views of a user are read-only (GET only). Phone numbers and IDs are masked; full BVN/NIN are never stored.
- Sandbox guards: the server refuses non-sandbox Monnify addresses; simulated salaries (`SIM|…`) are accepted only
  when `ALLOW_SIMULATED_PAYINS=true`.
- Secrets live only in `.env` (git-ignored) and in the hosts' settings pages.

### Accessibility

Every input has a label, errors are linked to their fields, dialogs keep keyboard focus, status is shown in words
as well as colour, and charts have a hidden data table for screen readers.

---

## Run it locally

**You need:** Go 1.26+, Node.js 20.19+ (22 LTS recommended), a PostgreSQL database (a free Neon project works),
and sandbox keys for Monnify and Dojah. Brevo is optional: without it, emails are printed in the backend terminal.

```bash
git clone https://github.com/Omoniyiv/paysplit.git
cd paysplit

# 1. Backend
cd backend
cp .env.example .env        # then fill in the values (each one is explained in the file)
go run .                    # creates the tables on first start; API on http://localhost:8080

# 2. Frontend (second terminal)
cd frontend
npm install
npm run dev                 # http://localhost:5173 (passes /api to the backend)
```

To receive Monnify webhooks on your laptop, expose port 8080 (for example
`cloudflared tunnel --url http://localhost:8080`) and paste the address plus `/api/webhooks/monnify` into
Monnify → Developers → Webhook URLs.

**Checks**

```bash
cd backend  && go build ./... && go test ./...
cd frontend && npm run lint && npm run build
```

**Developer tools** (run from `backend/`, sandbox only)

```bash
# Send a sealed, Monnify-shaped "salary received" message (local or live server)
go run ./cmd/simulate-salary -account-ref <ref> -account <account number> -amount 50000 \
  -url http://localhost:8080/api/webhooks/monnify

# Set a new password for a test account
go run ./cmd/set-password someone@example.com
```

---

## Deployment

| Part | Host | Settings |
|---|---|---|
| Database | Neon | Connection string in `DATABASE_URL` |
| API | Render (native Go, free) | Root `backend` · Build `go build -tags netgo -ldflags "-s -w" -o app .` · Start `./app` · Health `/health` |
| Web app | Vercel | Root `frontend` · Framework Vite · `frontend/vercel.json` passes `/api/*` to Render |

On Render, set the variables from `backend/.env.example`, with `APP_URL` set to the Vercel address,
`APP_TIMEZONE=Africa/Lagos` and `TRUSTED_PROXY_HOPS=4` (visitor → Vercel → Cloudflare → Render).

---

## Project structure

```
backend/
  main.go           configuration, routes, background workers
  cmd/              developer tools (simulate-salary, set-password)
  internal/
    auth            sign-up, codes, sessions, password reset
    kyc             Dojah adapter and verification
    payments        Monnify adapter: accounts, webhooks, transfers, name enquiry
    salary          salary accounts and recording pay-ins
    ledger          double-entry posting and balances
    split           planning (pure function), engine, history
    transfers       background transfer worker and reconciliation
    rules, destinations, activity, profile, admin, webhooks, audit, email, config, db, httpx
    db/migrations   SQL migrations (embedded in the program)
frontend/src/
  pages/            one file per screen
  components/       layout, forms, dialogs, tables, charts
  lib/              API client, types, money formatting, helpers
docs/
  TECHNICAL_DOCUMENTATION.md  architecture, financial integrity, security, data model, API reference
  TOOL_CHOICES.md             technology choices, alternatives and trade-offs
```

---

## Known limitations

- **Sandbox only.** Going live would need live provider accounts, business verification and a custom email domain.
- **Monnify's bank simulator was blocked from our network**, so salaries are recorded through the signed simulator
  tool or the admin Pay salary button. The real-payment checks are written and wired in.
- **Monnify sandbox transfers need an OTP**, so an admin approves them (Transfers page).
- **Transfer results are checked by polling** Monnify; the disbursement webhook isn't used.
- **Not built:** changing your email address, linking a card, SMS/push notifications, other countries' identity
  checks (shown as "not available yet").
- **Free hosting:** the API sleeps when idle (first request is slow).

---

## Documentation

- [`docs/TOOL_CHOICES.md`](docs/TOOL_CHOICES.md): why each tool was chosen, the alternatives, and the costs.
- [`docs/TECHNICAL_DOCUMENTATION.md`](docs/TECHNICAL_DOCUMENTATION.md): architecture, core flows, financial
  integrity, split engine specification, security, data model, API reference, testing and deployment.
