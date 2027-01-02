# VeloTorq Cloudflare Worker API (Strava OAuth, Waitlist & Diagnostics)

Unified Cloudflare Worker deployed from the repository root [`wrangler.jsonc`](../../wrangler.jsonc) (Worker name: `"app"`). It serves static `./dist` assets plus server endpoints while keeping `STRAVA_CLIENT_SECRET` and `RESEND_API_KEY` off the client bundle.

## Endpoints

- `GET /health` → `{ ok: true, service: "velotorq-strava-oauth", configured: boolean, d1_configured: boolean, client_id?: string, sentry_dsn?: string, turnstile_site_key?: string }`
- `POST /strava/exchange` → `{ code }` → `{ access_token, refresh_token, expires_at, token_type, athlete }`
- `POST /strava/refresh` → `{ refresh_token }` → `{ access_token, refresh_token, expires_at, token_type }`
- `POST /strava/deauthorize` → `{ access_token }` → `{ ok: true }`
- `POST /billing/waitlist` *(alias: `/ops/waitlist`)* → `{ email, source?, bleSupported?, referrer?, turnstileToken? }` → persists in D1 `waitlist` and sends optional Resend welcome/laptop-link email (10-minute per-email cooldown, 5 signups / 10 min per IP, 15 raw attempts / 10 min per IP, 25 emails / hour D1 burst cap, optional Turnstile `action: "waitlist"`)
- `POST /ops/event` → `{ event, path?, bleSupported?, props? }` → persists allowlisted cookie-free funnel events in D1 `funnel_events` (30 requests / min per IP)
- `POST /ops/trainer-report` → `{ category, description, trainerModel?, replyEmail?, diagnostics, turnstileToken? }` → persists trainer diagnostics in D1 `trainer_reports` and optionally forwards to `SUPPORT_EMAIL` via Resend (60s per-IP cooldown, 5 reports / hour per IP, 15 raw attempts / 10 min per IP, 5-minute duplicate `replyEmail` email cooldown, 10 emails / hour D1 burst cap, optional Turnstile `action: "trainer_report"`)

All `OPTIONS` and `POST` requests require a valid `Origin` header matching either the Worker's own origin (`https://velotorq.com`) or `ALLOWED_ORIGINS` (production allows only `https://velotorq.com` and `https://www.velotorq.com`; override `ALLOWED_ORIGINS` in gitignored `.dev.vars` for cross-port local dev). Requests to `www.velotorq.com` receive a `301` redirect to `https://velotorq.com`.

## Setup & Deployment (Single Root Config)

The legacy duplicate `workers/strava-oauth/wrangler.toml` has been removed; always run commands from the repository root:

```bash
# 1. Apply D1 migrations locally
npm run db:migrate:local

# 2. Create/migrate production D1 database (`velotorq-billing`)
npx wrangler d1 create velotorq-billing   # paste returned database_id into wrangler.jsonc
npm run db:migrate:remote

# 3. Configure Worker secrets (never commit these to Git)
npx wrangler secret put STRAVA_CLIENT_ID
npx wrangler secret put STRAVA_CLIENT_SECRET
npx wrangler secret put RESEND_API_KEY       # optional until email delivery is enabled
npx wrangler secret put SENTRY_DSN           # optional; surfaced via GET /health to client runtime
npx wrangler secret put TURNSTILE_SECRET_KEY # optional; enables server-side Siteverify checks
npx wrangler secret put TURNSTILE_SITE_KEY   # optional public sitekey surfaced via GET /health

# Optional vars:
# MAX_WAITLIST_EMAILS_PER_HOUR (default 25)
# MAX_TRAINER_REPORT_EMAILS_PER_HOUR (default 10)
# TURNSTILE_HOSTNAMES (comma-separated override; defaults to request + ALLOWED_ORIGINS hostnames)

# 4. Deploy (requires clean, pushed Git state per AGENTS.md)
npm run deploy:cf
```

Confirm your Strava API app's **Authorization Callback Domain** (at https://www.strava.com/settings/api) is set to **`velotorq.com`**.

Verify health:
```bash
curl https://velotorq.com/health
# Expected: {"ok":true,"service":"velotorq-strava-oauth","configured":true,"d1_configured":true,"client_id":"..."}
```
