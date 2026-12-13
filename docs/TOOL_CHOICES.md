# Tool choices

Why I picked each tool for PaySplit, what else I could have used, and what each choice cost.
Two rules guided every decision: **free tools only**, and **money must never be wrong**: not "usually right",
never wrong.

---

## The backend: Go

**Why:** A salary splitter is mostly careful, boring work: read a request, check it, run a few SQL statements
inside a transaction, answer. Go is built for exactly that. The standard library already has a production-grade
HTTP server, JSON and crypto (HMAC for webhook signatures, SHA-256 for session tokens). It compiles to one file, so
deploying is just "build, then run". Its static types caught many mistakes before I ever ran the code. Background
work (the transfer worker, the split sweeper) is a goroutine with a ticker, with no job queue to install.

**Alternatives:** Node.js (Express or NestJS) would have meant one language for front and back, but numbers in
JavaScript are floating-point by default, which is dangerous for money. Python (Django) is quick to start but adds
more framework than this needs.

**Cost:** more typing than a framework would need (I wrote SQL and handlers by hand), and Go was new to me.

**Libraries:**
- **chi** (router): small, built on Go's own `net/http`, with good middleware (request IDs, rate limits, real
  client IP).
- **pgx** (database driver): the most complete PostgreSQL driver for Go.
- **Plain SQL instead of an ORM.** For money I wanted to see every query, every lock (`SELECT … FOR UPDATE`) and
  every transaction boundary. An ORM hides exactly the parts I most needed to control.
- **goose** (migrations): plain numbered SQL files, embedded in the program, run on start-up.
- **bcrypt** (passwords): slow on purpose, so stolen hashes are expensive to crack.

## The database: PostgreSQL on Neon

**Why PostgreSQL:** money needs a database that refuses bad data on its own. PostgreSQL gives me transactions
(all or nothing), row locks, unique constraints (a webhook can't be recorded twice), check constraints, and
triggers. Triggers make the ledger append-only (no edits, no deletes), and a deferred constraint refuses any
transaction whose debits and credits don't balance. The rules hold even if application code has a bug.

**Why Neon:** a free, hosted PostgreSQL. I didn't have to install and run a database on my laptop (which would
have meant Docker), the same database works from my laptop and from the live server, and its SQL editor let me
check balances and audit logs while testing.

**Alternatives:** Supabase (also hosted Postgres, but bundles auth and storage I didn't need), MongoDB (no
multi-row transactions with the same guarantees, a poor fit for a ledger), SQLite (great locally, harder to share
with a hosted server).

**Cost:** on the free plan, the database pauses when idle, so the first query after a pause is slower.

## The frontend: React + Vite + TypeScript + Tailwind CSS

**Why React:** the screens are built from repeated parts (cards, tables, dialogs, forms), and React's components
fit that. It's also the most widely used option, so answers to problems are easy to find.
**Why Vite:** instant start-up and reloads while matching the Figma design screen by screen.
**Why TypeScript:** the frontend and the API agree on the shape of every response (`lib/types.ts`). A renamed field
breaks the build instead of breaking a user's screen.
**Why Tailwind CSS v4:** styles sit next to the markup, and the Figma colours and fonts became design tokens in one
place, which made pixel-level matching faster.

**Supporting libraries:**
- **TanStack Query:** handles loading, errors, caching and refreshing server data. After a change I invalidate one
  key and every screen showing that data refreshes.
- **React Router:** the standard way to map addresses to screens.

**Alternatives:** Next.js (server rendering isn't needed behind a sign-in, and it adds hosting complexity), Redux
(more code than TanStack Query for server data).

## Payments: Monnify (sandbox)

**Why:** PaySplit needs two things from a payment provider: a **dedicated account number for each user** (so a
salary can be paid straight into PaySplit) and **bank transfers** to beneficiaries. Monnify's sandbox supports both
reserved accounts and transfers, signs its webhooks with HMAC-SHA512, and lets the server confirm any payment
against its own records before trusting it.

**What I tried first:** Paystack. In test mode it refused dedicated virtual accounts (support confirmed they are
live-mode only) and refused transfer recipients, so the core feature couldn't be built or demonstrated.

**How I kept the choice reversible:** business code talks to a `payments.Provider` interface, and Monnify is one
adapter behind it. Switching providers means writing one new adapter, not rewriting the app.

**Cost:** the sandbox needs an OTP for each transfer (an admin approves it), and Monnify's bank simulator was
blocked from my network. So I built a signed simulator tool and a sandbox-only admin "Pay salary" button. Both are
guarded so they can never move real money.

## Identity checks (KYC): Dojah (sandbox)

**Why:** it verifies Nigerian **BVN and NIN** with a **selfie match** in one flow, has a free sandbox with fixed
test numbers, and is aimed at the Nigerian market PaySplit serves.

**How it's built:** behind a `kyc.Provider` interface with a per-country router, so other countries can be added
with new adapters. Only masked ID numbers are stored, never the full BVN or NIN.

**Alternatives:** Smile ID, Prembly (IdentityPass), VerifyMe. Any of them could sit behind the same interface.

## Email: Brevo

**Why:** a free tier and a simple HTTP API. One request sends the verification code, password reset or split
summary, with no mail server to run. Without a key, emails are printed in the terminal, so local development needs
no account.

**Alternatives:** Resend, SendGrid, Mailgun.

**Cost:** sending from a Gmail address works for testing, but real deliverability needs a custom domain with
SPF and DKIM records.

## Hosting: Render (API) and Vercel (web app)

**Why Render:** free hosting for a long-running Go server. That matters because PaySplit runs background workers
(transfers, split retries) that need a process that stays up, not a function that wakes per request. Render
builds Go natively from GitHub, so no Docker was needed.

**Why Vercel:** free, fast hosting for the React build, with automatic deploys on every push. Its rewrite rule
passes `/api/*` to Render, so the browser sees **one website**. The sign-in cookie stays a normal first-party
cookie (HttpOnly, Secure, SameSite=Lax), with no CORS setup or third-party cookie problems.

**Alternatives:** Railway or Fly.io for the API, Netlify for the web app.

**Cost:** Render's free plan sleeps after about 15 minutes idle, so the first request takes up to a minute. And
with requests passing Vercel → Cloudflare → Render, the real visitor IP (needed for per-person rate limits) had to
be found by **measuring** how many proxies sit in front of the server, not by guessing.

## Design decisions that aren't tools

- **Kobo integers, never decimals:** every amount is a whole number of kobo; percentages are basis points.
- **A double-entry ledger:** balances are always calculated from entries, never stored, so they can't drift.
- **Server-side sessions instead of JWTs:** a session can be ended immediately (sign out, password change). With
  JWTs, a stolen token keeps working until it expires.
- **Idempotency everywhere money moves:** a repeated webhook, double-click or retry does the work only once.

## What I'd change with more time

- Use Monnify's disbursement webhook instead of polling for transfer results.
- A custom email domain, and SMS or push notifications.
- End-to-end tests in a real browser (Playwright) on every push, alongside the Go unit tests.
- Paid hosting that doesn't sleep, and database backups on a schedule, before handling real money.
