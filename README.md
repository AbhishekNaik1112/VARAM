# Varam

**Verified Indian wedding micro-site & multi-goal blessing registry** — uniting ceremony itineraries, 1-tap RSVPs, and UPI-style multi-goal *shagun* gifting with Bank UTR receipts, a Digital *Shagun* Ledger, and RBI/DPDP/CCPA-aligned compliance flows.

- **Live Free-Tier Deployment:** https://varam.abhisheknaik1112.workers.dev
- **GitHub Repository:** https://github.com/AbhishekNaik1112/VARAM
- **CI Pipeline:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
- **Dev MVP Architecture Doc:** [`docs/dev-mvp-plan.md`](docs/dev-mvp-plan.md)

> **Project Mode & Free-Tier Policy:** Varam is built as a **personal / technical Dev MVP on 100% card-free Free Tier infrastructure** (Cloudflare Workers + Static Assets, Cloudflare D1 Free `5 GB`, GitHub Actions Free). Commercial Phase 0 (live Cashfree PA underwriting under `RBI/DPSS/2025-26/141`, written `0%` UPI rate-card negotiation, GST registration, custom `.in` domain, and live real-money pilot weddings) is parked; all payment and KYC flows run against Sandbox / Simulator adapters.

---

## Table of Contents

- [Architecture](#architecture)
- [Three Platform Surfaces & Features](#three-platform-surfaces--features)
- [Dual Data Mode & Seeded Dev Accounts](#dual-data-mode--seeded-dev-accounts)
- [Shareable URL Routes](#shareable-url-routes)
- [REST API Reference](#rest-api-reference)
- [Database Schema & Invariants](#database-schema--invariants)
- [Indian Regulatory & UX Guardrails](#indian-regulatory--ux-guardrails)
- [Project Structure](#project-structure)
- [Local Development](#local-development)
- [Testing & Verification](#testing--verification)
- [Cloudflare Free-Tier Deployment](#cloudflare-free-tier-deployment)

---

## Architecture

```mermaid
flowchart LR
  SPA["React 19 + Vite 8 + Tailwind 4 SPA<br/>(Demo Mode localStorage / Live D1 Mode)"] -->|Same-Origin /api/*| Worker["Cloudflare Worker<br/>(Hono 5 Router + Per-IP Rate Limiter)"]
  Worker --> Auth["PBKDF2 + HttpOnly D1 Sessions<br/>(COUPLE / ADMIN RBAC)"]
  Worker --> D1["Cloudflare D1 Free (5 GB SQLite)<br/>Drizzle ORM + 0001_initial.sql"]
  Worker --> PG["SandboxCashfreeAdapter<br/>(HMAC-SHA256 Webhooks + Idempotency)"]
  Worker --> KYC["SandboxDigiLockerAdapter +<br/>ProofStorageAdapter (Aadhaar Act §29 Guard)"]
  Crons["CF Cron Triggers (3)<br/>15m Recon • T+15 Lock • 30d Purge"] --> Worker
  Worker --> Outbox["email_outbox Table"]
```

| Layer | Technology | Role |
| --- | --- | --- |
| **Frontend** | React 19, TypeScript 5.9, Vite 8, Tailwind CSS 4, `lucide-react` | Guest, Couple & Admin surfaces, monogram SVG QR, client-side CSV export, WCAG 2.1 themes |
| **Worker Runtime** | Cloudflare Workers (`compatibility_date: 2026-12-16`), Hono 5 | Same-origin `/api/*` API + SPA static asset fallback + `scheduled()` Cron handler |
| **Database** | Cloudflare D1 Free (`5 GB`), Drizzle ORM | 13 relational SQLite tables with `UNIQUE` & `CHECK` constraints (`db/migrations/0001_initial.sql`) |
| **Auth & Security** | WebCrypto PBKDF2, SHA-256 session tokens, HMAC-SHA256 | HttpOnly `varam_session` cookie, `COUPLE`/`ADMIN` RBAC, per-IP rate limiting (`429`), Cloudflare Secrets |
| **CI** | GitHub Actions Free (`.github/workflows/ci.yml`) | Runs `npm run typecheck`, `npm test` (62 tests), and `npm run build` on push/PR to `main` |

---

## Three Platform Surfaces & Features

### 1. Guest Micro-Site (`/:slug`)
- **6 Seeded Weddings Across Lifecycle States:** `LIVE` (`ananya-weds-rohan`, `meera-weds-karthik`), `KYC_PENDING` (`divya-weds-arjun`), `ACTION_REQUIRED` (`priya-weds-vikram`), `LOCKED` (`neha-weds-siddharth`), and `DRAFT` (`tara-weds-kabir`).
- **3 Swappable WCAG 2.1 Themes:** `Royal Maroon & Gold`, `Modern Minimalist Ivory`, and `South Indian Temple Gold`.
- **Optional 4-Digit Invite PIN Gate:** e.g. `/meera-weds-karthik` (PIN: `1212`) redacts itinerary/goals until verified.
- **Ceremony Itinerary & 1-Tap RSVP:** Event schedule with sanitized `http(s)` Google Maps links and phone-normalized (`+91...`) idempotent RSVP upserts (`1–20` headcount).
- **Multi-Goal Blessing Registry:** Up to **5 active goals** per wedding, 1-tap **"Split Evenly"**, optional `show_goal_progress` visibility toggle, and sticky cart footer.
- **Checkout & Safeguards:**
  - Neutral two-pill fee-bearer selector: **Guest Covers Fee (`2.5%`)** vs **Couple Covers Fee (`2%`, capped at `₹4,999`)**.
  - Pre-GST unregistered default (`0%` GST) + Admin `18%` GSTIN mode toggle.
  - `>₹10,000` typo confirmation modal with inline amount editing.
  - `>₹50,000` single/cumulative Donor PAN validation & `₹2,00,000` per-donor PMLA cumulative cap.
  - Dynamic UPI QR + `upi://pay?...` intent link, Bank UTR receipt, and **24-hour typo refund request**.

### 2. Couple Dashboard (`/couple/:slug`)
- **Site & Goal Builder:** Edit couple names, wedding date (recomputes `T-30` to `T+15` gifting window), city, theme, PIN, progress-bar visibility, ceremony events (blocks unsafe `javascript:` URLs and cleans deleted event IDs from RSVPs), and up to 5 goals (soft-archives goals that already have allocations).
- **KYC & Bank Lock:** 3-layer verification tracker, immutable bank lock once `LIVE`, **48-hour emergency bank-change freeze** (resets penny-drop to `NOT_STARTED`), DigiLocker KYC resubmission from `ACTION_REQUIRED` → `KYC_PENDING`, and wedding cancellation + refund-all.
- **Digital *Shagun* Ledger & Share Studio:** Filterable ledger with Bank/Settlement UTRs, 1-click refund approval, UTF-8 BOM + spreadsheet formula-injection-safe CSV export (`=`, `+`, `-`, `@` neutralized), RSVP tracker, monogram SVG QR card, clickable live invite link, and pre-filled `wa.me` share links.

### 3. Operator Admin Portal (`/admin`)
- **KYC Queue:** Review pending couples, detect `venue_fingerprint_hash` collisions, 1-click **Approve & Go Live** (`KYC_PENDING` → `LIVE`), or **Reject** with mandatory reason (`ACTION_REQUIRED`).
- **Multi-Wedding Health Board:** Portfolio GMV, captured/settled fees, `₹4,999` couple fee-cap progress bar, and `18%` GST mode toggle.
- **Exceptions & Scheduler:** Resolve `OPEN` anomalies (`STUCK_PENDING`, `SETTLEMENT_FAILED`, `WEBHOOK_MISMATCH`, `PENDING_REFUND_REQUEST`, `VELOCITY_FRAUD_ALERT`, `VENUE_FINGERPRINT_COLLISION`) with automatic order state synchronization, `T+15` auto-lock, wedding date shift, and DPDP 30-day proof purge.

---

## Dual Data Mode & Seeded Dev Accounts

When served alongside the Worker API (`/api/health` returns `{ status: "ok", db: "connected" }`), the top header displays **`D1 Live API Connected`**, a **`Mode: Demo` / `Mode: Live D1`** toggle, and **`Sign In`**:

- **Demo Mode (Default):** Runs client-side against `localStorage` (`shagun_platform_prototype_v1`) with 1-click **Reset Demo Data**.
- **Live D1 Mode:** Persists RSVPs, multi-goal orders, HMAC-captured UTR receipts, Couple edits, and Admin actions directly in **Cloudflare D1**.

When `APP_ENV === "development"`, empty D1 databases auto-seed with these dev credentials (password: `varam-dev-pass`):

| Role | Email | Ownership / Scope |
| --- | --- | --- |
| **Couple** | `ananya.sharma@example.in` | `wed_ananya_rohan` (`LIVE`) |
| **Couple** | `meera.subramanian@example.in` | `wed_meera_karthik` (`LIVE`, PIN `1212`) |
| **Couple** | `priya.rathore@example.in` | `wed_priya_vikram` (`ACTION_REQUIRED`) |
| **Admin** | `ops@shagunsetu.example.in` | All weddings, KYC queue, exceptions & scheduler |

---

## Shareable URL Routes

| Path | Surface | Behavior |
| --- | --- | --- |
| `/` | Guest | Default active wedding (`ananya-weds-rohan`) |
| `/:slug` | Guest | Opens wedding directly (e.g. `/ananya-weds-rohan`, `/meera-weds-karthik`) |
| `/couple` / `/couple/:slug` | Couple | Opens Couple Dashboard for the selected or slug-matched wedding |
| `/admin` | Admin | Opens Operator Admin Portal |

---

## REST API Reference

| Group | Method & Path | Auth / Rate Limit | Purpose |
| --- | --- | --- | --- |
| **Public** | `GET /api/health` | Public | DB connectivity, seeded wedding count, GST mode |
| | `GET /api/weddings` | Public | Public wedding summaries (no PII/PIN hashes) |
| | `GET /api/weddings/:slug` | Public (`X-Invite-Pin`) | Micro-site details, events, goals, blessing wall |
| | `POST /api/weddings/:slug/verify-pin` | Public | Verify 4-digit invite PIN |
| | `POST /api/weddings/:slug/rsvps` | Public | Phone-normalized idempotent RSVP upsert |
| | `POST /api/weddings/:slug/orders` | Public (`25 req/min` per IP) | Server-side fee split, PAN/cap validation, `PENDING` order |
| | `GET /api/orders/:id` | Public | Order receipt & Bank UTR details |
| | `POST /api/orders/:id/refund-request` | Public | 24h typo refund request + exception creation |
| **Auth** | `POST /api/auth/login` | Public (`25 req/min` per IP) | Verify PBKDF2 password & set HttpOnly `varam_session` |
| | `POST /api/auth/magic-link` | Public (`25 req/min` per IP) | Generate 15m magic-link token |
| | `POST /api/auth/magic-link/verify` | Public | Exchange magic token for session cookie |
| | `POST /api/auth/logout` | Session | Revoke session & clear cookie |
| | `GET /api/auth/me` | Optional | Return current authenticated user or `null` |
| **Couple** | `GET /api/couple/weddings/:id` | `COUPLE` (owner) / `ADMIN` | Full couple dashboard bundle |
| | `PATCH /api/couple/weddings/:id/settings` | `COUPLE` (owner) / `ADMIN` | Update names, date, city, theme, PIN, progress toggle |
| | `POST / DELETE /api/couple/weddings/:id/events` | `COUPLE` (owner) / `ADMIN` | Create/delete events & clean RSVP event refs |
| | `PUT / DELETE /api/couple/weddings/:id/goals` | `COUPLE` (owner) / `ADMIN` | Upsert/delete goals (max 5 active, soft-archive if used) |
| | `POST /api/couple/weddings/:id/kyc/submit` | `COUPLE` (owner) / `ADMIN` | Submit DigiLocker token + venue ref → `KYC_PENDING` |
| | `POST /api/couple/weddings/:id/bank-emergency-change` | `COUPLE` (owner) / `ADMIN` | 48h payout freeze & reset penny-drop |
| | `POST /api/couple/orders/:orderId/approve-refund` | `COUPLE` (owner) / `ADMIN` | Issue refund & close matching exception |
| | `POST /api/couple/weddings/:id/cancel` | `COUPLE` (owner) / `ADMIN` | Cancel wedding, refund eligible orders & close exceptions |
| | `GET /api/couple/weddings/:id/ledger.csv` | `COUPLE` (owner) / `ADMIN` | Download UTF-8 BOM formula-safe CSV ledger |
| **Admin** | `GET /api/admin/overview` | `ADMIN` | Portfolio weddings, KYC docs, exceptions, logs, outbox |
| | `POST /api/admin/weddings/:id/kyc/approve` | `ADMIN` | Approve `KYC_PENDING` → `LIVE` & lock bank |
| | `POST /api/admin/weddings/:id/kyc/reject` | `ADMIN` | Reject with reason → `ACTION_REQUIRED` |
| | `POST /api/admin/exceptions/:id/resolve` | `ADMIN` | Resolve exception & sync linked order status |
| | `POST /api/admin/weddings/:id/shift-date` | `ADMIN` | Shift wedding date & recompute gifting window |
| | `POST /api/admin/scheduler/run` | `ADMIN` | Manually trigger maintenance/cron pass |
| **Webhooks** | `POST /api/webhooks/cashfree` | HMAC-SHA256 | Verify signature, idempotently capture/fail, queue email |
| | `POST /api/webhooks/simulate-capture` | `APP_ENV=development` | Simulate capture for local/dev checkout testing |

---

## Database Schema & Invariants

Defined in [`db/migrations/0001_initial.sql`](db/migrations/0001_initial.sql) and [`db/schema.ts`](db/schema.ts):

- **13 Tables:** `users`, `sessions`, `magic_links`, `weddings`, `kyc_documents`, `wedding_events`, `rsvp_entries`, `wedding_goals`, `gift_orders`, `goal_allocations`, `audit_logs`, `reconciliation_exceptions`, `email_outbox`.
- **Enforced Constraints:**
  - `UNIQUE(slug)` on `weddings`
  - `UNIQUE(wedding_id, guest_phone)` on `rsvp_entries`
  - `UNIQUE(pa_order_id)` & `UNIQUE(pa_payment_id)` on `gift_orders`
  - Integer paise invariant: `total_payable_paise = gift_total_paise + (CASE WHEN fee_bearer = 'GUEST' THEN platform_fee_paise ELSE 0 END)`
  - `kyc_documents.doc_type` `CHECK` allowlist strictly rejecting raw Aadhaar image uploads (`Aadhaar Act §29`)

---

## Indian Regulatory & UX Guardrails

- **Income-tax Act, 2025 `§92(3)(b)`:** Digital *Shagun* Ledger records donor identity, relationship, Bank UTR, and masked PAN (`>₹50,000`) for own-marriage gift documentation.
- **CGST `§22` Pre-GST Default:** Defaults to `0%` GST (`GST_REGISTERED_MODE="false"`) until crossing registration threshold.
- **CCPA Dark Patterns 2023 `§2(1)(f)`:** Transparent two-pill fee-bearer selector (`2.5%` guest vs `2%` couple capped at `₹4,999`) with no hidden pre-ticked fees.
- **Aadhaar Act `§29` & DPDP Rules 2025:** `ProofStorageAdapter` blocks raw Aadhaar uploads; 30-day proof purge deletes venue proofs while preserving `audit_logs` and `gift_orders`.
- **Cloudflare Cron Triggers (`wrangler.jsonc`):** `*/15 * * * *` (stuck `PENDING` order check), `30 0 * * *` (`T+15` auto-lock), `0 2 * * *` (30-day DPDP proof purge & outbox flush).

---

## Project Structure

```text
├── .github/workflows/ci.yml   # Free GitHub Actions CI (typecheck, test, build)
├── db/
│   ├── migrations/0001_initial.sql
│   ├── index.ts               # Drizzle D1 client
│   ├── schema.ts              # 13 SQLite/D1 Drizzle tables
│   └── seed.ts                # Idempotent 6-wedding seed loader
├── docs/dev-mvp-plan.md       # Free-tier Dev MVP architecture & milestone log
├── e2e/
│   ├── run_e2e.py             # 110 Playwright prototype tests (Tiers 1–5)
│   └── run_fullstack_e2e.py   # Live wrangler dev + D1 + Playwright full-stack E2E
├── src/
│   ├── api/client.ts          # Typed /api/* client
│   ├── components/            # guest/, couple/, admin/, shared/ (incl. AuthModal)
│   ├── data/seedData.ts       # Canonical 6-wedding dataset
│   ├── state/                 # platformActions.ts + dual-mode usePlatformStore.tsx
│   ├── types/platform.ts
│   └── utils/                 # money.ts, domainRules.ts, urlRouter.ts, dateFormat.ts
├── tests/                     # 62 Node native tests (15 suites) + sqliteD1 test helper
├── worker/
│   ├── adapters/              # Sandbox Cashfree, DigiLocker & Aadhaar-safe R2/storage
│   ├── middleware/rateLimit.ts
│   ├── routes/                # public.ts, couple.ts, admin.ts, webhooks.ts
│   ├── auth.ts                # PBKDF2 + D1 sessions + RBAC
│   ├── cron.ts                # 15m recon, T+15 lock, 30d purge
│   └── index.ts               # Hono entrypoint + scheduled() handler
└── wrangler.jsonc             # Workers + Static Assets + D1 + Crons config
```

---

## Local Development

```bash
# Install dependencies
npm install

# 1. Static SPA prototype only (localStorage)
npm run dev                  # http://127.0.0.1:5173

# 2. Full-stack Worker + Local D1 SQLite (http://127.0.0.1:8787)
npm run build
npm run db:migrate:local
npm run dev:worker
```

Optional local secrets can be copied from [`.env.example`](.env.example) to `.dev.vars` (git-ignored).

---

## Testing & Verification

```bash
# Typecheck both SPA (tsconfig.json) and Worker/DB (tsconfig.worker.json)
npm run typecheck

# Run all 62 unit, D1 schema, API, HMAC webhook, URL router & rate-limit tests (15 suites)
npm test

# Build production bundle (dist/)
npm run build

# Run all 110 Playwright E2E tests (Tiers 1–5; requires Python 3.11+ & playwright)
python -u e2e/run_e2e.py

# Run full-stack Playwright + Wrangler Dev + Local D1 E2E
python -u e2e/run_fullstack_e2e.py
```

---

## Cloudflare Free-Tier Deployment

1. Authenticate Wrangler once: `npx wrangler login`
2. Create the free D1 database and set `database_id` in `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create varam-db
   npx wrangler d1 migrations apply varam-db --remote
   ```
3. Set production secrets:
   ```bash
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put WEBHOOK_HMAC_SECRET
   ```
4. Build and deploy:
   ```bash
   npm run build
   npx wrangler deploy
   ```
