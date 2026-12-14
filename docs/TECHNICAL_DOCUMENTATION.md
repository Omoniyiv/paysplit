# PaySplit: Technical Documentation

**Product:** PaySplit, an automated salary-splitting service
**Environment:** Sandbox (no real funds are moved)
**Live application:** https://paysplit-eta.vercel.app
**API:** https://paysplit-3q0u.onrender.com (health check: `/health`)

---

## Contents

1. [Purpose and scope](#1-purpose-and-scope)
2. [System overview](#2-system-overview)
3. [Core flows](#3-core-flows)
4. [Financial integrity](#4-financial-integrity)
5. [Split engine specification](#5-split-engine-specification)
6. [Security and privacy](#6-security-and-privacy)
7. [Data model](#7-data-model)
8. [API reference](#8-api-reference)
9. [Frontend](#9-frontend)
10. [Testing and quality assurance](#10-testing-and-quality-assurance)
11. [Deployment and configuration](#11-deployment-and-configuration)
12. [Known limitations and future work](#12-known-limitations-and-future-work)

---

## 1. Purpose and scope

PaySplit gives each verified user a dedicated salary account number. When a salary is paid into that account, PaySplit
automatically distributes it according to the user's split rules: into savings wallets held within PaySplit, or by bank
transfer to external beneficiaries. Every movement is recorded in an auditable double-entry ledger.

The system has two audiences:

- **Users (employees):** sign up, verify their identity, open a salary account, define destinations and split rules,
  and track every movement of their salary.
- **Administrators:** monitor the platform, view employees (read-only), record sandbox salary pay-ins, review split
  results, and approve bank transfers that the payment provider holds for authorisation.

All third-party integrations run in sandbox mode. The server refuses to start with a non-sandbox payment address.

---

## 2. System overview

### 2.1 Architecture

```
Browser ──▶ Vercel (React single-page application)
               │  /api/* forwarded to the API (same origin, first-party session cookie)
               ▼
            Render (Go API, background workers) ──▶ Neon (PostgreSQL)
               │ ├──▶ Monnify   reserved accounts, name enquiry, transfers   (sandbox)
               │ ├──▶ Dojah     BVN / NIN and selfie verification            (sandbox)
               │ └──▶ Brevo     transactional email
Monnify ──signed webhook──▶ Render   (incoming salary notification)
```

### 2.2 Technology stack

| Layer | Technology |
|---|---|
| API | Go 1.26, chi router, pgx driver, goose migrations, bcrypt |
| Database | PostgreSQL (Neon) |
| Web application | React, TypeScript, Vite, Tailwind CSS v4, TanStack Query, React Router |
| Payments | Monnify (reserved accounts, name enquiry, single transfers, webhooks) |
| Identity verification | Dojah (BVN / NIN lookup with selfie liveness and match) |
| Email | Brevo transactional API |
| Hosting | Render (API), Vercel (web application), Neon (database) |

The reasons for each choice, the alternatives considered and their trade-offs are documented in
[`TOOL_CHOICES.md`](TOOL_CHOICES.md).

### 2.3 Backend structure

The API is a single Go program organised into packages by responsibility:

| Package | Responsibility |
|---|---|
| `auth` | Registration, email verification codes, sessions, password change and reset, role checks |
| `kyc` | Identity verification through a provider interface with a per-country router (Dojah for Nigeria) |
| `payments` | Payment provider interface and the Monnify adapter (accounts, webhooks, name enquiry, transfers) |
| `salary` | Salary account provisioning and recording of incoming payments |
| `ledger` | Double-entry posting and balance calculation |
| `split` | Pure split planning, the split engine, history and preview |
| `transfers` | Background transfer worker, retries and reconciliation with the provider |
| `rules`, `destinations` | Split rules, wallets and beneficiaries |
| `activity`, `profile`, `admin`, `webhooks`, `audit`, `email`, `config`, `db`, `httpx` | Supporting services |

Business logic depends on interfaces (`payments.Provider`, `kyc.Provider`), not on specific vendors. Replacing a
provider requires a new adapter only.

### 2.4 Background processes

| Process | Interval | Purpose |
|---|---|---|
| Split sweeper | 1 minute | Runs any automatic split that has not yet completed |
| Transfer worker | Continuous, with backoff | Sends pending bank transfers and reconciles their outcome |

---

## 3. Core flows

### 3.1 Onboarding

1. **Registration:** the user signs up with name, email and password. A six-digit verification code is emailed.
2. **Email verification:** the code is entered (or the emailed link followed); a session starts.
3. **Identity verification (KYC):** the user submits a BVN or NIN with a selfie. Dojah verifies the identity and
   performs a liveness and face-match check. Only masked identity numbers are stored.
4. **Salary account:** a KYC-approved user opens a Monnify reserved account, which becomes their salary account number.
5. **Destinations and rules:** the user creates wallets and beneficiaries (beneficiary names are confirmed through
   bank name enquiry) and defines split rules.

### 3.2 Incoming salary (production path)

1. The employer transfers the salary to the user's PaySplit account number.
2. Monnify receives the funds and sends a signed webhook to `POST /api/webhooks/monnify`.
3. The server verifies the HMAC-SHA512 signature, confirms the payment against Monnify's records, and records it once.
   A repeated webhook for the same payment is ignored.
4. The salary is booked in the ledger and the split engine is triggered.

### 3.3 Split execution

1. The engine loads the user's active rules and computes a plan (Section 5).
2. Wallet allocations are booked in the ledger immediately, within one database transaction.
3. Beneficiary allocations create transfer jobs for the transfer worker.
4. The user receives an email summary (if enabled), and the result is visible on the dashboard, in Transactions,
   and to administrators.

### 3.4 Outgoing bank transfers

1. The worker claims pending transfers (`FOR UPDATE SKIP LOCKED`) and submits them to Monnify.
2. Transfers that Monnify holds for authorisation are approved by an administrator with the OTP Monnify issues.
3. Before any retry, the worker queries Monnify for the transfer's actual status, so a transfer is never sent twice.
4. On success, the ledger entry is settled and the provider fee is booked as a platform expense. On failure, the ledger
   is reversed and the funds return to the user's salary account.

### 3.5 Administrator pay-in (sandbox)

Because the provider's bank simulator was not reachable from the development network, administrators can record a
sandbox salary from **Manage Users → Pay salary**:

1. Before paying, the window shows the employee's salary account and active split rules in priority order.
2. The server builds the same pay-in event a Monnify webhook produces, with a unique, idempotent reference
   (`SIM|ADMIN|<user>|<key>`), and passes it to the same recording and split code a webhook uses.
3. After paying, the window shows the split result rule by rule.

This path is enabled only when `ALLOW_SIMULATED_PAYINS=true` and never moves funds. The webhook path itself is
exercised by `cmd/simulate-salary`, which sends a Monnify-format message signed with the sandbox secret key.

---

## 4. Financial integrity

| Principle | Implementation |
|---|---|
| **Exact amounts** | All amounts are integers in kobo (₦1 = 100 kobo), stored as `BIGINT`. Percentages are basis points (1% = 100). No floating-point arithmetic is used for money. |
| **Double-entry ledger** | Every movement is a ledger transaction of balanced debit and credit entries. A deferred constraint trigger rejects any transaction whose debits and credits differ. |
| **Immutability** | Database triggers reject updates and deletes on ledger entries and transactions. Corrections are recorded as new, reversing entries. |
| **Derived balances** | Balances are calculated from ledger entries; no balance is stored, so balances cannot drift from the record. |
| **Exactly-once processing** | Incoming payments are unique per provider reference; manual actions carry idempotency keys; each salary has at most one automatic split (unique index). |
| **Concurrency control** | Operations that must succeed together run in a single database transaction with `SELECT … FOR UPDATE` row locks, so concurrent requests cannot spend the same funds. |
| **Transfer safety** | Transfers snapshot the beneficiary's bank details at creation; later edits cannot redirect funds in flight. Failed transfers are reversed in the ledger. |
| **Fees** | Provider transfer fees are booked to a platform expense account, not deducted from the user. |
| **Auditability** | Every ledger transaction has a unique reference. Administrative actions are written to an audit log with the administrator's identity and IP address. |

---

## 5. Split engine specification

The planner (`split.Plan`) is a pure function with no database access, which makes it fully unit-testable.

1. **Ordering:** active rules run in ascending priority (1 first); rules with equal priority run oldest first.
2. **Rule types:** a fixed amount, or a percentage of the original salary.
3. **Percentages** are calculated on the original salary amount and rounded down to the nearest kobo.
4. **All-or-nothing allocation:** if the remaining balance cannot cover a rule in full, the rule is skipped with a
   recorded reason ("not enough left"); it is never partially paid. Lower-priority rules are still evaluated.
5. **Limits:** active percentage rules cannot exceed 100% in total. Each wallet or beneficiary can have only one rule.
6. **Remainder:** any unallocated amount remains on the salary account.
7. **Verification gate:** rules can be created as drafts, but only a KYC-approved user can activate them.

The engine also supports conditional rules (minimum inflow amount, specific sender) and monthly caps at the API level.
The current interface exposes the standard rule type.

**Run states:** `successful`, `partially_completed`, `pending` (transfers in progress), `failed`, `skipped`
(nothing to split).

---

## 6. Security and privacy

| Area | Control |
|---|---|
| **Passwords** | bcrypt, cost factor 12. Passwords cannot be recovered, only reset. |
| **Sessions** | Random tokens; only a SHA-256 hash is stored. Delivered in an HttpOnly, SameSite=Lax, Secure cookie. "Remember for 30 days" is optional; otherwise sessions end with the browser and expire after 12 hours. A password change ends all other sessions. |
| **Email and reset codes** | Six digits, stored hashed, valid for 15 minutes, invalidated after five incorrect attempts, compared in constant time. The reset endpoint gives the same response whether or not the email exists. |
| **Rate limiting** | Applied to sign-in, registration, verification codes, KYC, password change, photo upload and bank name enquiry, keyed per user or per client IP. The client IP is derived from a measured number of trusted proxies (Vercel, Cloudflare, Render). |
| **Authorisation** | Enforced on the server for every request: authentication, KYC approval, administrator role and record ownership. Requests for another user's records return 404. |
| **Administrator access** | Administrator views of a user are read-only (GET only); the single administrative write (deleting a beneficiary) is audited. Administrators cannot be created through registration. |
| **Webhooks** | HMAC-SHA512 signature verification, then confirmation against the provider's records before any payment is recorded. |
| **Personal data** | Full BVN and NIN values are never stored; phone numbers and identifiers are masked in administrator views. |
| **Secrets** | Held only in environment variables on the hosting platforms and in an untracked local `.env` file. |
| **Sandbox guard** | The server refuses to start with a non-sandbox Monnify address; simulated pay-ins require an explicit flag. |

---

## 7. Data model

Schema changes are applied by numbered SQL migrations (goose), embedded in the program and run at start-up.

| Table | Purpose |
|---|---|
| `users` | Accounts, role, profile, KYC status, notification preferences |
| `sessions` | Hashed session tokens and expiry |
| `email_codes`, `email_verification_tokens` | Hashed verification and reset codes, verification links |
| `user_photos` | Profile photographs |
| `kyc_verifications` | Verification attempts, provider results, masked identifiers |
| `salary_accounts`, `salary_account_numbers` | Reserved accounts and their bank account numbers |
| `salary_payments` | Incoming salaries, unique per provider reference |
| `wallets`, `beneficiaries` | Split destinations |
| `split_rules` | Rules: method, value, priority, status |
| `split_executions`, `split_allocations` | Each split run and each rule's requested and allocated amount, status and reason |
| `transfers` | Outgoing bank transfers, with a snapshot of the destination account |
| `ledger_accounts`, `ledger_transactions`, `ledger_entries` | The double-entry ledger |
| `audit_log` | Security-relevant and administrative actions |

---

## 8. API reference

All routes are under `/api` unless stated. Authenticated routes require a valid session cookie.

### Public

| Method | Route | Description |
|---|---|---|
| GET | `/health` | Service and database health |
| POST | `/webhooks/monnify` | Monnify payment notification (signature verified) |
| POST | `/auth/register`, `/auth/verify-email`, `/auth/resend-verification` | Registration and email verification |
| POST | `/auth/login`, `/auth/logout` | Session management |
| POST | `/auth/forgot-password`, `/auth/reset-password` | Password reset by emailed code |

### User

| Method | Route | Description |
|---|---|---|
| GET | `/me` | Current user |
| PUT | `/me/profile`, `/me/details`, `/me/salary-source`, `/me/notifications`, `/me/salary-day` | Profile and preferences |
| GET | `/me/settings` | Profile and settings summary |
| POST | `/me/password` | Change password |
| GET, PUT, DELETE | `/me/photo` | Profile photograph |
| GET, POST | `/kyc` | Verification status; submit verification |
| GET, POST | `/salary-account` | Salary account details; open the account (KYC required) |
| GET | `/banks`, `/banks/resolve` | Bank list; account name enquiry |
| GET, POST, PUT, DELETE | `/wallets`, `/wallets/{id}` | Wallets; `POST /wallets/{id}/withdraw`; `GET /wallets/{id}/summary` |
| GET, POST, PUT, DELETE | `/beneficiaries`, `/beneficiaries/{id}` | Beneficiaries; `GET /beneficiaries/{id}/summary` |
| GET, POST, PUT, DELETE | `/rules`, `/rules/{id}` | Split rules; `POST /rules/{id}/activate` (KYC required), `POST /rules/{id}/pause` |
| GET | `/splits`, `/splits/{id}`, `/splits/preview` | Split history, run detail and preview |
| POST | `/splits/run` | Run a split on demand (KYC required, idempotent) |
| GET | `/activity`, `/activity/{kind}/{id}`, `/activity/export`, `/insights` | Activity, receipts, CSV statement, monthly totals |

### Administrator

| Method | Route | Description |
|---|---|---|
| GET | `/admin/overview`, `/admin/recent-users`, `/admin/recent-payments` | Dashboard totals and recent items |
| GET | `/admin/users`, `/admin/users/{userID}` | Employee list and detail |
| GET | `/admin/users/{userID}/view/…` | Read-only view of a user: activity, receipts, insights, rules, splits, wallets, beneficiaries, salary account, photo |
| DELETE | `/admin/users/{userID}/beneficiaries/{id}` | Remove a user's beneficiary (audited) |
| POST | `/admin/users/{userID}/pay-salary` | Record a sandbox salary pay-in |
| GET | `/admin/salary-payments` | All salary payments with search, date and split-status filters |
| GET, POST | `/admin/transfers`, `/admin/transfers/{id}/authorize`, `/admin/transfers/{id}/resend-otp` | Transfer authorisation |

---

## 9. Frontend

- **Structure:** one module per screen (`pages/`), shared components (`components/`), and a typed API client with
  shared response types (`lib/`).
- **Server state:** TanStack Query manages fetching, caching and refreshing. Mutations invalidate the affected
  queries so every screen stays consistent.
- **Design:** implemented from the Figma design. Administrator screens required by the product requirements but not
  present in the design (salary payment history, pay-in review and split results) follow the same visual language.
- **Accessibility:** labelled inputs, errors linked to their fields, native dialogs with focus containment, status
  conveyed in text as well as colour, a hidden data table for each chart, and a skip-to-content link.

---

## 10. Testing and quality assurance

**Automated tests (Go):** unit tests cover the components where an error would affect money or security:

| Area | Coverage |
|---|---|
| Split planning | Priority ordering, percentage rounding, skip-not-partial behaviour, remainders |
| Ledger | Balanced postings and balance derivation |
| Money | Kobo parsing and formatting |
| Payments | Monnify webhook signature verification and parsing, transfers, account handling |
| Transfers | Worker retry and backoff behaviour |
| Authentication | Verification codes, registration validation |
| Rules, destinations, profile, KYC, salary dates, administration | Input validation and business rules |

**Frontend:** TypeScript strict type-checking and ESLint on every build.

**End-to-end verification on the live deployment:** registration and email codes, KYC, salary account provisioning,
beneficiary name enquiry, rule creation, administrator pay-ins and split results, a signed webhook delivered to the
live endpoint, and rate-limit client identification.

```bash
cd backend  && go build ./... && go test ./...
cd frontend && npm run lint && npm run build
```

---

## 11. Deployment and configuration

| Component | Platform | Configuration |
|---|---|---|
| Database | Neon | `DATABASE_URL` |
| API | Render (native Go) | Root `backend`; build `go build -tags netgo -ldflags "-s -w" -o app .`; start `./app`; health check `/health` |
| Web application | Vercel | Root `frontend`; framework Vite; `vercel.json` forwards `/api/*` to the API and serves the application for all other paths |

Because the browser communicates only with the web application's origin, the session cookie remains first-party and
no cross-origin configuration is required.

**Environment variables** (documented in `backend/.env.example`):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `APP_URL` | Public web address; used in email links and to enable secure cookies |
| `APP_TIMEZONE` | Time zone for monthly calculations (`Africa/Lagos`) |
| `TRUSTED_PROXY_HOPS` | Number of proxies in front of the API (4 in production) |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME` | Email delivery |
| `DOJAH_BASE_URL`, `DOJAH_APP_ID`, `DOJAH_SECRET_KEY` | Identity verification (sandbox) |
| `MONNIFY_BASE_URL`, `MONNIFY_API_KEY`, `MONNIFY_SECRET_KEY`, `MONNIFY_CONTRACT_CODE`, `MONNIFY_WALLET_ACCOUNT_NUMBER` | Payments (sandbox) |
| `ALLOW_SIMULATED_PAYINS` | Enables sandbox administrator pay-ins |

**Operational note:** the API runs on Render's free tier, which suspends after a period of inactivity; the first
request afterwards takes up to a minute.

---

## 12. Known limitations and future work

**Current limitations**

- **Sandbox only.** Production use requires live provider accounts, business verification and a custom email domain.
- **Simulated incoming salaries.** The provider's bank simulator was not reachable from the development network.
  Salaries are recorded through the administrator pay-in or a signed webhook sent by `cmd/simulate-salary`; both use
  the production recording and split code.
- **Transfer authorisation.** Sandbox transfers require OTP approval by an administrator.
- **Transfer status** is obtained by querying the provider rather than through its disbursement webhook.
- **Not implemented:** email address change, card linking, SMS and push notifications, and identity verification
  outside Nigeria.

**Planned improvements**

- Payroll disbursement from a funded company wallet, so administrator payments arrive through the provider's webhook.
- Disbursement webhooks for transfer outcomes.
- Browser-based end-to-end tests in continuous integration.
- Always-on hosting and scheduled database backups before handling real funds.
