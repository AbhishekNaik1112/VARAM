# Varam

Verified Indian wedding micro-site & multi-goal blessing registry — React/Vite SPA + Cloudflare Workers (Hono) + Cloudflare D1 Free + R2 Free Dev MVP.

- **Repository:** https://github.com/AbhishekNaik1112/VARAM
- **Architecture & Dev MVP Plan:** [docs/dev-mvp-plan.md](docs/dev-mvp-plan.md)

## Implemented Architecture (100% Cloudflare Free Tier)

- **Frontend (`src/`):** React 19 + Vite 8 + Tailwind CSS 4 + TypeScript across 3 surfaces (Guest Micro-Site, Couple Dashboard, Admin Portal), supporting both **Demo Mode (`localStorage`)** and **Live API Mode (`/api/*` + D1)** with automatic `/api/health` detection (`D1 Live API Connected` badge).
- **Worker API (`worker/`):** Hono router on Cloudflare Workers serving `/api/*` alongside static SPA assets:
  - **Auth (`worker/auth.ts`):** PBKDF2 password hashing, HttpOnly D1-backed sessions (`varam_session`), dev magic-link flow, and `COUPLE` / `ADMIN` RBAC.
  - **Public Routes (`worker/routes/public.ts`):** `/api/health`, `/api/weddings`, `/api/weddings/:slug` (PIN-protected redaction), `/verify-pin`, `/rsvps` (idempotent phone upsert), `/orders` (server-side fee split, `0%` pre-GST default, `>₹50k` PAN, `₹2L` cap), `/orders/:id/refund-request` (24h typo window).
  - **Couple Routes (`worker/routes/couple.ts`):** Settings, ceremony events CRUD, max-5-goal CRUD (soft-archive if allocated), DigiLocker KYC resubmit, 48h emergency bank-change freeze, refund approval, wedding cancel + refund-all, and UTF-8 BOM formula-safe `/ledger.csv`.
  - **Admin Routes (`worker/routes/admin.ts`):** Overview with `venue_fingerprint_hash` collision detection, KYC approve/reject, exception resolution (syncing order status), date shift, and manual scheduler trigger.
  - **Adapters, Webhooks & Crons (`worker/adapters/`, `worker/routes/webhooks.ts`, `worker/cron.ts`):** Sandbox Cashfree/DigiLocker adapters, HMAC-SHA256 `POST /api/webhooks/cashfree` (idempotent by `pa_payment_id` + `email_outbox` queuing), R2 storage guard barring raw Aadhaar uploads (Aadhaar Act `§29`), and 3 CF Cron Triggers (15-min stuck `PENDING` recon, T+15 auto-lock, 30d proof purge preserving `audit_logs`).
- **Database (`db/`):** Drizzle ORM + SQL migrations (`db/migrations/0001_initial.sql`) on Cloudflare D1 (`5 GB` Free Tier) with idempotent seed loader (`db/seed.ts`).
- **Commercial / Regulatory Note:** Phase 0 live PG underwriting, rate-card negotiation, GST registration, and real-money pilot weddings are parked; payment and KYC flows run purely against Sandbox/Simulator adapters.

## Quick Start

```bash
npm install
npm run dev          # Static SPA prototype (localStorage) at http://127.0.0.1:5173
```

### Full-Stack Local Dev (Cloudflare Worker + Local D1)

```bash
npm run build
npm run db:migrate:local
npm run dev:worker   # Serves SPA + /api/* + local D1 via wrangler dev
```

*(Seeded dev accounts use password `varam-dev-pass` when `APP_ENV=development`: e.g. `ananya.sharma@example.in` for Couple, `ops@shagunsetu.example.in` for Admin.)*

## Verification Commands

```bash
# Typecheck frontend & Worker/DB
npm run typecheck

# Unit, D1 schema, API, HMAC webhook & Cron tests (59 tests)
npm test

# Production build
npm run build

# Playwright Prototype E2E (110 tests across Tiers 1–5)
python -u e2e/run_e2e.py

# Playwright + Wrangler Dev + Local D1 Full-Stack E2E
python -u e2e/run_fullstack_e2e.py
```

## Remote Cloudflare Free-Tier Deployment

1. Authenticate Wrangler once: `npx wrangler login`
2. Create D1 & R2 resources (and paste `database_id` into `wrangler.jsonc`):
   ```bash
   npx wrangler d1 create varam-db
   npx wrangler r2 bucket create varam-venue-proofs
   npx wrangler d1 migrations apply varam-db --remote
   ```
3. Build & deploy:
   ```bash
   npm run build
   npx wrangler deploy
   ```
