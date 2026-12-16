# Varam — Dev MVP Architecture & Implementation Status

## Scope & Guardrails

- **Project Mode:** Personal / Dev MVP only. Commercial Phase 0 (Cashfree production underwriting under `RBI/DPSS/2025-26/141`, written `0%` UPI rate-card negotiation, CA/GST registration, custom `.in` domain, and live real-money pilot weddings) is **explicitly parked**.
- **Hosting & Infra:** **100% Cloudflare Free Tier** (`₹0/mo`):
  - **Compute + SPA Hosting:** Cloudflare Workers + Static Assets (`wrangler.jsonc`)
  - **Database:** Cloudflare D1 Free (`5 GB` SQLite) via Drizzle ORM (`db/schema.ts`, `db/migrations/0001_initial.sql`)
  - **Object Storage:** Cloudflare R2 Free (`10 GB`) for redacted venue proofs only (`worker/adapters/storage.ts` rejects raw Aadhaar doc types per Aadhaar Act `§29`)
  - **Auth:** PBKDF2 + HttpOnly D1 sessions (`worker/auth.ts`) with `COUPLE` / `ADMIN` RBAC
  - **PG & KYC:** `SandboxCashfreeAdapter` (`worker/adapters/payment.ts`) & `SandboxDigiLockerAdapter` (`worker/adapters/kyc.ts`)
  - **Crons & Email:** `email_outbox` table + 3 Cloudflare Cron Triggers (`worker/cron.ts`): 15-min stuck `PENDING` recon, T+15 auto-lock, 30d redacted venue-proof purge preserving `audit_logs`

## Completed Milestones

| Milestone | Scope | Status |
| --- | --- | --- |
| **A — Prototype Cleanup & Git Init** | Fixed `CoupleBuilderTab.tsx` Add Event draft/error reset via TDD (`T5-ADV-19`), renamed package to `varam`, added `.gitignore`, `README.md`, docs, initialized Git (`main` → `AbhishekNaik1112/VARAM`) | Done |
| **B — Free-Tier Live Hosting** | Configured `wrangler.jsonc` (`varam` Worker + `varam-db` D1 Free `444c1f79-f7d9-40c8-9ca3-47c65f46b265` + 3 Cron Triggers; R2 omitted for 100% card-free Free Tier) and deployed live at `https://varam.abhisheknaik1112.workers.dev` | Live |
| **C — Full-Stack Dev MVP & Hardening (TDD)** | D1 schema + migrations + seed, Hono API + Auth + RBAC, Sandbox PG/KYC + HMAC webhooks + Crons, Full Live-D1 UI mode + `AuthModal`, shareable `/:slug` / `/couple` / `/admin` routing, IP rate limiting, Worker secrets (`SESSION_SECRET`, `WEBHOOK_HMAC_SECRET`), GitHub Actions CI, `62` unit/API tests + `110` Tier 1–5 E2E + full-stack D1 E2E | Done & Deployed |

## API Endpoints Implemented

- **Public:** `GET /api/health`, `GET /api/weddings`, `GET /api/weddings/:slug`, `POST /api/weddings/:slug/verify-pin`, `POST /api/weddings/:slug/rsvps`, `POST /api/weddings/:slug/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/refund-request`
- **Auth:** `POST /api/auth/login`, `POST /api/auth/magic-link`, `POST /api/auth/magic-link/verify`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Couple (`COUPLE` / `ADMIN`):** `GET /api/couple/weddings/:id`, `PATCH /api/couple/weddings/:id/settings`, `POST/DELETE /api/couple/weddings/:id/events`, `PUT/DELETE /api/couple/weddings/:id/goals`, `POST /api/couple/weddings/:id/kyc/submit`, `POST /api/couple/weddings/:id/bank-emergency-change`, `POST /api/couple/orders/:orderId/approve-refund`, `POST /api/couple/weddings/:id/cancel`, `GET /api/couple/weddings/:id/ledger.csv`
- **Admin (`ADMIN`):** `GET /api/admin/overview`, `POST /api/admin/weddings/:id/kyc/{approve,reject}`, `POST /api/admin/exceptions/:id/resolve`, `POST /api/admin/weddings/:id/shift-date`, `POST /api/admin/scheduler/run`
- **Webhooks:** `POST /api/webhooks/cashfree` (HMAC-SHA256 verified), `POST /api/webhooks/simulate-capture` (dev only)
