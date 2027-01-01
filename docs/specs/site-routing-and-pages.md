# Spec: Single-Origin Site Routing, Landing Page & Legal Pages

> **Parent Backlog:** [BACKLOG.md](../../BACKLOG.md) *(Stage 1A — Quiet 10-Rider Alpha)*  
> **Goal:** Serve the mobile-first landing page (`/`), lazy-loaded 3D cockpit (`/app`), legal pages (`/privacy`, `/terms`), and optional guide (`/guide`) from one canonical origin (`https://velotorq.com`, with `www.velotorq.com` 301-redirected to apex) with zero new router dependencies, zero Three.js downloaded on non-cockpit pages, and zero loss of existing IndexedDB/`localStorage` data.

---

## 1. Target URL Map (`https://velotorq.com`)

| Path | View | Bundle Behavior |
| :--- | :--- | :--- |
| `/` | `LandingPage` | Tiny initial bundle (no Three.js, no `ez-tree`, no cockpit CSS) |
| `/app` *(and `/app/*`)* | `App` *(3D Cycling Cockpit)* | `React.lazy(() => import('./App'))` — downloads Three.js/WebGL only on `/app` |
| `/privacy` | `LegalPage` *(Privacy Policy)* | Tiny static page (Stripe & Strava Standard Tier compliance) |
| `/terms` | `LegalPage` *(Terms + Pause/Refund)* | Tiny static page (Stripe Billing Portal compliance) |
| `/guide` *(later)* | `GuidePage` *(Setup & Verified Trainers)* | Tiny static page |
| `/strava/*`, `/billing/*`, `/sync/*`, `/health` | Cloudflare Worker API | `/health` and `/strava/*` are already in `run_worker_first` (`wrangler.jsonc`); add `/billing/*` and `/sync/*` when D1/billing routes ship |

*Canonical Host Note:* Add a **301 Redirect Rule** in Cloudflare (`www.velotorq.com/*` → `https://velotorq.com/$1`, or enforce in the Worker) so users never split IndexedDB/`localStorage`/entitlements across `www` and apex origins. `wrangler.jsonc` already sets `"not_found_handling": "single-page-application"`, so Cloudflare Workers automatically falls back to `index.html` for all client routes.

---

## 2. Step-by-Step Implementation Checklist

### Step 1 — Switch Vite & Public Assets from Relative `./` to Root-Absolute `/`
Because VeloTorq is now hosted at the root of `https://velotorq.com/` (no longer GitHub Pages `/velovista/` subpath), root-absolute paths prevent 404s on nested routes (`/app/`, `/guide/...`):

1. **`vite.config.ts`**
   - Change `base: './'` → `base: '/'`.
   - In `velotorqSwPrecache()`, emit root-absolute precache paths (`'/'`, `'/index.html'`, `'/manifest.webmanifest'`, `'/assets/...'`, `'/images/...'`), **explicitly excluding heavy 3D/cockpit chunks (`three-vendor`, `ez-tree`, `ThreeRoadStage`, `terrainEngine`, `models/`)** so landing-page visitors on `/` never download 5+ MB of 3D assets in the background.
2. **`index.html`**
   - Update `./icon.svg` → `/icon.svg` and `./icon-192.png` → `/icon-192.png`.
   - Add `<link rel="manifest" href="/manifest.webmanifest" />`.
   - Add SEO & social preview meta tags (`description`, `og:title`, `og:description`, `og:url`, `og:image`, `twitter:card`) so Reddit/Discord/Strava links render rich cards.
3. **`public/manifest.webmanifest`**
   - Set `"start_url": "/app"` and `"scope": "/"` (installed desktop PWAs jump straight into the cockpit, skipping the landing page).
   - Update icon paths to `/icon-192.png`, `/icon-512.png`, `/icon.svg`.
4. **Source asset references:**
   - `src/data/riderStyles.ts`: `./images/styles/*.svg` → `/images/styles/*.svg` (update matching assertion in `src/__tests__/riderBiomechanics.test.ts:33`).
   - `src/hooks/useRouteMedia.ts:12,17`: `./models/velovista-quad-cyclist.glb` & `./models/velotorq-female-cyclist.glb` → `/models/...`.

### Step 2 — Add Lightweight `RootRouter.tsx` (Zero New Dependencies)
1. Create `src/RootRouter.tsx` reading `window.location.pathname` (listening to `popstate`) with a small `navigate(to: string)` helper using `window.history.pushState`.
2. Route mapping:
   - `/app` or `/app/*` → `<Suspense fallback={<AppLoadingScreen />}><LazyApp /></Suspense>`
   - `/privacy` → `<LegalPage kind="privacy" onNavigate={navigate} />`
   - `/terms` → `<LegalPage kind="terms" onNavigate={navigate} />`
   - `/` (and unknown paths fallback) → `<LandingPage onNavigate={navigate} />`
   - **Strava OAuth safety check:** If `window.location.search` contains Strava callback params (`code` + `state`) on `/`, forward automatically to `/app${window.location.search}` so any legacy OAuth callback still completes cleanly.
