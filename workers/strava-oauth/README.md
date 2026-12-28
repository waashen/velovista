# VeloVista Strava OAuth Proxy (Cloudflare Worker)

Stateless Cloudflare Worker that keeps `STRAVA_CLIENT_SECRET` off the client bundle. It handles only OAuth code exchange, 6-hour token refresh, and deauthorization. VeloVista uploads binary VirtualRide `.FIT` files directly from the browser to `https://www.strava.com/api/v3/uploads`.

No database is needed — each rider's OAuth session stays in their own browser.

## Endpoints

- `GET /health` → `{ ok: true, service: "velovista-strava-oauth", configured: boolean, client_id?: string }`
- `POST /strava/exchange` → `{ code }` → `{ access_token, refresh_token, expires_at, token_type, athlete }`
- `POST /strava/refresh` → `{ refresh_token }` → `{ access_token, refresh_token, expires_at, token_type }`
- `POST /strava/deauthorize` → `{ access_token }` → `{ ok: true }`

Same-origin requests (`Origin === url.origin`) are allowed automatically so any `*.workers.dev` or custom domain works out of the box. Cross-origin requests are strictly restricted to exact origins listed in `ALLOWED_ORIGINS`.

## Option A — Unified Full-App Deploy (Recommended, keeps GitHub repo private)

The root [`wrangler.jsonc`](../../wrangler.jsonc) deploys the **entire VeloVista SPA (`./dist`) plus `/health` and `/strava/*`** together in a single free Cloudflare Worker (`$0/mo`, unlimited static asset bandwidth, 100k Worker req/day). When hosted on Cloudflare, the frontend auto-discovers its own same-origin `/strava/*` proxy and public `client_id` automatically.

```bash
# From the repository root:
npx wrangler login
npm run deploy:cf
npx wrangler secret put STRAVA_CLIENT_ID
npx wrangler secret put STRAVA_CLIENT_SECRET
```

Set your Strava API app's **Authorization Callback Domain** (at https://www.strava.com/settings/api) to the exact hostname printed by `npm run deploy:cf` (e.g. `velovista.<subdomain>.workers.dev`).

Verify health:
```bash
curl https://velovista.<subdomain>.workers.dev/health
# Expected: {"ok":true,"service":"velovista-strava-oauth","configured":true,"client_id":"..."}
```

## Option B — Standalone OAuth Proxy Only (with GitHub Pages)

```bash
cd workers/strava-oauth
npx wrangler login
npx wrangler secret put STRAVA_CLIENT_ID
npx wrangler secret put STRAVA_CLIENT_SECRET
npx wrangler deploy
```

Then set `VITE_STRAVA_CLIENT_ID` and `VITE_STRAVA_PROXY_URL` in GitHub Actions Variables or paste them in **VeloVista → Rider Settings → Strava Integration**.
