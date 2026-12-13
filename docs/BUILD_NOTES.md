# PaySplit: Build Notes

A study guide to everything in this project: **what** was built, **why** it was built that way, and
**how to research it yourself**. The explanations use village pictures on purpose. Read them slowly; each
one maps to a real engineering idea.

> Newest work is at the bottom (the "Step log"). Part 1 explains the big ideas once, so the steps can stay short.

---

## Contents

1. [The big picture](#1-the-big-picture)
2. [The tools and why each was chosen](#2-the-tools-and-why-each-was-chosen)
3. [Big ideas, explained once](#3-big-ideas-explained-once)
4. [How the code is organised](#4-how-the-code-is-organised)
5. [Every API route](#5-every-api-route)
6. [Step log](#6-step-log)
7. [Decisions, trade-offs and known gaps](#7-decisions-trade-offs-and-known-gaps)
8. [Mistakes we made and what they taught us](#8-mistakes-we-made-and-what-they-taught-us)
9. [How to run everything](#9-how-to-run-everything)
10. [How to research on your own](#10-how-to-research-on-your-own)

---

## 1. The big picture

PaySplit gives each user a **salary account number**. When an employer pays salary into it, PaySplit
**splits** the money by the user's rules, for example "10% to Savings, ₦100,000 to Mama, ₦200,000 to Emergency".
- **Wallets** are pockets kept inside PaySplit.
- **Beneficiaries** are real bank accounts that receive a **bank transfer**.

**The village picture.** Salary is the **harvest** arriving at the village store. The **rules** are the
elders' sharing plan. **Wallets** are baskets kept in the family storehouse. **Beneficiaries** are other
villages that receive goats by messenger. The **ledger** is the record book written in ink.

Everything runs in **sandbox** (test) mode: **no real money moves.**

```
Browser (React) ──/api──▶ Go server ──▶ PostgreSQL (Neon)
                              │
                              ├──▶ Dojah    (identity: BVN/NIN + selfie)
                              ├──▶ Monnify  (salary accounts, transfers)
                              └──▶ Brevo    (emails)
Monnify ──webhook──▶ Go server   (Monnify "knocks" to say money arrived)
```

---

## 2. The tools and why each was chosen

| Tool | Job | Why this one | Learn it |
|---|---|---|---|
| **Go** | Backend language | Simple, fast, strong standard library, one binary to deploy | go.dev/tour |
| **chi** | Web router | Small, uses Go's normal `net/http`, good middleware | github.com/go-chi/chi |
| **pgx / pgxpool** | Talk to PostgreSQL | The fastest, most complete Postgres driver for Go | github.com/jackc/pgx |
| **goose** | Database migrations | Plain SQL files, run in order, versions recorded | github.com/pressly/goose |
| **PostgreSQL (Neon)** | Database | Transactions and constraints protect money; Neon is free and hosted | neon.tech/docs |
| **bcrypt** | Password hashing | Slow on purpose, so stolen hashes are hard to crack | `golang.org/x/crypto/bcrypt` |
| **React + Vite + TypeScript** | Frontend | Components; Vite is fast; TypeScript catches mistakes before running | react.dev, vite.dev |
| **Tailwind CSS v4** | Styling | Style in the markup; design tokens from Figma in `@theme` | tailwindcss.com |
| **React Router** | Pages and addresses | Standard for React apps | reactrouter.com |
| **TanStack Query** | Fetching and caching server data | Handles loading, errors, retries and refreshing | tanstack.com/query |
| **Dojah** | KYC (identity checks) | Nigerian BVN/NIN with selfie match; free sandbox | docs.dojah.io |
| **Monnify** | Reserved accounts and transfers | Sandbox allowed reserved accounts and transfers (Paystack refused both in test mode; see §7) | developers.monnify.com |
| **Brevo** | Email | Free tier, simple HTTP API | developers.brevo.com |
| **Cloudflare quick tunnel** | Public address for local webhooks | Free, no account needed | developers.cloudflare.com |

---

## 3. Big ideas, explained once

### 3.1 Money is counted in kobo, never with decimals
₦1 = 100 kobo, and every amount is a **whole number** (`BIGINT`). Computers store decimals approximately
(`0.1 + 0.2` is not exactly `0.3`), and with money "approximately" is a bug. Percentages are **basis points**:
1% = 100 bps, 12.5% = 1250 bps.
*Village:* count cowries one by one; never "about a handful".
*Research:* "floating point money problem", "basis points".

### 3.2 The double-entry ledger (the record book in ink)
Every money movement is a **transaction** with at least two **entries**. Debits must equal credits, so
money is never created or lost.
- Tables: `ledger_accounts`, `ledger_transactions`, `ledger_entries`.
- Database **triggers** make entries **append-only**: no editing, no erasing.
- A **deferred constraint trigger** checks each transaction balances before it is saved.
- Balances are **calculated from entries**, never stored, so they can't drift.

*Village:* when a basket moves from the store to Mama's house, the scribe writes "store −1" **and**
"Mama +1" in ink. Mistakes are fixed with a **new** line, never by scratching out an old one.
*Research:* "double-entry bookkeeping for developers", "append-only ledger".

### 3.3 Idempotency (the tally stick)
A request that might be sent twice (a double-click, a network retry, a webhook resent) carries a unique key.
The server remembers keys it has handled and does the work **at most once**.
- Run Now uses `idempotency_key`.
- Webhooks are de-duplicated by `UNIQUE(provider, provider_reference)`.
- Admin Pay salary uses `SIM|ADMIN|<user>|<key>`.

*Village:* the messenger carries a carved stick. If he comes twice with the same stick, the treasurer pays once.
*Research:* "idempotency key API design" (Stripe's article is excellent).

### 3.4 Database transactions and row locks
Steps that must succeed **together** run inside a transaction (all or nothing). `SELECT … FOR UPDATE`
**holds** a row so two requests can't change the same user's money at the same time.
*Village:* only one person may hold the storehouse key at a time.
*Research:* "PostgreSQL SELECT FOR UPDATE", "ACID transactions".

### 3.5 Sessions and cookies
After login, the server creates a random token, stores only its **SHA-256 hash**, and gives the browser the
token in an **HttpOnly, SameSite=Lax** cookie (also **Secure** on https). JavaScript can't read it, which
protects against XSS theft.
*Village:* a wristband. The gate keeps a list of wristband fingerprints, not the wristbands themselves.
*Research:* "HttpOnly cookie", "SameSite cookie", "session vs JWT".

### 3.6 Passwords are hashed with bcrypt
The real password is never stored, only a slow one-way **hash** (cost 12). That's why nobody (us
included) can "recover" a password. It can only be **reset** (`cmd/set-password` for local testing).
*Village:* the blacksmith keeps a wax print of each key, not the key.

### 3.7 Ports and adapters (Appendix B)
Business code talks to **interfaces** (`kyc.Provider`, `payments.Provider`), not to Dojah or Monnify directly.
Each company gets an **adapter**. Swapping providers means writing one new adapter.
- A provider being **down** (`ErrProviderUnavailable`) is treated differently from a provider **refusing** (`ProviderError`).

*Village:* the market has a standard basket size; any weaver whose baskets fit can sell there.
*Research:* "hexagonal architecture", "ports and adapters".

### 3.8 Webhooks, signatures and reconciliation
Monnify **calls our server** when salary arrives.
- We check the **HMAC-SHA512 signature** in the `monnify-signature` header (a forged knock gets 401).
- Then we **ask Monnify's own record** (`VerifyPayIn`) before believing the letter.
- `SIM|` references are allowed only when `ALLOW_SIMULATED_PAYINS=true` (Monnify's simulator blocked us).

*Village:* a messenger says "the harvest arrived". We check the chief's seal, then walk to the store to look.

### 3.9 The split engine
`split.Plan()` is a **pure function** (no database), so it's easy to test.
- Rules run by **priority** (1 first); equal priorities run oldest first.
- Percentages are taken from the **original salary**, rounded **down**.
- A rule that can't be paid in **full** is **skipped**, never part-paid. Later rules still get their turn.

One automatic split per salary (unique index); a **sweeper** retries every minute. **Run Now** shows a
**preview** first and refuses if the balance changed since (`preview_outdated`).

### 3.10 The transfer worker
Bank transfers happen in the background.
- The worker **claims** jobs with `FOR UPDATE SKIP LOCKED` and retries with **backoff** (30s, 1m, 2m … up to 32m).
- Before resending, it **asks Monnify** what happened.
- **Success** → the ledger is settled and the ₦35 fee is booked as PaySplit's expense.
- **Failure** → the ledger is **reversed**: money returns to the salary account.
- Transfers **snapshot** the beneficiary's bank details when created, so editing a beneficiary later can't redirect money already on its way.

### 3.11 Never trust the browser
The browser can hide buttons, but the **server** enforces every rule: login, KYC (`RequireKYCApproved`),
admin (`RequireAdmin`), ownership (another user's id returns **404**), the 100% cap on percentages.
*Village:* the curtain is in the browser; the lock is on the server.

### 3.12 Server data in React: TanStack Query
Each piece of server data has a **query key** (for example `['wallets']`). After a change, we
**invalidate** that key and React Query fetches fresh data. `setQueryData` puts a known answer straight in.
*Research:* TanStack Query docs, "Query Keys" and "Invalidations from Mutations".

### 3.13 Accessibility (WCAG) habits used everywhere
Every input has a `<label>`. Errors are linked with `aria-describedby`. Dialogs use the browser's `<dialog>`
(keyboard focus stays inside, Escape closes). Charts include a hidden table. Status uses words, not only
colours. There's a "Skip to main content" link.
*Research:* "WCAG 2.2 quick reference", "MDN ARIA".

---

## 4. How the code is organised

```
backend/
  main.go                  wiring: config, database, handlers, routes, background jobs
  cmd/simulate-salary      dev tool: send a signed, simulated salary webhook
  cmd/set-password         dev tool: set a new password for a test account
  internal/
    config      reads .env (sandbox guards: no live keys)
    db          connects; runs migrations (SQL files embedded in the binary)
    httpx       JSON helpers, client IP, UUID check
    audit       writes who-did-what to audit_log
    email       Brevo sender (or prints to the terminal)
    auth        sign-up, verify email, login/logout, sessions, RequireUser/KYC/Admin
    profile     country and phone (Nigerian number rules)
    kyc         Dojah adapter, region router, verification handler
    payments    Monnify adapter: accounts, webhooks, transfers, name enquiry
    salary      salary account, payday, recording pay-ins
    webhooks    receives Monnify's webhook
    ledger      double-entry posting and balances
    money       naira formatting
    destinations wallets, beneficiaries, bank list
    rules       split rules (draft/active/paused, 100% guard)
    split       Plan(), engine, Run Now, history
    transfers   worker, admin authorize/resend, reconcile
    activity    unified activity list, CSV export, monthly insights
    admin       admin overview, users, sandbox Pay salary
frontend/src/
  lib/          api client, types, money formatting, plan copy, categories
  components/   layout, ui kit, dialogs, charts, tables
  pages/        one file per screen
docs/BUILD_NOTES.md   (this file)
```

---

## 5. Every API route

| Method | Route | Who | What |
|---|---|---|---|
| GET | `/health` | anyone | server and database alive? |
| POST | `/api/webhooks/monnify` | Monnify (signed) | salary arrived |
| POST | `/api/auth/register`, `/verify-email`, `/resend-verification`, `/login`, `/logout` | public (10/min) | accounts |
| GET | `/api/me` | user | who am I |
| PUT | `/api/me/profile` | user | country and phone |
| GET | `/api/me/settings` | user | everything on Profile & Setting |
| PUT | `/api/me/details` | user | first/last name (locked after KYC), phone |
| PUT | `/api/me/salary-source` | user | employer, monthly salary, payday |
| PUT | `/api/me/notifications` | user | the four email switches |
| POST | `/api/me/password` | user, 5 per 15 min | change password, signs out other devices |
| GET / PUT / DELETE | `/api/me/photo` | user | profile photo (PUT body is the picture itself) |
| POST | `/api/auth/verify-email` | public | `{token}` (link) **or** `{email, code}` (6 digits; also signs you in) |
| POST | `/api/auth/forgot-password` | public, rate-limited | emails a 6-digit reset code (same answer whether or not the email exists) |
| POST | `/api/auth/reset-password` | public, rate-limited | `{email, code, new_password, confirm_password}`; signs out every device |
| GET | `/api/admin/users/{userID}` | admin | one user's header, cards, account and KYC checklist (phone masked) |
| GET | `/api/admin/users/{userID}/view/...` | admin, **GET only** | read-only window: `activity`, `activity/{kind}/{id}`, `insights`, `rules`, `wallets`, `beneficiaries`, `salary-account`, `photo` |
| GET/POST | `/api/kyc` | user (POST 5 per 10 min) | status / verify identity |
| GET | `/api/salary-account` | user | account, balance, payday |
| POST | `/api/salary-account` | KYC-approved | open the account (BVN/NIN re-entry) |
| PUT | `/api/me/salary-day` | user | payday |
| GET | `/api/banks`, `/api/banks/resolve` | user | bank list / name enquiry |
| CRUD | `/api/wallets`, `/api/beneficiaries` | user | destinations |
| CRUD | `/api/rules`; POST `/{id}/activate` (KYC), `/{id}/pause` | user | split rules |
| GET | `/api/splits`, `/api/splits/preview`, `/api/splits/{id}` | user | history, preview, detail |
| POST | `/api/splits/run` | KYC-approved | Run Now (idempotent) |
| GET | `/api/activity`, `/api/activity/export`, `/api/insights` | user | unified activity, CSV, monthly totals |
| GET | `/api/admin/overview`, `/api/admin/users`, `/api/admin/transfers` | admin | admin screens |
| GET | `/api/admin/recent-users?search=`, `/api/admin/recent-payments?search=` | admin | Overview boxes: newest 5 matching + total count |
| GET | `/api/admin/salary-payments?search=&split_status=&from=&to=&page=` | admin | every salary payment + its split result (FR-31) |
| GET | `/api/admin/users/{id}/view/splits[?payment_id=]`, `/view/splits/{id}` | admin | a user's split runs, read-only (FR-32) |
| POST | `/api/admin/users/{id}/pay-salary` | admin, sandbox only | simulated salary (optional `payer_name`) |
| POST | `/api/admin/transfers/{id}/authorize`, `/resend-otp` | admin | OTP approval |

---

## 6. Step log

Each step lists **what**, **why**, **files**, and **how it was tested**.

### Backend foundations
- **Project setup:** Go module, chi router, middleware (RequestID, client IP, Logger, Recoverer), `/health`.
  Neon database; goose migrations embedded with `go:embed`. `.env` is **gitignored**. (We once pushed it by
  mistake: we reset the Neon password and untracked it with `git rm --cached`.)
- **Ledger (00002):** accounts, transactions, entries; append-only and balance triggers; unit tests.
- **Auth (00003):** register (bcrypt 12), email verification tokens (random, stored hashed, expire),
  login/logout with cookie sessions, `audit_log`, rate limit 10/min on `/auth/*`.
  - *Tested:* sign-up, verification email via Brevo, login, logout, 429 after too many tries.
- **Profile:** country `NG` + phone normalised to `+234…`.
- **KYC (00004):** Dojah liveness + BVN/NIN selfie match; only a **masked** id is stored (`222*****222`).
  Sandbox test numbers: BVN `22222222222`, NIN `70123456789`.
- **Salary account (00005):** Monnify reserved account. The user must **re-enter** the BVN/NIN, and it must
  match the masked verified one. Two account numbers (Sterling, Wema).
- **Salary payments (00006) and the webhook:** signature check, reconciliation, simulated pay-ins, the
  `cmd/simulate-salary` tool, "salary received" email.
- **Destinations (00007):** wallets (each has its own ledger account); beneficiaries (10-digit NUBAN, one per
  bank account).
- **Rules (00008):** draft → active → paused; one rule per destination; active percentages ≤ 100%.
- **Split engine (00009):** `Plan()`, automatic split per salary, sweeper, Run Now with preview and
  idempotency, history.
  - *Tested:* the brief's ₦600,000 example → ₦410,000 split, ₦190,000 left.
- **Transfer worker (00010, 00011):** claim, send, check, settle/reverse, emails, admin OTP authorize,
  snapshot of bank details.

### Frontend
- **F1 Auth screens:** landing, sign-up (client checks mirror the server), check email (60s resend
  cooldown), verify email (guard against React StrictMode running effects twice), login (safe `next`
  redirect: no open redirects).
- **F2 App shell and KYC:** top navigation, skip link, 3-step KYC with **webcam selfie**
  (`getUserMedia` → canvas → JPEG), upload fallback, the camera switched off in the effect cleanup.
- **F3 Dashboard v1:** open salary account, payday, Run Now dialog (preview → confirm with idempotency key
  → result), recent splits.
  - Fixed a **clock bug**: history used the laptop's clock vs the database's clock (see §8).
- **F4 My Wallet:** wallet targets, beneficiaries with **live account-name lookup**, safe remove.
- **F5 Split Rules:** form, activate/pause/delete, 100% guard shown, "Try a salary" (a TypeScript copy of `Plan()`).
- **F6 Transactions:** history with paging (`next_before` cursor, `encodeURIComponent` for `+` in times),
  split detail with "left before", transfer references, live refresh while transfers run.
- **F7 Admin transfers:** OTP authorize and resend; **reconcile** when Monnify already closed a transfer.
  - Found and fixed the wrong status endpoint (see §8).

### A1 Admin area (Figma: Admin Login, Overview, Manage Users)
- **What:** a separate `/admin` area with its own login (refuses non-admins), overview stats, the user list
  (search, filters, pages) and **sandbox Pay salary**.
- **Why Pay salary:** it records a salary through the **same code path** as a real Monnify payment
  (`RecordPayIn`), marked `simulated`, so the demo works in the browser without the blocked simulator.
- **Files:** `backend/internal/admin/admin.go`, `main.go`; `AdminLoginPage`, `AdminOverviewPage`,
  `AdminUsersPage`, `RequireAdmin`, `AdminLayout`, `StatCard`, `KycBadge`.
- **SQL ideas:** `COUNT(*) OVER ()` gives the total and the page in one query; `LEFT JOIN LATERAL` fetches
  "the latest X for each user"; `likeEscaper` makes `%` and `_` in searches literal.
- **Admins are never created by sign-up.** The first admin is set in the database by the operator.

### D1 Dashboard to Figma
- **What:** dark hero with a **notification card that shows your next step**, Export (CSV) and Create Wallet,
  the onboarding banner, balance with hide/show, account details window, Split Allocation, Total in Wallets,
  Expected Next Split Run with **fund status**, the **cash-flow chart**, the **salary partition ring**,
  **Recent Activity & Splits** (search and filters), and the Wallets panel.
- **New backend (`internal/activity`):**
  - `GET /api/activity`: one list built from three tables with `UNION ALL`: salary payments (money in),
    wallet allocations (moved inside PaySplit), transfers (money out).
  - `GET /api/activity/export`: the same list as CSV. Cells starting with `= + - @` get a `'` prefix,
    which stops **CSV injection** (a cell running as an Excel formula).
  - `GET /api/insights`: totals per month. `generate_series` creates a row for every month, so empty
    months show as zero. Months are counted in `APP_TIMEZONE`.
- **Charts without a library:** hand-written SVG. The cash-flow chart is **diverging** (wallets up,
  beneficiaries down). The ring uses `stroke-dasharray` to draw arcs. Each chart has a hidden table for
  screen readers.
- **Top bar:** the name pill now opens **account details** (Figma), with **Log out → confirm** (Figma).
- **Differences from Figma, on purpose:**
  - The notification is real (your next step), not "Lorem ipsum".
  - The search and bell icons were left out, because they would be buttons that do nothing.
  - "View Profile" will be added when the Profile page is built.

### T1 Transactions to Figma
- **What:** the Transactions page is now the Figma "Transaction & Splits History":
  - a Reference column, category chips, coloured amounts (green in, blue to a wallet, red out);
  - search, All / Salary / Wallet / Beneficiary filters, and **numbered pages** (‹ 1 2 3 … 10 ›);
  - **Export Statement CSV** in the header, which respects the current filter and search.
- **Receipt ("Transaction Details"):** click any row (here or on the dashboard). It shows the amount and
  status, then the destination, type, bank, masked account, narration, split rule, timestamps, settlement
  and provider references, the fee PaySplit paid, and the failure reason if any.
  - **Export** prints the receipt; the browser's print window can "Save as PDF". A `@media print` rule in
    `index.css` hides everything except `.print-area`.
- **Split runs** kept as a second tab (one row per sharing of a salary) and still open the per-rule detail page.
- **New backend:** `GET /api/activity/{kind}/{id}` reuses the same `itemsCTE`, which already filters by the
  signed-in user, so another user's id simply returns 404 (no IDOR). Extra details come from a small query
  per kind.
  - A retry error on a transfer that later **succeeded** is not shown as a "failure reason".
- **Clean-ups:** `allocationLabel` and the status words moved to `lib/labels.ts`, so component files only
  export components (React Fast Refresh rule). `SelfieCapture` now decides "no camera support" in its
  initial state instead of inside the effect (the React rule against `setState` in effects). Lint is clean.
- **Research:** "SQL UNION ALL", "CSV injection OWASP", "CSS @media print", "React Fast Refresh only export components".

### R1 Split Rules to Figma
- **What:**
  - **Monthly Salary Baseline** header (your latest salary; you can type another amount) with
    **Total Allocated** and **Spend Account Remainder**.
  - A coloured **Allocation Progress** bar, one segment per active rule, with a legend that also shows
    skipped rules and why.
  - **All Salary Rules** table: priority, name and status, destination, method, date created,
    **Allocated This Month**, and icon actions (pause/resume, edit, delete); search and All/Active/Paused/Draft filters.
  - "Try a salary" is now the baseline itself (one place instead of two).
- **Add Rule window:** Figma's **Destination type** first ("Move to Wallet" / "Send to Beneficiary"),
  then a list of only that kind.
- **Backend:** `GET /api/rules` now includes `allocated_this_month_kobo` for each rule, from **one**
  grouped query (`GROUP BY rule_id`) instead of one query per rule (avoiding the "N+1 queries" problem).
  The month starts at local midnight on the 1st (`APP_TIMEZONE`).
  - Wallet moves count when `successful`; bank transfers count while `pending`. A failed transfer's
    allocation is set back to 0 by the worker, so it drops out by itself.
- **Condition and execution mode:** not built in R1; built in **R2** below.
- **Icon buttons and accessibility:** each icon has an `aria-label` that names the rule ("Pause Mama"),
  so a screen reader doesn't just hear "button, button, button".
- **Research:** "N+1 query problem", "SQL GROUP BY", "accessible icon buttons aria-label".

### W1 Destinations (My Wallet) to Figma
- **What:**
  - Page titled **Destinations** with **Wallets / Beneficiary** tabs. The tab is kept in the address
    (`?tab=beneficiaries`), so refresh and Back work.
  - **Coloured wallet cards:** a category icon, the balance, a thick target progress bar with %,
    "Created" date, edit/remove icons and **View wallet**.
  - **Beneficiary cards:** bank, masked account, verified account name, edit/remove.
  - **All Wallet Activity** (or **All Beneficiary Transfers** on the other tab) below, reusing the activity table.
  - **View wallet** opens that wallet's own activity.
- **Backend:** the activity list now carries `destination_id` (the wallet, beneficiary or salary account)
  and accepts `?destination_id=` to show one destination only. An invalid id is ignored rather than causing an error.
- **"Create Wallet" links** (dashboard hero, empty wallets panel) go to `/app/wallets?create=1`, which opens the
  form straight away. Closing it removes `create=1`, so a refresh doesn't reopen it.
- **Money out (wallet → salary account):** a **Move money out** button on each wallet card and in the wallet
  window. This makes Figma's **All / Money in / Money out** switch real.
  - **Endpoint:** `POST /api/wallets/{id}/withdraw {amount_kobo, idempotency_key}`.
  - **Safety:**
    - the user's row is locked (`FOR UPDATE`), so a split and a withdrawal can't spend the same naira at once;
    - the same idempotency key returns the first result and moves nothing;
    - you can't move more than the wallet holds (checked against the ledger balance inside the locked transaction).
  - **Ledger:** one `wallet_to_salary` transaction: **debit** the wallet (it goes down), **credit** the salary
    account (it goes up). The kind was planned in migration 00002 and is used for the first time here.
  - **Migration 00012:** `wallet_withdrawals` (`UNIQUE(user_id, idempotency_key)`) lists withdrawals and
    keeps them once-only.
  - **Activity:** a new kind, `withdrawal`, with direction `return`, shown as "↩ ₦…".
    Filter values: `wallets` (in and out), `wallet` (money in), `withdrawal` (money out).
  - **Side effect, on purpose:** money moved back to the salary account can be split again with Run split now.
    That's the user's choice.
  - Emptying a wallet this way also lets the user **remove** it (the remove check requires a zero balance).
- **Research:** "React Router useSearchParams", "URL as state".

### W2 Destinations: every Figma frame
After getting access to all eight "My Wallet" frames, the rest was built:
- **Wallet detail page** (`/app/wallets/:id`, Figma "Dec Trip Fund"):
  - Available Balance, **Total Allocated** (all money split in), **Total Moved back** (all money moved out), Goal Progress Target;
  - **Linked Rule** with **Reconfigure Rule** (opens the rule form) or **+ Create Rule** if none;
  - **Edit Wallet**, **Move**, and Wallet Transaction History with **All / Allocated / Moved**.
- **Beneficiary detail page** (`/app/wallets/beneficiaries/:id`, Figma "Funke Adebayo"):
  - Total Allocated (sent or on its way; failed and refunded transfers don't count), Linked Rule;
  - the full account number with copy, account name, bank, category, narration;
  - Transfer History.
- **Beneficiary tab as a table:** Recipient / Entity, Bank Name, Account Number, Category, **Next split** (the next
  payday if its rule is active, otherwise why not), view/edit/delete, search, and **All / Active / Paused**
  (the status of each beneficiary's rule).
- **Create New Wallet window (Figma):** Wallet Name, Select Category, Budget Target Amount with
  **No Targeted Amount**, and **Accent Color** (colour swatches; each is a real radio button for keyboards
  and screen readers). The buttons are **Save** and **Create Rule**.
  - **Create Rule** saves, then opens `/app/rules?new=wallet:<id>`, where the rule form opens with that wallet already chosen.
- **Add Recipient/Beneficiary window (Figma):** Bank Name, Account Number with the **verified name and a ✓
  under it**, Select Category, Payment Narration; Save / Create Rule.
  - Figma has no name field, so the display name is the **verified account name**; an optional **Nickname**
    (e.g. "Mama") was kept, because rules and history read better with it.
- **Backend:**
  - **Migration 00013** adds `wallets.accent_color` (allowed values checked by the database **and** by Go).
  - `GET /api/wallets/{id}/summary` and `GET /api/beneficiaries/{id}/summary` return totals and the linked rule.
    The column name in `linkedRule()` is chosen in code (`wallet_id` / `beneficiary_id`), never from user
    input, so building that bit of SQL is safe.
- **React idea: passing information through a mutation.** "Save" vs "Create Rule" is passed as part of
  `mutate({ body, next })`, and `onSuccess(data, variables)` reads it back. That's more reliable than setting
  state just before `mutate`.

### R2 Split rule conditions and execution mode (Figma: Create Split Rule)

**What the Figma window asks for.** Besides the destination and the amount, each rule has two more choices:

| Choice | Options | What it means |
|---|---|---|
| Qualifying-Inflow Condition | Every eligible inflow / Inflow above a minimum / Inflow from a specific sender | **Which payments** the rule runs on |
| Execution Mode | As money comes in / Monthly target | **How much in total** the rule may take in a month |

**Village picture.** Mama's basket gets yams from *every* harvest (every inflow). The school-fees basket only
gets yams when the harvest is *bigger than 50 tubers* (minimum). The church basket only gets yams that came
*from the farm on the hill* (specific sender). And the new-roof basket keeps taking its share each harvest only
*until it has 300 tubers for this moon*, then it stops until the next moon (monthly target).

**Where the logic lives.** All of it is in the pure function `split.PlanFor(rules, base, available, inflow)`
in `backend/internal/split/plan.go`. "Pure" means it only does arithmetic on what it's given: no database,
no clock. That's why it can be tested in milliseconds (`plan_test.go`, 13 tests).

For each rule, in priority order:
1. **Condition.** If the inflow doesn't qualify, skip with `condition_not_met`.
2. **Monthly target.** `left = target − already allocated this month`. If `left ≤ 0`, skip with
   `monthly_target_reached`; otherwise the rule asks for **at most** `left`.
3. **The usual fit check** (R1): not enough money left means skip with `insufficient_funds`, never part-pay.

**"Not applicable" is not "failed".** A rule that didn't qualify did nothing wrong. So those two skip reasons
are counted separately: if *nothing* applied, the split run's status is `skipped` (grey), not `failed` (red).
The transfer worker's status recount (`transfers/worker.go`) ignores them too.

**Where the sender's name comes from.** Monnify's webhook includes `paymentSourceInformation[0].accountName`.
`payments/monnify_webhook.go` reads it into `Event.PayerName`; `salary/payins.go` stores it in
`salary_payments.payer_name`; the engine passes it to `PlanFor`. Names are compared by `SameName`: lowercase,
punctuation removed, word order ignored. For sandbox testing, the admin **Pay salary** window now has an
optional **Sender name** field.

**"This month" is in Lagos time.** The engine gets `Timezone: cfg.AppTimezone`, so a month starts at local midnight on
the 1st, the same as the "Allocated this month" column.

**Files changed:**
- Migration `00014_rule_conditions.sql`: five new columns on `split_rules` + `payer_name` on `salary_payments`.
  The CHECK constraints make sure each choice carries exactly the value it needs (e.g. `min_amount` must have
  `condition_min_kobo`, `any` must not).
- `rules/rules.go`: new JSON fields, validation (defaults `any` / `per_inflow`; stray values cleared), SQL.
  Tests in `rules_test.go`.
- `split/plan.go`, `engine.go`, `manual.go`, `plan_test.go`; `transfers/worker.go`; `payments/*` (payer name,
  plus the transfer-status test now uses the documented `single/summary` route); `salary/payins.go`;
  `admin/admin.go` (`payer_name`); `main.go` (engine timezone).
- Frontend: `RuleForm.tsx` rebuilt to the Figma layout (Rule Name + Priority side by side, destination cards,
  wallet balances in the list, Fix Amount / Percentage switch, Condition and Mode with their extra fields);
  `lib/plan.ts` mirrors `PlanFor`; `lib/labels.ts` (new skip labels, `notApplicable`); `RulesPage.tsx`
  (Condition and Mode columns, "% reached" for monthly targets); `RunSplitDialog.tsx` ("Not applicable");
  `AdminUsersPage.tsx` (Sender name).

**One button: "Activate Split Rule".** Figma has a single button. The form creates the rule (draft), then
activates it. If activation is refused (for example, percentages would pass 100%), the rule stays a **draft**
and the window says why, so nothing is lost. Editing a rule shows **Save changes** instead.

**Why the preview on the Rules page can't check senders.** The baseline preview has no real payment, so
there's no sender. Sender rules show "(only for payments from …)" there instead of an amount.

**How to test:**
1. Create a rule with *Inflow above a minimum* = ₦1,000,000. Pay a ₦600,000 salary from Admin → the rule shows
   *Not applicable · Condition not met* in the split detail.
2. Create a rule with *Monthly target* = ₦50,000 at 10%. Pay ₦600,000 twice: the first time it takes ₦50,000
   (capped from ₦60,000), the second time *Monthly target reached*.
3. Create a rule *From a specific sender* = "Talent Nation Ltd". Pay salary with Sender name "talent nation, ltd"
   → it runs. Pay with no sender name → it's skipped.

**Research:** "pure functions unit testing", "PostgreSQL CHECK constraint", "Monnify webhook
paymentSourceInformation", "time zones month boundary".

### P1 Profile & Setting (Figma 6187:45479)

**What's on the screen and where each part comes from:**

| Figma part | Built as | Data |
|---|---|---|
| Photo, name, "Tier 2" | Avatar + tier line | Tier 1 = email verified; Tier 2 = identity (KYC) approved |
| Account ID + copy | `USER` + first 8 characters of the user's UUID | worked out, not stored |
| Member since | month and year of sign-up | `users.created_at` |
| Change profile photo | file picker → shrink to 256×256 JPEG in the browser → `PUT /api/me/photo` | `user_photos` table |
| Account Details (number, name, bank, copy) | salary account card | `/api/salary-account` |
| Wallets list with › | each row links to the wallet page | `/api/wallets` |
| Here to help → Contact support | `mailto:` link | `VITE_SUPPORT_EMAIL` in `frontend/.env.local` |
| Personal details | form: names, email (read-only), phone with +234 | `PUT /api/me/details` |
| Salary Income Source | employer, monthly salary (NGN), payday (1st–31st) | `PUT /api/me/salary-source` |
| Notifications tabs + switches | Email tab: 4 real switches. Push/SMS tabs: say they aren't available yet | `PUT /api/me/notifications` |
| Security → Change password | dialog: current, new, confirm | `POST /api/me/password` |

**Why some fields are locked.**
- **Names after KYC.** Once your ID has confirmed your name, changing it would let someone verify as one
  person and then become another. Village picture: the chief has stamped your name on the land paper;
  you can't rub it out yourself. Locked when KYC is `approved` or `pending_review`.
- **Email.** It's how you sign in, and changing it safely needs a confirmation email to the new address.
  Not built (see §7).

**The four email switches** each guard one email the app really sends:
salary received (`salary/payins.go`), split summary (`split/engine.go`), transfer receipt and transfer
failed (`transfers/worker.go`). Each of those places reads the switch in the same query that loads the
user's email, so there's no extra trip to the database. **Security emails (password changed) are always
sent**, whatever the switches say: if a thief changes your password, you must find out.

**Why Push and SMS tabs say "not available yet".** We don't send push or SMS, and a switch that does
nothing is a lie to the user. The tabs are there (as in Figma) with an honest message.

**Changing the password, step by step** (`auth/password.go`):
1. Check the current password with bcrypt (wrong → "Your current password is incorrect", and an audit entry).
2. Check the new one with the same rules as sign-up, and that it differs from the current one.
3. In one database transaction: save the new hash and `password_changed_at`, and **delete every other
   session** (other devices are signed out; this one stays signed in).
4. Email the user. Rate limit: 5 tries per 15 minutes per user, so a stolen session can't guess forever.

Village picture: changing the lock on your hut. You must open the old lock first, and every spare key you
handed out stops working.

**The photo, safely** (`profile/photo.go`):
- The browser crops and shrinks it first (`lib/photo.ts`), so it's about 20 KB.
- The server **doesn't trust** the browser's label. It looks at the bytes (`http.DetectContentType`) and
  decodes the picture header (`image.DecodeConfig`). Only real JPEG/PNG up to 300 KB and 2048×2048 is accepted.
- It's stored in Postgres (`BYTEA`), so there's no extra storage service to sign up for or pay.
- `/api/me` now returns `photo_version` (the time of the last change). Pages load
  `/api/me/photo?v=<version>`, so the browser can cache it for a year and still shows a new photo straight away.
- Served with `X-Content-Type-Options: nosniff`, so a browser never treats it as anything but an image.

**Monthly salary is used elsewhere:** the Split Rules page uses it as the example salary when no salary has
arrived yet.

**Files:**
- Migration `00015_profile_settings.sql`.
- New: `profile/settings.go`, `profile/photo.go`, `profile/settings_test.go`, `auth/password.go`.
- Changed: `auth/session.go` (`photo_version`), `main.go` (routes; rate limits use the existing `perUserKey("password:")` / `perUserKey("photo:")`),
  `salary/payins.go`, `split/engine.go` (also: emails now say "not applied" for condition/monthly-target
  skips), `transfers/worker.go`, `cmd/set-password` (records `password_changed_at`).
- Frontend new: `pages/ProfilePage.tsx`, `components/Avatar.tsx`, `components/CopyButton.tsx`,
  `lib/photo.ts`, `frontend/.env.example`.
- Frontend changed: `App.tsx` (`/app/settings`), `AccountMenu.tsx` (photo + "Profile & Settings" button),
  `lib/api.ts` (can send a picture), `lib/types.ts`, `RulesPage.tsx`.

**Not taken from Figma:** a "Visa / Mastercard" card list component (6412:11313). PaySplit has no
cards, so it isn't used on this screen.

**Research:** "bcrypt compare", "invalidate sessions on password change OWASP", "canvas toBlob resize image",
"http.DetectContentType", "ARIA switch role", "ARIA tabs pattern".

### C1 Setup Checklist: "Configure your Salary Partitions" (Figma 6113:34494, 6142:38264, 6148:38951, 6156:39916)

**What it is.** A four-step window that walks a new user through everything needed before their
first salary arrives:

| Step | Figma title | What it does | Buttons |
|---|---|---|---|
| 1 Income | Salary Income Source | employer, monthly salary, payday | Skip · Next |
| 2 Wallets | Create First Wallet | creates a wallet | Go Back · Next |
| 3 Recipients | Create First Recipient/Beneficiary | adds a bank recipient (name checked live) | Go Back · Create Split Rule |
| 4 Rules | Create First Split Rule | creates **and switches on** the first rule | Complete Setup & Launch Dashboard |

Steps 2 and 3 have a "Skip this step" link when it makes sense (you already have wallets, or you only
want wallets). Completed steps in the step bar are buttons, so you can jump back.

**When it appears.** On the dashboard, once identity is verified, the salary account is open, and **no
rule is active**. It opens by itself the first time. If closed, a blue "Configure your Salary Partitions"
banner offers it again. "Closed" is remembered in the browser (`lib/setup.ts`, `localStorage`), wrapped in
`try/catch` because browser storage can be blocked; then the wizard simply offers itself again.

**One form, many places (the big idea of this step).** The wallet, recipient, rule and salary forms
already existed as windows. Copying them into the wizard would mean two copies to keep in step. Instead
each form was split in two:
- `WalletFields`, `BeneficiaryFields`, `RuleFields`, `SalarySourceFields`: just the fields and saving.
- `WalletForm`, `BeneficiaryForm`, `RuleForm`: the window around them, as before.

The buttons are passed in as a list (`lib/forms.ts`, `components/FormActions.tsx`). A button with
`next: "rule"` saves and then tells the parent which button was pressed; a button with `onClick` doesn't save
(Cancel, Go Back, Skip). Village picture: the same clay pot is used for water at home and for palm wine at
the festival. You don't make a new pot, you just change what you do with it after filling it.

`RuleFields` has a `simple` switch: the wizard hides "condition" and "execution mode", as in Figma, and the
defaults are used (every inflow, as money comes in).

**Left out on purpose:** the "Link Account / Add a payment method" step (Figma 6138:36796: debit card number,
CVV, PIN). It's greyed out in the design and not in the other frames' step bar, and collecting card details
would make PaySplit handle card data (PCI-DSS rules). Salary arrives by bank transfer into the dedicated
account, so no card is needed. A sixth frame (6142:37575) couldn't be viewed because of the Figma plan's call
limit. It's most likely this step's "link a bank account" variant.

**Files:**
- New: `components/SetupWizard.tsx`, `components/FormActions.tsx`, `components/SalarySourceFields.tsx`,
  `lib/forms.ts`, `lib/setup.ts`.
- Changed: `WalletForm.tsx`, `BeneficiaryForm.tsx`, `RuleForm.tsx` (split into fields + window),
  `ProfilePage.tsx` (uses `SalarySourceFields`), `AppHome.tsx` (banner + wizard), `lib/money.ts` (`ordinal`).
- No backend changes: the wizard uses the same API routes as the normal pages.

**How to test with an account that already has rules:** pause every active rule on Split Rules, then open the
dashboard. In a private window it opens by itself; otherwise click **Start setup**.

**Research:** "React component composition", "render props vs config props", "wizard stepper accessibility
aria-current step", "PCI DSS scope card data".

### AN1 Analytics (Figma 6211:49392). **Removed in S3**: the frame is greyed out in Figma

**Four cards** for a chosen period (this month, last month, last 3 months, this year). The numbers come from
`GET /api/analytics` (`activity/analytics.go`):

| Card | Big number | Small print |
|---|---|---|
| Total Confirmed Inflow | salary received in the period | "From N incoming payments", and "% Split" (payments the split has run on) |
| Total Funds Distributed | wallet moves + **successful** bank transfers | "% ratio" of the inflow; money still on its way is shown separately |
| Rule Execution Success | settled ÷ (settled + failed) | "N held · N condition skips", "N Settled" |
| Monthly Target Attainment | monthly-target rules that reached their target this month ÷ all of them | "1 of 2 Met" |

**Why "condition skips" don't lower the success rate:** a rule that didn't apply (wrong sender, below the
minimum, target already reached) did its job correctly by staying quiet. Only real failures (failed transfer,
not enough money) count against it. **Held** transfers aren't counted either way until they finish.

The chart and the partition ring reuse `/api/insights`. The chart has its own "Last 6 / 9 / 12 months" choice.
`periodBounds` is a pure function with a test: the month starts at midnight Lagos time, not UTC.

How to reach it: the **Analytics** button on the dashboard (Figma's top menu has only four items, so it isn't added there).

### AD2 Admin: one user's page (Figma 6497:6526, 6560:14249, 6560:15035, 6560:16571, 6634:6464)

From **Manage Users**, the **eye** icon opens `/admin/users/<id>`: a header, four cards (wallets and their total
balance, beneficiaries and categories, active rules, payday) and five tabs:
**Transactions · Split · Wallets · Beneficiary · Profile & Verification**.

**The big idea: a read-only window.** The admin needs to see exactly what the user sees: their activity, rules,
wallets and recipients. Writing admin copies of all those lists would double the code. Instead,
`admin/view.go` adds a middleware, `ViewAs`, on `/api/admin/users/{userID}/view/...`. It:
1. runs only after `RequireUser` + `RequireAdmin`;
2. **refuses everything except GET** (405 "read_only"), so nothing can be changed through it;
3. loads the chosen user (role `user` only, never another admin) and swaps the "who is asking" slip
   (`auth.WithUser`), so the user's own list handlers answer with that user's data.

Village picture: the chief may be shown around your hut to check all is well, but isn't handed your hoe or your
cooking pot. Looking is allowed; touching is not.

**Privacy:** the phone number is masked (`+234 803 ••• 1928`), the ID number was already stored masked, and each time
an admin opens a user, `admin.viewed_user:<id>` is written to the audit log.

**Not built from Figma:** the eye and bin icons on each beneficiary row. A bin would let an admin delete a user's
recipient, which an admin should not do silently. The page is deliberately read-only.

**Frontend:** `pages/AdminUserPage.tsx`. `ActivityTable` and `ReceiptDialog` gained an `apiBase` prop (`''` for
the user, `/admin/users/<id>/view` for the admin), and it is part of the cache key so the two never mix.

### AD3 Admin Settings (Figma 6464:20118)

`/admin/settings`: the admin's card (photo, name, email as account ID, created date, **Sign Out**), personal
details, and an **inline** change-password form, as in Figma. The forms were moved out of the Profile page into
`PersonalDetailsForm.tsx` and `ChangePasswordForm.tsx`, so users and admins share one copy. Admins may leave the
phone empty (users need it for KYC). The server decides that from the role, never from the browser.
The admin's name pill in the top bar now shows their photo and opens Settings.

**Files (AN1–AD3):**
- Backend new: `activity/analytics.go` (+ test), `admin/view.go` (+ test).
- Backend changed: `auth/session.go` (`WithUser`), `profile/settings.go` (phone optional for admins), `admin/admin.go`
  (`{userID}` route name), `main.go` (routes).
- Frontend new: `pages/AnalyticsPage.tsx`, `pages/AdminUserPage.tsx`, `pages/AdminSettingsPage.tsx`,
  `components/PersonalDetailsForm.tsx`, `components/ChangePasswordForm.tsx`.
- Frontend changed: `App.tsx`, `AdminLayout.tsx`, `AdminUsersPage.tsx` (eye link, breadcrumb), `AppHome.tsx` (Analytics
  button), `TransactionsPage.tsx` (`?tab=splits`), `ActivityTable.tsx`, `ReceiptDialog.tsx`, `Avatar.tsx`, `ProfilePage.tsx`, `lib/types.ts`.

**Research:** "middleware pattern Go", "principle of least privilege", "read-only admin impersonation audit",
"KPI definitions success rate denominator".

### S1 Sign-in windows, landing page and onboarding (Figma: Authentication section, Landing Page, "Financial", KYC modal)

**Landing page** (`components/LandingContent.tsx`, Figma 6418:11594 on the "Landing Page" tab): dark page,
logo, About PaySplit / Blog / Contact, Login → and Get Started →, the headline "We automate salary partitions that
ignite financial clarity.", App Store / Google Play badges, and a laptop showing the dashboard (drawn in code).
**Agreed with the project owner:** the three menu items and the store badges are shown exactly as in Figma but
are not links, because those pages and a mobile app don't exist.

**The sign-in windows float over the landing page** (`components/AuthShell.tsx`), as in Figma. The page behind
is dimmed and `inert` (can't be clicked or tabbed into; screen readers skip it).

| Figma window | What it does now |
|---|---|
| Welcome back! | email, password, **Remember for 30 days**, **Forgot password** (all real) |
| Create an account | names, email, password; then the **Terms** window (tick box required) |
| Please check your email | six boxes for the **6-digit code**; paste works; resend with a 60-second wait |
| Welcome to PaySplit, Paul | shown once after the code is accepted (and to any unverified user the first time) |

**"Remember for 30 days", for real** (`auth/session.go`): ticked → a 30-day cookie that survives closing the
browser. Not ticked → a browser-session cookie, and the server refuses it after 12 hours anyway.

**6-digit codes, safely** (`auth/codes.go`, new table `email_codes`):
- random from `crypto/rand`, kept as a hash mixed with the user id (a leaked database shows no usable codes);
- 15 minutes to live; **5 wrong guesses and the code is dead**; a new code cancels the old one;
- compared in constant time; the wrong-guess counter is saved outside the main transaction, so it can't be
  rolled back;
- the same "wrong or expired" answer whether or not the email exists (no account fishing).
The email still contains a link too, so `/verify-email?token=` keeps working.

Village picture: the code is a message carried by a runner. It's good for one use, it expires before the
next market day, and a stranger gets five guesses before the message is burned.

**Forgot password** (`auth/reset.go`): email → code → new password. On success every session is deleted (whoever
had the old password is out everywhere), and a confirmation email is sent.

**Terms**: sign-up is refused without `accept_terms`, and the time is stored in `users.terms_accepted_at`
(proof of consent). Short, honest `/terms` and `/privacy` pages describe what PaySplit really does.

**Why sign-up keeps a password box (Figma has none):** Figma's Login window asks for a password, so the user needs
one from somewhere. Asking at sign-up is the simplest honest way.

**Dashboard:**
- **Complete Onboarding** card (Figma "Financial"): progress ring + Signup ✓ / Complete KYC / Setup Checklist,
  each with a real Start button. It replaces the two blue banners and disappears when all three are done.
- **Identity Approved** window appears on the KYC page the moment verification passes.
- **Account window** (name pill): photo, tier, **Switch Account** (when the salary account has more than one bank
  number), number with copy, account name, bank, currency; Log out and Profile & Settings.

**Admin login** gained the same Remember / Forgot password (the gap noted in §7 is closed).

**Files:** backend `auth/codes.go` (+test), `auth/reset.go`, `auth/register_test.go`, `auth/handler.go`,
`auth/session.go`, `main.go`, migration `00016_auth_codes.sql`. Frontend `LandingContent.tsx`, `AuthShell.tsx`,
`CodeInput.tsx`, `OnboardingCard.tsx`, `WelcomeDialog.tsx`, `AccountMenu.tsx`, `lib/setup.ts`, pages `Landing`,
`Login`, `Signup`, `CheckEmail`, `ForgotPassword`, `ResetPassword`, `LegalPage`, `KycPage`, `AppHome`,
`AdminLoginPage`, `App.tsx`.

**Research:** "OTP brute force protection attempts", "crypto/rand vs math/rand", "constant time compare",
"HTML inert attribute", "session cookie vs persistent cookie".

### S2 Figma fidelity pass (every remaining frame checked against Figma)

The project owner asked that nothing be added or changed outside the Figma design. After viewing every frame
that had been missed, the following were put back to the design:

| Where | Now matches Figma |
|---|---|
| Landing page | rebuilt to frame 6418:11594 (see S1); extra sections and footer removed |
| Dashboard | **Complete Onboarding banner** restored (frame 6510:11399); its button opens the **Complete Onboarding** card (6510:10395) |
| Dashboard hero | notification is a **stack of cards with dots** and a **View ›** link (6229:51884): the next step, then the latest splits |
| Dashboard | the extra "Analytics" button removed; Analytics opens from the **Split Allocation** card's › |
| Account window (6170:43191) | photo, name, "Tier 1/2"; Account Number + copy; Account Name; Bank Name; **Log Out / View Profile** |
| Sign out window | "Sign out of Paysplit?" text exactly as Figma |
| Identity Approved (6101:33210) | rays, tick, one button **Continue to Setup Checklist** (opens the setup wizard) |
| Welcome window | same rays layout, title under the tick, no title bar |
| Transaction Details (6517:13016) | only the four Figma rows + **Export** (a failed transfer also shows its reason) |
| KYC (6096:31261, 6101:32131, 6101:32605) | Previous bar, ID illustration and tick marks, Figma titles and texts, "Select Verification Region", BVN / NIN tabs, **Verify BVN**, round camera frame, **Take shot** |
| Setup wizard | **5 steps** with **Link Account** (see below); the extra "Skip this step" links removed |
| Admin user → Split tab | the extra Status column removed |
| Admin Settings | "Super Admin" under the name |

**Agreed exceptions** (Figma would not work as drawn; the owner chose these):
- **International ID** (passport / driver's licence) is shown but disabled, "not available yet": the provider only
  verifies Nigerian BVN/NIN.
- **Skip step** on KYC is left out: skipping identity checks would let unverified people move money.
- **Link Account** (step 2 of the wizard) is shown with both options disabled and a note; **Skip** moves on.
- Sign-up keeps a password; the landing page links are not clickable; the forgot-password windows were added (S1).
- The camera's "Upload a photo instead" appears only when the camera is blocked or missing, so nobody gets stuck.
- The KYC frame "Verify BVN" with a phone code (6101:32361) is greyed out in Figma and isn't built.

**Lesson:** read the design, not the file's structure. Two frames were misread from metadata (6170:44337 is the
**Sign out** window, not a Terms window). When a frame can't be opened, say so and ask, instead of guessing.

### S3 Top-bar search and bell, admin icons, "Destination", Analytics removed

- **🔍 and 🔔 in the top bar** (Figma "Navigation → Utilities → Search / Notifications", 40×40), for users and admins
  (`components/TopBarTools.tsx`). Figma has no separate design for what they open, so they use what already exists:
  - **Search** opens a small box; Enter jumps to the page's own search (users: Transactions; admins: Manage Users)
    with the words filled in.
  - **Bell** lists the same notifications as the dashboard card (`lib/notifications.ts` is shared by both): the
    next step, then the latest splits. For admins: users not yet verified, and transfers waiting for approval.
    A blue dot means there's something to see. Escape or a click outside closes it.
- **"Destination"** is the top-menu name for the wallets & beneficiaries page, as in most Figma frames.
- **Admin login footer**: "PaySplit 2026 · Terms of use · Privacy Policy" (Figma).
- **Admin → user → Beneficiary tab**: the 👁 (details) and 🗑 (delete) icons from Figma. Deleting reuses the
  user's own delete route through `admin.ActAs`, a sibling of `ViewAs` that is mounted on **that one DELETE route
  only** and writes the admin's id to the audit log. A recipient with a split rule can't be deleted (same rule as
  for the user).
- **Analytics removed:** the Analytics frame is greyed out in Figma (like the Link Account step), so it isn't part
  of the final design. Page, route, API and types were deleted; Split Allocation's › goes to Split Rules again.
- **Removed to match Figma (owner's decision):**
  - Split rule **condition and execution mode** are no longer on screen (Create Split Rule window and rules table,
    plus the "#" column). The engine still supports them; every rule uses the defaults "every inflow" and
    "as money comes in" (see R2 for how they work).
  - the **Admin** link in the user's top menu (admins use /admin);
  - the **Split runs** tab on Transactions, and with it the split-run detail page;
  - the **Terms tick box** at sign-up (the server no longer asks for `accept_terms`; `terms_accepted_at` stays empty).
    The Terms / Privacy pages remain for the admin login footer links.
- **Files to delete by hand** (the tools here can write files but not delete them):
  `frontend/src/pages/AnalyticsPage.tsx`, `frontend/src/pages/SplitDetailPage.tsx`,
  `backend/internal/activity/analytics.go`, `backend/internal/activity/analytics_test.go`.
- **Kept on purpose:** the admin **Transfers** tab (not in Figma). Without it, sandbox bank transfers waiting for
  Monnify's one-time code could never be approved.

### S4 Admin Overview and Manage Users matched to Figma; tick boxes; phone country code

**Why:** a line-by-line check of the admin screenshots showed the Overview and Manage Users list still differed
from Figma. These changes close every gap found. Owner's decisions are marked ✔.

- **Overview cards:** Figma's small text ("Enrolled Employees" + "Browse/view all", "Pending compliance ID review",
  "disbursed to N employees") and the › on each card. The › on Verified / Pending opens Manage Users already
  filtered (`/admin/users?filter=verified`).
- **Counts are employees only:** admins are left out of every count and list (Figma counts "employees").
- **Recent Users box:** Search box, columns Employee · Joined · Verification · Status · Action (👁 opens the user),
  footer "Showing 5 of N activity entries" + "View Full List ›".
  - ✔ **Status shows "Active"** for everyone: PaySplit has no way to suspend an account.
- **Recent Salary payment box:** Search box, columns Employee · Pay ID · Status ("Completed") · Amount · Action.
  - **Pay ID** is `pay-sal-` + the first 4 characters of the payment's id (Figma "pay-sal-8374"). The long
    provider reference is still on the receipt.
  - **⬇ (download)** opens that salary's receipt (the same "Transaction Details" window users see), whose Export
    button saves it as a PDF. It reads through the admin's read-only `ViewAs` window, so nothing new can change data.
  - ✔ **"View Full Ledger ›"** goes to Manage Users: Figma has no ledger screen, and Manage Users already shows each
    employee's "Total Amount paid".
- **Search for the two boxes** needs the server (5 rows on screen, but the search covers everyone), so there are two
  new routes, `GET /api/admin/recent-users?search=` and `/recent-payments?search=`. Each returns the newest 5
  matches and the total count (`COUNT(*) OVER ()`, the same trick as the users list).
- **Manage Users list:** title "All Employee", Figma's column names and small table text, "BVN + Biometrics ID",
  "Providus Bank / PaySplit", numbered pages (‹ 1 2 3 … ›), "Showing 10 of N activity entries".
  - **"Paid"** (green) replaces the Pay salary button when the employee already received a salary this month.
    "This month" is counted in Lagos time (`date_trunc('month', now() AT TIME ZONE 'Africa/Lagos')`).
  - ✔ **"Salary Amount" is the expected salary** the employee entered (same as Profile → Other Details), not the
    last payment. The Pay salary window starts with that amount.
  - Removed the "Admin" badge and the "sandbox payments are off" note (not in Figma).
- **Admin top bar:** removed the "Admin" badge, "My account" and "Log out" (not in Figma). Sign Out is on the
  Settings page, as Figma shows. The Transfers tab stays (S3).
- **Tick boxes** (✔ "based on Figma"): every table Figma draws with a tick-box column now has one: both Overview
  boxes, the activity tables (user Transactions, admin Financial Activity and Wallet activity), the admin user's
  Split and Beneficiary tabs. The header box ticks every row on screen. Figma shows no action for ticked rows, so
  ticking only marks them (`components/TickBox.tsx`, `lib/ticks.ts`). Manage Users has none, as in Figma.
- **Dates in tables** now read like Figma: "Nov 21, 2025 | 12:00PM" (`formatDateTime`), "Nov 21, 2025" (`formatDate`).
- **Admin user page:** removed the "Employer" row (not in Figma); the selfie line says "by: Automated Liveness AI";
  the wallet progress bar is Figma's dark striped bar with a round knob.
- ✔ **Phone country code picker** (Figma "+1 ▾") on Personal details (user Profile and admin Settings).
  Nigeria (+234) is first; the list is in `frontend/src/lib/phone.ts`. The server (`profile.NormalizePhone`) keeps
  Nigerian numbers exactly as before and accepts other countries as `+<code><number>`, 8 to 15 digits in all (the
  world standard, E.164). The KYC step's phone question stays Nigeria-only, because KYC is Nigeria-only.
- ✔ **"Run split now" removed** from the dashboard (not in Figma). Splits still run by themselves when salary
  arrives. File to delete by hand: `frontend/src/components/RunSplitDialog.tsx` (nothing uses it now).
- **User's Split Rules page** (checked against a new Figma screenshot):
  - tick boxes added to the "All Salary Rules" table;
  - the destination reads like Figma: "Mrs. Funke Adebayo (GTBank)" for a person, "(wallet)" for a wallet;
  - removed the status pill after each rule's name (not in Figma; the first action icon still shows pause ⏸ or
    play ▶, and the All / Active / Paused filter shows status);
  - footer is "Showing N of M activity entries" (the longer explanation is gone; R2 still explains the rules);
  - Create Split Rule window: no "1 runs first" hint under Priority, and no label or hint text around the amount
    box (`TextField hideLabel`: hidden on screen, still read by screen readers).
- **Dashboard windows** (account window, "Sign out of Paysplit?", Complete Onboarding) were checked against Figma:
  already built (see S1, S2).
- **Beneficiary detail page** (Destinations → a person; checked against Figma):
  - Transfer History: tick boxes, **no search box**, and a ⬇ at the end of each row (opens the receipt, whose
    Export saves it). `ActivityTable` gained `hideSearch` and `rowIcon="download"` for this.
  - removed the **Edit** button at the top (not in Figma; a beneficiary is still edited from the Destinations list);
  - "Total Allocated" has Figma's ›, which jumps down to Transfer History; its note is "Cumulative salary split";
  - Linked Rule card: "Allocation Method & Value", no status pill, "Last Modified: Nov 21, 2025";
  - account number in the normal font; "Narration:".
- **Destinations page** (Wallets and Beneficiary tabs, checked against Figma):
  - wallet cards: Figma's striped bar with a knob (`components/TargetBar.tsx`, shared with the admin Wallets tab),
    a dashed line above "Created: Dec 23 2026 · View wallet →";
  - "All Wallet Activity" now sits inside the same panel as the cards, as in Figma;
  - beneficiary table: tick boxes, small text, plain account number, grey outlined category chip, "Nov 25th" for the
    next split ("—" when no active rule), no account-name second line, "Showing N of M activity entries".
- **"Are you an admin? Sign in as admin"** under the user sign-in form (owner's request; not in Figma), so admins can
  find `/admin/login`. Signing in there still checks the role on the server.
- **Fix: "Start" on Setup Checklist did nothing visible** (before the salary account exists). It was a jump-link to
  `#salary-account`, but the onboarding window stayed open on top. Now it closes the window, scrolls to the
  "Open salary account" box (`scroll-mt-24` keeps it below the top bar) and puts the cursor in the BVN box.
  Tested in a real browser with Playwright.
- **"Paid" is clickable** (found while testing the live site): Figma's green "Paid" hid the Pay salary button, so an
  employee could not be paid twice in one month for testing. "Paid" still looks the same, but clicking it opens the
  Pay salary window, which notes that the employee was already paid this month.
- **All full activity tables** (Transactions, Transfer History, admin Financial Activity and Wallet activity) now
  use Figma's small one-line rows: long destinations and dates end in "…" (hover shows them whole). The dashboard's
  short list keeps its larger text.

### D1 Deployment: Neon + Render + Vercel

**Why these three (all free):** Neon already held the database. Render runs the Go server. Vercel serves the React
pages. None of it needs Docker on the laptop: Render builds Go itself ("native Go" runtime). We tried a Dockerfile
first and dropped it: it added nothing, because the time-zone data is already built into the program
(`_ "time/tzdata"` in `main.go`).

**How the pieces talk:**
- The browser only ever talks to **Vercel** (`https://paysplit-eta.vercel.app`).
- `frontend/vercel.json` passes every `/api/...` request on to Render (`https://paysplit-3q0u.onrender.com`),
  and sends every other address to `index.html`, so refreshing `/app/rules` doesn't show "404".
- Because the browser sees one website, the sign-in cookie is an ordinary first-party cookie: no CORS settings,
  no third-party cookie problems. `APP_URL` starts with `https://`, so cookies are marked Secure.
- Monnify's webhook goes straight to Render: `https://paysplit-3q0u.onrender.com/api/webhooks/monnify`.
- Migrations run by themselves when the server starts.

**Render settings:** Language Go, Root Directory `backend`,
Build `go build -tags netgo -ldflags "-s -w" -o app .`, Start `./app`, Health Check `/health`, Free instance.
Environment: the names in `backend/.env.example` (values typed into Render only, never committed), plus
`APP_URL=https://paysplit-eta.vercel.app`, `APP_TIMEZONE=Africa/Lagos`, `TRUSTED_PROXY_HOPS=4`,
`ALLOW_SIMULATED_PAYINS=true` (sandbox "Pay salary" for the demo; Monnify must still be a sandbox address).

**Vercel settings:** Framework Vite, Root Directory `frontend`, env `VITE_SUPPORT_EMAIL`.

**TRUSTED_PROXY_HOPS = 4, measured, not guessed.** A request passes: visitor → Vercel → Cloudflare → Render.
Each adds an entry to `X-Forwarded-For`. With the first guess (2), the audit log showed Cloudflare addresses
for everyone, which would make all visitors share one sign-in rate limit. A temporary switch
(`LOG_FORWARDED=true`, logs the list on `GET /api/me`) showed four entries with the visitor 4th from the right.
After setting 4, the chosen address matched the visitor's real IP. The switch was then removed from Render
(the code stays, off by default). Known limit: someone calling Render directly (skipping Vercel) could still
write their own entries into that list; acceptable for a sandbox project.

**Free-plan behaviour:** Render sleeps after ~15 minutes without visitors; the first request then takes up to a
minute. Open `/health` before a demo.

**Webhook test:** Monnify's sandbox bank simulator (websim) is blocked from our network, so the live webhook was
tested with `cmd/simulate-salary -url https://paysplit-3q0u.onrender.com/api/webhooks/monnify`: a
Monnify-shaped message sealed with the sandbox secret key (HMAC-SHA512, `monnify-signature`), reference `SIM|…`.
The live server answered 200, recorded the salary and ran the split.

**Found by a real tester:** KYC said "not available for your country" on the live site. Cause: Render was missing
`DOJAH_APP_ID` / `DOJAH_SECRET_KEY`, and `main.go` only adds the Nigerian provider when both are set, so the router
had no provider for "NG". Fix: add the keys in Render. The message was misleading, so `kyc/handler.go` now answers
503 "Identity verification is temporarily unavailable" for a supported country with no provider, and logs which
settings to set. *Lesson:* a setting that's missing in one environment should fail loudly, not look like a user
problem; compare every name in `.env.example` with the host's settings after deploying.

**Fix: empty destination list was a dead end** (found while testing live). In Create Split Rule, a user with no
beneficiaries saw only "No beneficiaries yet". The hint under the box now links to **Add a beneficiary** / **Create a
wallet** (`/app/wallets?tab=beneficiaries&create=1` or `?create=1`), which opens the add form at once; after saving,
its **Create Rule** button returns to the rule form with the new destination chosen (`?new=beneficiary:<id>`).
`SelectField`'s `hint` now accepts a link (`ReactNode`).

**Checked after deploy:** "Allocated This Month" showing ₦20,000 on a ₦5,000 rule is correct: the rule was
₦15,000 for the first salary of the month and ₦5,000 for the second (confirmed from `split_allocations`).

### PRD1 Admin pay-in review, split result and Salary Payments (PRD FR-30, FR-31, FR-32)

**Why:** a check against the PRD (v1.2) found admin requirements the Figma doesn't show. The owner chose to build
these "Must have" items even though the screens aren't in Figma:

- **FR-32, before paying:** the Pay salary window (now `components/PaySalaryDialog.tsx`) shows the employee's salary
  account and **active split rules in priority order** (destination, method, value), read through the admin's
  read-only view (`/admin/users/{id}/view/rules`).
- **FR-32, after paying:** the window shows **the split that salary started**: each rule's requested and allocated
  amount, destination, status (with the skipped reason), what's left on the salary account, and the overall status
  (`components/SplitRunResult.tsx`). The split starts a moment after the salary is recorded, so
  `lib/splitRun.ts` asks again every 2 seconds (up to 40 s) using `GET /api/splits?payment_id=`.
- **New admin view routes:** `/admin/users/{id}/view/splits` and `/view/splits/{id}`: the user's own split-history
  handlers through the existing read-only `ViewAs` window (GET only, audited like the others).
- **FR-31:** new page **Salary Payments** (`/admin/salary-payments`, API `GET /api/admin/salary-payments`): every
  salary payment, newest first, searchable by employee/email/Pay ID/reference, filterable by date range (whole days
  in Lagos time) and split result (including "not run yet"), 10 per page. Each opens a window with the provider
  reference, the account (last 4 digits only) and the split result. Linked from the Overview ("View Full Ledger"
  and the Total Salary Paid card's ›).
- **FR-30:** Manage Users shows why an employee can't be paid ("Not verified", "No salary account", "Sandbox
  pay-ins off") instead of just hiding the button.
- **Not done (owner's choice):** FR-32's "through the payment provider". The Pay salary button still builds the
  pay-in event inside the server and records it with the same code a webhook uses; Monnify's simulator is blocked
  from our network.

---

## 7. Decisions, trade-offs and known gaps

- **Monnify instead of Paystack.** Paystack test mode returned `403 feature_unavailable` for dedicated
  virtual accounts (support confirmed: live mode only) and refused transfer recipients. Monnify's sandbox
  supports both.
- **Simulated salaries.** Monnify's web simulator blocked us ("you have been blocked") on every browser
  and on a phone. We built a signed simulator tool and later the admin Pay salary button. Real-payment
  reconciliation (`VerifyPayIn`) is written and wired but couldn't be exercised end to end.
- **OTP on transfers.** The Monnify sandbox requires an emailed OTP per transfer, so we built admin
  authorize, resend and reconcile. A request to disable OTP for API transfers was sent to Monnify support.
- **Fees.** Monnify charges ₦35 per transfer. PaySplit absorbs it (booked as `system_provider_fees`).
- **Transfer status by polling.** The worker asks Monnify; Monnify's disbursement webhook is not implemented.
- **Identity match.** Opening the salary account compares the re-entered BVN/NIN with the stored **masked**
  value (first and last digits), because the full number is never stored.
- **Email sender.** Brevo with a Gmail sender works for testing; a custom domain is needed for good deliverability.
- **Sign-up differs from Figma:** password and confirm-password were added (PRD FR-01).
- **Sender names are matched by words, not exactly** (R2): "TALENT NATION LTD" = "Talent Nation, Ltd". A name with an extra word ("Talent Nation Limited") does not match; the user must type the name the bank shows.
- **Changing your email** isn't built: it needs a confirmation link sent to the new address first.
- **No card linking** in the setup wizard: salary comes by bank transfer, and card data would bring PCI-DSS duties (see C1).
- **Push and SMS notifications** aren't built: email only (free, already set up).
- **Admin login:** "Remember for 30 days" and "Forgot password" are built (S1).
- **Not built yet (planned):** see the gap table in the conversation and the next steps below.

---

## 8. Mistakes we made and what they taught us

| What happened | Lesson |
|---|---|
| `.env` pushed to GitHub | Rotate secrets immediately; `.gitignore` first; `git rm --cached`; check `git status` before pushing |
| Secrets visible in screenshots | Close `.env` before sharing your screen |
| Brevo rejected the sender | The sender must match the verified address exactly (a dot mattered) |
| 404s from an old server still running | One named terminal per process; `Get-NetTCPConnection` to find who holds a port |
| `go build`: "no new variables on left side of :=" in `main.go` (P1) | A rename gave a helper the same name as another helper further down. Search the file for a name before using it; reuse the existing helper (`perUserKey("password:")`) |
| Built screens from guesses when Figma couldn't be opened (S1) | Say which frames couldn't be seen and ask for them; never fill gaps with your own design |
| Deprecated `RealIP` / `LimitByIP` | Read deprecation notices; use the recommended replacement |
| A beneficiary edit redirected pending money | Snapshot payment details at the moment of commitment |
| Splits missing from history | **Two clocks**: never compare the app's clock with the database's; let one decide |
| `'successful'` vs `'success'` | The frontend must use the backend's exact words |
| Transfers stuck "awaiting approval" | Providers expire things; reconcile against the provider's record |
| Wrong Monnify status endpoint | Check the official docs; test against reality, not assumptions |
| Duplicated `if … {` after pasting | Format the file (Shift+Alt+F); trust `go build` over editor squiggles |
| Built from Figma only loosely | Agree up front whether a design is a reference or a specification |

---

## 9. How to run everything

```powershell
# Terminal 1: backend
cd backend
go run .

# Terminal 2: frontend
cd frontend
npm run dev            # http://localhost:5173

# Terminal 3: public tunnel for Monnify webhooks (the URL changes each time)
cloudflared tunnel --url http://localhost:8080

# Checks
go build ./...         # backend compiles
go test ./...          # backend unit tests
npm run build          # frontend type-checks and builds

# Dev tools
go run ./cmd/simulate-salary ...          # signed simulated salary
go run ./cmd/set-password you@example.com
```

Test accounts: `lemme2080@gmail.com` (admin, verified, salary account, rules) and `curt86172@gmail.com` (user).

---

## 10. How to research on your own

1. **Official docs first** (go.dev, react.dev, tanstack.com, postgresql.org, the provider's API docs).
2. **Search the exact error text** in quotes, plus the library name.
3. **Read the library's README and its GitHub issues.**
4. **Make a tiny experiment** (a 10-line program) before changing the real project.
5. **Ask "what could go wrong with money here?"** Double sends, races, wrong totals, stuck states.
6. **Check the result yourself:** `go build`, `go test`, `npm run build`, and look at the screen.
