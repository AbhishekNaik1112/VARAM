# Varam

Verified Indian wedding micro-site & multi-goal blessing registry — React/Vite SPA + Cloudflare Workers (Hono) + Cloudflare D1 Free MVP.

- **Live Deployment (100% Cloudflare Free Tier):** https://varam.abhisheknaik1112.workers.dev
- **Repository:** https://github.com/AbhishekNaik1112/VARAM
- **Architecture & Dev MVP Plan:** [docs/dev-mvp-plan.md](docs/dev-mvp-plan.md)

## Implemented Architecture (100% Free Tier, Card-Free)

- **Frontend (`src/`):** React 19 + Vite 8 + Tailwind CSS 4 + TypeScript across 3 surfaces (Guest Micro-Site, Couple Dashboard, Admin Portal), with:
  - **Dual Data Mode:** **Demo Mode (`localStorage`)** and **Live D1 Mode (`/api/*` + D1)** toggleable in the header (`Mode: Demo` / `Mode: Live D1`) alongside an accessible **Dev Account Sign-In modal** (`AuthModal.tsx`).
  - **Shareable URL Routing (`src/utils/urlRouter.ts`):** Direct paths for wedding micro-sites (`/:slug`, e.g., `/ananya-weds-rohan`, `/meera-weds-karthik`), `/couple/:slug`, and `/admin` with browser `popstate` sync.
- **Worker API (`worker/`):** Hono router on Cloudflare Workers serving `/api/*` alongside static SPA assets:
  - **Rate Limiting (`worker/middleware/rateLimit.ts`):** Per-IP sliding-window protection on `/api/auth/login`, `/api/auth/magic-link`, and `/api/weddings/:slug/orders` returning `429` + `Retry-After` + `X-RateLimit-Remaining`.
  - **Auth (`worker/auth.ts`):** PBKDF2 password hashing, HttpOnly D1 sessions (`varam_session`), dev magic-link flow, and `COUPLE` / `ADMIN` RBAC using Cloudflare secrets (`SESSION_SECRET`, `WEBHOOK_HMAC_SECRET`).
  - **Public, Couple & Admin Routes (`worker/routes/`):** PIN-gated micro-sites, idempotent RSVPs, server-side fee split (`0%` pre-GST), `>₹50k` PAN, `₹2L` cap, 24h refund requests, max-5 goals, 48h emergency bank freeze, UTF-8 BOM formula-safe CSV export, KYC approve/reject, exception sync, and 3 Cron Triggers (`worker/cron.ts`).
- **Database (`db/`):** Drizzle ORM + SQL migrations (`db/migrations/0001_initial.sql`) on **Cloudflare D1 Free** (`5 GB`, card-free).
- **CI (`.github/workflows/ci.yml`):** Free-tier GitHub Actions pipeline running `typecheck`, `npm test` (`62` tests), and `npm run build` on every push/PR to `main`.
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

# Unit, D1 schema, API, HMAC webhook, URL router & rate-limit tests (62 tests)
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