3. Update `src/main.tsx`:
   - Render `<RootRouter />` instead of statically importing `App`.
   - Move cockpit-only CSS import (`./styles/index.css`) inside `src/App.tsx` (keeping only tiny base/page styles in `src/pages/pages.css`) so landing/legal pages stay ultra-light.

### Step 3 — Build Mobile-First `src/pages/LandingPage.tsx`
- **Hero (5-second value prop):** Headline + concise summary of VeloTorq's **5 Core Values** (10-second browser launch, personal sanctuary, fine-tuned physics + virtual shifting for serious amateurs, Watch & Train + curated climbs, fair pause-anytime pricing).
- **Device-Aware Primary CTA:**
  - **Desktop Chrome / Edge / Brave** (`'bluetooth' in navigator`): Primary button **"Launch Cockpit →"** (`/app`) + secondary *"Try Desk Simulator (no trainer needed)"*.
  - **Mobile / Safari / Firefox** (no Web Bluetooth): Clear note (*"Requires desktop Chrome, Edge, or Brave for Bluetooth smart trainers"*) + **"Email Link to My Pain-Cave Laptop"** capture (or copy-link button until Resend endpoint is live) + secondary *"Watch Demo / Preview"*.
- **Demo Video Slot:** Embedded 45s captioned demo video (or clean poster placeholder during Stage 1).
- **Transparent Stage 1 Beta Banner:** *"Free Beta — Grimsel Pass is Free Forever. New curated routes & Pro features launching soon."*
- **Free vs. Pro Snapshot & Footer:** Clean comparison table + footer links to `/privacy`, `/terms`, and `mailto:support@velotorq.com`.

### Step 4 — Build `src/pages/LegalPages.tsx` (`/privacy` & `/terms`)
- **`/privacy` (Privacy Policy):**
  - Local-first storage explanation (ride telemetry, FTP, settings stored locally in browser IndexedDB/`localStorage`).
  - Explicit **Strava API compliance section**: `activity:write` scope only, zero server-side storage of Strava tokens, **immediate token deletion on disconnect (within 48h max on revocation)**, and permanent deletion of any cloud data within 30 days on request (`support@velotorq.com`).
  - **YouTube Embed disclosure:** Playing a YouTube video inside VeloTorq connects directly to YouTube (`youtube.com/embed`) under Google/YouTube's Privacy Policy and cookies (which also allows signed-in YouTube Premium riders to watch ad-free).
  - Stripe payment processing disclosure (US-only paid checkout in Stage 2; VeloTorq never sees or stores raw card numbers).
- **`/terms` (Terms of Service & Pause/Refund Policy):**
  - Indoor cycling safety disclaimer (consult physician, monitor effort).
  - Plain-English **Monthly Pro & Pause/Cancel Anytime** terms (access continues through paid billing period; clean fallback to Free with local data intact).
  - Founding Rider Pass scope & refund policy.
  - Contact: `support@velotorq.com`.
- **Post-Deploy Stripe Update:** Once `/privacy` and `/terms` are live on `https://velotorq.com`, set `privacy_policy_url: "https://velotorq.com/privacy"` and `terms_of_service_url: "https://velotorq.com/terms"` on Live Stripe Billing Portal (`bpc_1UseVS1thWf2etrofCeovvqC`).

### Step 5 — Cockpit Hardening on `/app`
- Wrap `ThreeRoadStage` in a React `ErrorBoundary` (graceful fallback message / 2D stage if WebGL context fails on older laptops).
- Add an upfront dismissible banner inside `/app` if `!'bluetooth' in navigator` (explaining Desk Simulator works now; switch to Chrome/Edge/Brave to pair FTMS trainers).
- Update `public/sw.js` to bypass `/billing/`, `/sync/`, and `/.well-known/` before re-enabling Service Worker registration in `src/main.tsx`.

---

## 3. Verification Checklist
- [x] `npm run build` produces a lightweight entry chunk (Three.js & `ez-tree` only loaded when navigating to `/app`).
- [x] `npm test` passes (including updated `/images/styles/` path test in `riderBiomechanics.test.ts` and new `stage1aRoutingAndOps.test.ts`).
- [ ] Manual check on `localhost:5173`: `/`, `/app`, `/app/`, `/privacy`, `/terms` all render cleanly with zero 404s in Network tab.
- [ ] Verify existing IndexedDB rides & `localStorage` settings persist identically when visiting `/app`.
- [ ] Verify Strava OAuth flow starts on `/app` and returns cleanly to `/app`.
- [ ] Verify mobile viewport (`375px`) renders `/` cleanly with zero overflow and shows the non-BLE laptop-link guidance.
