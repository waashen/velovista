# VeloTorq Engineering Backlog & Roadmap

**Current Baseline:** `v1.2.0` · **Tests:** 17/17 suites, 179/179 passing · **Live App:** https://velotorq.com/  
**Companion Doc:** Founder strategy, pricing, Free vs. Pro split, and launch checklist live in `docs/private/MONETIZATION_PLAN.md` *(gitignored)*.

## Product Vision & Signature Highlights

**VeloTorq** is a lightweight, local-first solo indoor smart-trainer platform built around two differentiators that major platforms do not combine:

1. **YouTube During Structured Workouts ("Watch & Train")** — Run full ERG/SIM structured workouts over embed-enabled YouTube videos (race replays, scenic 4K POV, podcasts, films) with minimal unobtrusive HUD, live interval power trace, audio cues, and smooth playback controls.
2. **Enhanced Biomechanics + Realistic 3D Avatars** — Pair high-fidelity rigged `.glb` (`SkinnedMesh`) avatars with real-time cycling biomechanics (IK, bike-fit parameterization, torque-coupled kinematics, BLE Cycling Dynamics, and optional EMG-style muscle-activation visualization).
   - **Combined Signature Mode:** Optional 75/25 Split or floating PiP pairing YouTube playback alongside the live 3D Biomechanics Avatar + Muscle Heatmap + slim interval bar.

### Engineering Guardrails *(Enforce in Every Release)*
- **Lightweight Stylized 60 fps (<10s load):** Prioritize crisp, cohesive stylized 3D visuals over GPU-heavy photorealism; keep strict bundle/asset budgets, lazy-load heavy 3D/modal chunks, and hold 60 fps on older pain-cave laptops.
- **Local-First & Offline-Safe:** Persist rides, checkpoints, and PBs locally in IndexedDB; rides must never break when Wi-Fi drops.
- **Cycling-Specific Physics Core:** Standard Web Bluetooth FTMS/CPS/HRM + native 24-speed virtual shifting (zero proprietary shifting hardware) and realistic, pure-TS cycling dynamics (honest CdA/drafting, inertia, altitude density, real gearing).
- **Curated First-Party Content Only:** Keep Garage 100% first-party curated (no user `.glb` upload; clean original names without third-party bike/pro trademarks).
- **Clean Data Ownership:** Always preserve manual `.FIT`/`.TCX` export and JSON backups.

### Explicit Non-Goals
- MMO multiplayer servers, live peloton chat, or global mass-start racing infrastructure.
- Massive open-world fantasy maps or multi-gigabyte native installers.
- User-uploaded custom `.glb` rider/bike imports.

---

## Roadmap & Milestones *(Aligned 1:1 with Master Plan — Target Paid Launch: Jan 31, 2027)*

**Priority Hierarchy:** **Beta** = Real smart-trainer compatibility · **Free** = Hardware trust + clean `PRO` previews (1-click email-gated 14-day trial) · **Paid** = **(P0)** Security/privacy & US-only Stripe billing → **(P1 Jan 31)** Strava *(w/ `.FIT` + 30-day trial/promo contingency if pending)* + Structured Training & Slim Watch & Train HUD + NP/IF/TSS + curated routes → **(P2 Feb–Mar)** Cycling-specific physics expansion + lightweight world/route/apparel drops & Bio-Scan/cloud sync.

| Window / Stage | Goal & Key Outcomes | Status |
| --- | --- | --- |
| **Shipped (`v1.1.0` → `v1.2.0`)** | Core BLE/FTMS trust, physics, IndexedDB, `.FIT`/`.TCX`, Strava upload, `RiderPose`, rigged `.glb` male & female avatars, real-DEM terrain, VeloTorq rebrand & `velotorq.com` live | Done |
| **Stage 1A *(Week 1: Jan 1–7)*** | Single-origin `/`, `/app`, `/privacy`, `/terms`, `www`→apex 301, Strava compliance fixes, Free YouTube controls, D1 waitlist, PWA SW, Sentry & Report Trainer Issue — **recruit 10-rider compatibility alpha & submit Strava Standard Tier by Jan 7** | Code Done |
| **Stage 1B *(Week 2: Jan 8–14)*** | **Real smart-trainer BLE/FTMS compatibility fixes**, Garage trademark/GLB cleanup, HoloReplay-only + 15s clips, model folders, 2 Beta Rider Styles, \$10 BLE remote guide, 60 fps Grimsel pass → **Verified Trainers list & 150–250 waitlist emails** | In Progress |
| **Stage 2 Build *(Week 3: Jan 15–21)*** | **P0 Security & US-only Stripe billing (`\$4.99/mo` + `\$49/yr` + `\$79` Founding cap 50)** + D1 email-gated 14-day trial/webhooks/daily cron + **ERG fix, FTP Test, workouts, `.zwo`/`.mrc`, NP/IF/TSS, Slim Watch & Train HUD, local video & additional routes** | Not Started |
| **Stage 2 Launch *(Week 4: Jan 22–31)*** | Workers Paid (\$5/mo), real \$4.99 Live smoke test, 45s demo video → **Jan 26–27** Waitlist Founding Pass drop → **Jan 28–31** Public Winter Launch | Not Started |
| **Stage 3 (`v1.1+`) *(Feb–Mar)*** | **Cycling-specific physics expansion** (custom cassettes, hairpins, wind), **lightweight Grimsel shader/landmark polish + monthly route & apparel drops**, 3 remaining Rider Styles (2 → 5), Bike-Fit & Live Bio-Scan, YouTube playlists & Split/PiP, 2-device cap & D1 cloud PB/profile sync | Not Started |

---

## Stage 1A — Quiet 10-Rider BLE & Strava Alpha *(Ship First)*

*Goal: Ship routing, legal pages, Strava compliance, Free YouTube controls, and waitlist capture immediately so 10 real smart-trainer testers can validate BLE and **Strava Standard Tier (>10 athletes) approval** runs in parallel while Grimsel Pass is being polished.*

### Site Routing, Domain, Compliance & Early Ops
- [x] **Single-Origin URL Layout, Landing Page & Legal Pages (`/`, `/app`, `/privacy`, `/terms`)** — detailed spec: [docs/specs/site-routing-and-pages.md](docs/specs/site-routing-and-pages.md) *(root-absolute paths, `www.velotorq.com` → `velotorq.com` 301 redirect in Worker + inline `index.html` guard, lazy-loaded `/app` cockpit + exclude 3D/GLB chunks from `/` SW precache, Chrome/Edge/Brave + BLE FTMS badge, mobile-to-laptop email capture, Strava/YouTube/Stripe legal pages, `ErrorBoundary`)*.
- [x] **Consolidate Worker Config & Strava Callback:** Deleted unused duplicate `workers/strava-oauth/wrangler.toml` (single root `wrangler.jsonc` with Worker name `"app"` intact) and normalized Strava OAuth callback redirect URI to `velotorq.com/app`.
- [x] **Strava Compliance & Security Hardening:** Added official **"Connect with Strava"** SVG button & **"View on Strava"** links, made ride title & description editable (removed hardcoded promo footer & legacy `app.velovista.workers.dev` URL in `src/services/exporters/stravaClient.ts`), verified `cb.scope` includes `activity:write` and auto-cleared tokens on `401` in `src/hooks/useStravaSync.ts`, and rejected missing `Origin` on `OPTIONS`/`POST` in `workers/strava-oauth/src/index.js`.
- [x] **Keep YouTube Player Controls Free & Remove Playback-Rate Sync:** Enabled clickable official YouTube player controls (`controls: 1`, `pointer-events: auto`, unobstructed bottom bar) for **Free** riders (ToS-safe), and removed dynamic speed/power-coupled playback-rate scaling (`src/services/videoSync.ts`, `src/components/VideoStage.tsx`, `RideSession.ts`, and related UI/tests) so YouTube and local `MP4`/`MOV` videos always play cleanly at standard `1.0×` speed.
- [x] **Early Waitlist Capture (Cloudflare D1 + Resend):** Provisioned Cloudflare D1 (`velotorq-billing`, applied `migrations/0001_stage1a_ops.sql` locally & remotely) with `waitlist`, `funnel_events`, and `trainer_reports` tables plus Worker `POST /billing/waitlist` endpoint with optional Resend delivery & 10-minute cooldown.
- [x] **PWA Service Worker Re-Enablement:** Audited & re-enabled production-only Service Worker registration in `src/main.tsx`, linked `public/manifest.webmanifest` in `index.html`, added `"Install App"` button (`pwaInstallStore.ts` + `usePwaInstall.ts`), updated `public/sw.js` to bypass `/billing/*`, `/sync/*`, `/ops/*`, and `/.well-known/*` + prevent HTML-as-JS cache poisoning, and excluded heavy 3D/GLB/WASM/cockpit chunks from `/` precache.
- [x] **Lean Launch Ops:** Added privacy-friendly cookie-free funnel analytics (`POST /ops/event`), zero-dependency Sentry envelope client error tracking (`src/services/sentryClient.ts`), and 1-click **"Report Trainer Issue"** modal (`ReportTrainerIssueModal.tsx`, `POST /ops/trainer-report`, auto-capturing browser UA & trainer device/protocol).

---

## Stage 1B — Compatibility Hardening & Lean Cleanup *(Week 2: Jan 8–14)*

*Goal: Nail **real smart-trainer BLE/FTMS compatibility** across Wahoo, Tacx, Elite, Saris & JetBlack, finish essential trademark/asset/60 fps cleanup so Grimsel Pass looks crisp & lightweight on pain-cave laptops, and grow the waitlist while Strava review runs. (Heavy photorealistic shader rewrites are intentionally deferred to Stage 3 Feb–Mar drops so we hit the **Jan 31** winter launch.)*

### Hardware Compatibility, Garage Cleanup & Shifting Ergonomics
- [ ] **Real-Trainer Compatibility Hardening *(Beta #1 Priority)*:** Triage and fix any BLE FTMS/CPS/HRM pairing, resistance scaling, cadence, or ERG lockup issues reported from the 10-rider compatibility alpha & `trainer_reports`.
- [ ] **Curated Garage Cleanup:** Remove user custom `.GLB` upload UI from **both** `src/components/Modals/GarageModal.tsx` and `src/components/Modals/RouteVideoModal.tsx` (keep `glbCharacterLoader` for first-party avatars) and scrub third-party bike/wheel trademarks (`Colnago`/`ENVE`/`Alpecin`) to clean original names + fair Segment PR physics.
- [ ] **HoloReplay-Only Pacer & 15s Highlight Clips:** Simplify pacer mode to **HoloReplay only** (remove RoboPacer toggle) and shorten `.MP4` highlight clip duration from 30s → **15s** (`src/services/rideVideoRecorder.ts`) for lower RAM & faster exports.
- [ ] **Organize 3D Model Assets & Simplify Cyclist Filenames:** Restructure `public/models/` (and matching `assets/blender/`) into clean subfolders — `cyclist/`, `bike/`, `wheels/`, `apparel/` — and rename cyclist models to simple brand-neutral names (`velovista-quad-cyclist.glb` → `cyclist/male-cyclist.glb`, `velotorq-female-cyclist.glb` → `cyclist/female-cyclist.glb`), updating references in `src/hooks/useRouteMedia.ts`, `scripts/compress-glb.mjs`, and tests.
- [ ] **Polish 2 Starter Rider Styles for Beta:** Finalize clean original style names, custom SVGs (zero pro names/photos in UI), and refined 3D rider postures in `src/data/riderStyles.ts` for the 2 Stage 1 Beta styles:
  1. **Power All-Rounder** *(Ref: Tadej Pogačar)*
  2. **Aero Bullet** *(Ref: Remco Evenepoel)*
- [ ] **Verified \$10 Bluetooth Handlebar-Remote Guide:** Validate and document a cheap Bluetooth media/page-turner handlebar remote mapped to VeloTorq's existing virtual-shift keys so cyclists can shift mid-effort without touching a sweaty laptop keyboard (no phone companion app needed).

### Lightweight 60 fps Performance Pass *(Grimsel Pass — Keep Big Sur & Kyoto Intact)*
- [x] **Pro-Authentic Grimsel Pass Segments & Disable Custom GPX Auto-Segments:** Realigned Grimsel Pass (`alpine-sunrise`) segments to pro cycling criteria (`alp-handegg-sprint` 350 m flat valley sprint, `alp-handegg-kom` Cat 1, `alp-summit-kom` Cat 2 ending near Passhöhe), added ASO `L_km × G%²` climb categorization helpers & badges, enforced forward-only (outbound/uphill) segment activation/PR tracking & 3D arch visibility (leaving Kyoto unchanged), and disabled synthetic auto-generated segments on custom `.GPX` imports.
- [x] **Localhost-Only Spectator / Route Flythrough Mode *(Dev Tooling)*:** Strictly gated to localhost (`import.meta.env.DEV` / `localhost` / `127.0.0.1`, never exposed in production builds) for rapid 3D route & scenery QA: toggleable fast-travel speed multiplier (`1× / 5× / 15× / 30×`), route distance scrubber / jump-to-meter slider, `←`/`→` distance nudge, and automatic suppression of ride recording, PB writes, and Strava export while active.
- [ ] **Incremental Ring-Buffer Slot Updates:** In `src/components/ThreeRoadStage.tsx`, recompute only newly entered slots (`delta = firstSlot - lastSlot`) on `prop`, `grass`, and `accent` advance instead of rebuilding entire pools (~95% less slot-advance CPU spike).
- [ ] **Shadow Budget & Dynamic DPR:** Decouple world `sun` shadow resolution (512–1024px / optional half-rate update) from crisp `riderShadowSun` and add automatic FPS-aware dynamic DPR scaling (`2.0 → 1.25` when `<50 fps`) so pain-cave laptops hold 60 fps.

---

## Stage 2 — Winter Paid Launch *(Target: Jan 31, 2027 · US-Only Stripe)*

*Goal: Launch Pro before winter peaks (**Jan 28–31**). Priority order: **(P0 Trust Floor)** Security, privacy & bulletproof US-only Stripe billing (**\$4.99/mo + \$49/yr + \$79 Founding cap 50**) → **(Core Paid Value)** Direct Strava upload (w/ `.FIT` + temporary 30-day trial / promo contingency if review is still pending), **Structured Training & Slim Watch & Train HUD + NP/IF/TSS**, additional curated routes, and clean `PRO` previews inside the Free experience.*

### Curated Routes & Watch & Train Core *(Swapped In for High Pro Value)*
- [ ] **Expand Curated Real-GPS Route Library:** Polish additional curated 3D routes (`src/data/realRoadData.ts`, `src/data/presets.ts`) for Pro launch (keeping Free strictly capped at **Grimsel Pass + 3–4 starter workouts**) and establish a clean workflow for regular route drops.
- [ ] **Minimal "Watch & Train" Workout Bar *(Pro Headline Feature)*:** Build a slim, transparent bottom workout bar (~64 px) that auto-hides unrelated 3D-route widgets (`Ghost Pacer`, `Flow Streak`, `RouteMapOverlay`, `ElevationStrip`) when watching YouTube, rendering a **live interval timeline + scrolling actual-power trace + next-block preview** with countdowns (never covering YouTube controls/ads).
- [ ] **Core Training Load Metrics (`NP` / `IF` / `TSS` / `W/kg`):** Compute and display **30s Normalized Power (NP)**, **Intensity Factor (IF)**, **TSS**, **Variability Index (VI)**, **W/kg**, **3s smoothed live power**, and **Time-in-Zone** bars (fixing `kcal` formula accuracy in `sampleNormalizer.ts` and exporting session metrics to `.FIT`).

### Workouts, ERG Fixes & Local Video / GPX
- [ ] **Fix Active-Workout ERG Overwrite Bug:** Stop 100 ms ticks in `src/hooks/useRideSimulation.ts` from erasing manual `+5W`/`-5W`/`[1–5]` offsets during structured workouts.
- [ ] **Workout Playback Controls:** Add Skip Block, Previous/Restart Block, Extend Warmup/Cooldown, keyboard shortcuts for `workoutBiasPct`, and keep workout progress visible/advancing when temporarily toggling SIM mode mid-workout.
- [ ] **Declarative Workout Schema & `.zwo`/`.erg`/`.mrc` Importer:** Upgrade `WorkoutBlock` (`src/types/ride.ts`, `src/services/workoutEngine.ts`) to support steady blocks, ramps, repeat intervals, free-ride (auto-SIM) blocks, cadence targets, and timed coaching text events; add `.zwo` (Zwift XML), `.erg`, and `.mrc` file import.
- [ ] **FTP Test & Expanded Built-In Catalog:** Ship **Ramp Test & 20-min FTP Test** (with auto-FTP calculation & save prompt) plus expanded 30/45/60/90-min structured workouts.
- [ ] **Local Video Picker & `.GPX` Elevation Clarity:** Re-wire the local `MP4`/`MOV` video file picker in `src/components/Modals/RouteVideoModal.tsx` and clarify in UI that imported custom `.GPX` files drive elevation/grade physics only.

### Lightweight Accounts (`user_id`), US-Only Stripe Billing & Pro Gating
- [ ] **Expand Cloudflare D1 (`velotorq-billing`) Schema:** Add `users` (`id`, `email` UNIQUE lowercase, `google_sub` UNIQUE nullable, `created_at`), `entitlements` (keyed by `user_id`), `trials` (keyed by `user_id`), `webhook_events`, `recovery_codes`, `active_devices`, `profiles`, and `segment_efforts` tables and update `wrangler.jsonc` (`run_worker_first: ["/health", "/strava/*", "/auth/*", "/billing/*", "/sync/*"]`).
- [ ] **Lightweight Passwordless Auth (`Google OAuth` + `Email 6-Digit Code`):** Keep Free riding **100% guest-first** (no login wall on `/app`). Implement `/auth/google/start` & `/auth/google/callback` (OIDC Auth Code + PKCE, requiring `email_verified: true`) alongside `POST /billing/recover` & `POST /billing/verify-code` (Cloudflare Turnstile + rate-limited 6-digit hashed single-use OTP via Resend) so both methods resolve to the same `user_id` and issue a signed HMAC-SHA256 session token *(skip Facebook/X/Microsoft; keep Strava strictly separate as ride sync)*.
- [ ] **Hardened Worker Billing API (US-Only Checkout):** Update Worker router & CORS (`GET/POST/PUT/DELETE` + `Authorization` header + raw `request.text()` body for `Stripe-Signature`) and implement:
  - `POST /billing/checkout` (US-only Stripe Checkout tied to `user_id` for **\$4.99/mo Monthly**, **\$49/yr Annual**, & **\$79 Founding Pass** with **pre-checkout 50-pass cap check**)
  - `POST /billing/webhook` (`crypto.subtle.timingSafeEqual` `Stripe-Signature` check, atomic `env.DB.batch` with `webhook_events` `event.id` idempotency, webhook `5xx` alerting; handles `checkout.session.completed` [auto-canceling monthly/annual sub on Founding upgrade + atomic Founding 50-cap with automatic overflow refund], `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` [Cancel-at-Period-End + 1-click Resume], `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`)
  - `POST /billing/activate` (single-use `?session_id=` with direct Stripe `GET /v1/checkout/sessions/{id}` race-condition fallback, strips query param via `history.replaceState`, returns signed HMAC-SHA256 Pro token with `user_id`/`kid`/`dev`/`ver`)
  - `POST /billing/trial/start` (requires signed-in `user_id` via Google or Email OTP; records `trial_ends_at` in D1 `trials` table to prevent infinite local resets)
  - `POST /billing/portal` (verified against D1 `user_id`; returns short-lived Stripe Billing Portal session for Cancel-at-Period-End / Resume / Update Card)
- [ ] **Lean Daily Trial & Win-Back Cron:** Add a single Cloudflare Workers scheduled daily cron reading `trial_ends_at` / `paused_at` in D1 to send Day-11 / Day-14 trial expiry reminders and seasonal pause win-back emails via Resend.
- [ ] **Client Auth, Entitlements & Trial:** Add `src/config/entitlements.ts` and `src/hooks/useEntitlement.ts` (guest-first Free mode, explicit-start Google/Email 14-day no-card trial → Free fallback, 7–14d offline token cache, automatic `?session_id=` activation without colliding with `useStravaSync` URL cleanup, visible *"Signed in as … · VeloTorq Pro"* status in Settings).
- [ ] **Upgrade UI & Non-Intrusive Gating:** Build `src/components/Modals/UpgradeModal.tsx` (advertising `[Stage 2]` live features only: Monthly \$4.99, Annual \$49, Founding \$79 + `Continue with Google / Email Code`) and wire clean `PRO` badges & Membership/Pause controls across `RouteVideoModal`, `WorkoutModal`, `GarageModal`, and `SettingsSummaryModal`.

---

## Stage 3 (`v1.1+`) — Feb–Mar Retention Drops & Pro Depth *(Post-Launch)*

*Goal: Compound retention and justify future price step-up (\$6.99–\$7.99/mo) with **cycling-specific physics differentiators**, **lightweight world/route/apparel drops**, expanded Watch & Train media, 5 Rider Styles + Bio-Scan biomechanics, and cross-device personal PB sync.*

### Cycling-Specific Physics Differentiation *(Pure TS, Zero GPU Bloat)*
- [ ] **Customizable Real Outdoor Drivetrains:** Let riders select authentic outdoor gearing (`50/34`, `52/36`, `53/39` chainrings × `11–30`, `11–34` cassettes) in Garage/Settings rather than fixed arcade gear steps.
- [ ] **Authentic Hairpin Cornering & Inertia Feel:** Add realistic corner-radius speed deceleration on alpine hairpins (e.g., Grimsel Pass switchbacks) and smooth flywheel inertia across sharp gradient transitions.
- [ ] **Optional Wind & Aero Realism:** Add toggleable headwind/crosswind modeling and refined posture-dependent CdA / honest non-sticky drafting physics.

### Lightweight Stylized World Polish & Monthly Route / Apparel Drops *(Grimsel First)*
- [ ] **Photographic Sky, Cloud Shadows & Atmospheric Depth:** Upgrade `createSkyDome` (`src/engine3d/world/worldMeshes.ts`) to compressed 2K panoramic WebP skies (or baked/scrolling cloud layer) + matching horizon haze band, cool sky-blue hemisphere shadow fill with warmer sun key / ACES Filmic contrast, exponential fog matched to lower sky horizon, **scrolling valley cloud shadows**, and **distant mountain horizon rock/snow breakup + cool blue aerial perspective** in `buildMountainHorizon`.
- [ ] **Water Shading Realism (Anti-Moiré, Fresnel & Wet Shore):** In `buildCurvedLakeWaterRibbon` / `buildCorridorWaterSurfaceMesh` (`src/engine3d/world/terrainEngine.ts`), switch to dual-scale scrolling normal maps with mipmaps + anisotropy, add cheap analytic Fresnel sky-horizon reflection, and darken a damp shoreline terrain band (`~1.5 m` above water level).
- [ ] **Compact PBR Surface Textures:** Upgrade road/terrain fills with compact tileable CC0 PBR textures (albedo + normal + roughness WebP/KTX2 for weathered alpine tarmac, fractured cliff rock, pine soil) layered with `applyTerrainAntiTilingShader`, slope-based blending, and feathered gravel road edges.
- [ ] **Instanced Trees + Baked Far-Hillside Billboards:** Convert near-road `ez-tree` props (`src/engine3d/world/ezTreeFactory.ts`, `ThreeRoadStage.tsx`) to `THREE.InstancedMesh` with per-instance foliage tint variation and pre-bake tree impostor billboards for 70–350 m hillsides (~2 draw calls).
- [ ] **Low-Poly Hero Landmarks, Roadside Micro-Clutter & Grounding AO:** Add theme-authentic instanced landmarks with baked vertex-color base AO (alpine snow-poles, granite guard stones, stone retaining walls/galleries, km markers/trail signs) and roadside scree pebbles/wildflowers + monthly Pro apparel/bike/route drops.

### Extended "Watch & Train" & Summary Charts
- [ ] **Web Audio Workout & Ride Cues:** Add toggleable Web Audio cues (independent of YouTube mute): 3-2-1 interval countdown ticks, transition chimes, virtual-shift click, and PR chimes.
- [ ] **Advanced YouTube Cockpit Controls & Playlists:** Add IFrame API `seekTo` (`±15s`/`±60s`), scrub bar, `&t=` start-time parsing, muted-autoplay recovery prompt, **YouTube playlist (`&list=`) & multi-video queue support**, and saved favorite channels/recent URLs for 60–90m workouts.
- [ ] **Interactive Post-Ride Summary Charts:** Upgrade `SettingsSummaryModal.tsx` with interactive **Power/HR/Cadence/Elevation time-series chart**, **Peak Power Curve (MMP)**, and **per-interval compliance table**.
- [ ] **Additional Cloud Sync Evaluation:** Evaluate optional Intervals.icu API key and Garmin Connect sync.
- [ ] **Combined Signature Mode (Split / PiP):** Add optional **75/25 Split-View / floating PiP** pairing YouTube playback alongside the live 3D Biomechanics Avatar + Bio-Scan Muscle Heatmap + slim interval bar.

### Full 5-Style Roster, Parameterized Bike-Fit & Live "Bio-Scan"
- [ ] **Expand Polished Rider Styles (2 → 5):** Complete the remaining 3 Pro archetypes in `src/data/riderStyles.ts` (clean original names & custom SVGs only):
  3. **Pure Climber** *(Ref: Jonas Vingegaard)*
  4. **Pure Sprinter** *(Ref: Jasper Philipsen)*
  5. **Puncheur & Descender** *(Ref: Tom Pidcock)*
- [ ] **Parameterized Bike-Fit Controls:** Expose rider anthropometry & bike-fit (height, inseam, torso/arm ratio, saddle height & setback, crank length `165–175 mm`, bar stack/reach, cleat fore-aft) in `GarageModal.tsx`.
- [ ] **Torque- & Cadence-Aware Kinematics:** Upgrade biomechanics with 3D knee tracking (Q-factor / varus-valgus), pelvic rock when over-extended, dead-spot ankling lag at low cadence, and subtle fatigue posture drift.
- [ ] **BLE Cycling Dynamics Telemetry:** Parse extended fields in `parseCyclingPowerMeasurement` (`src/services/ftmsProtocol.ts`: L/R Pedal Power Balance, Accumulated Torque, Extreme Force/Torque Angles, Dead-Spot Angles) plus a realistic physics-modeled fallback for single-sided trainers & Desk Simulator.
- [ ] **Live "Bio-Scan" Visualization:** Add toggleable **EMG-style muscle-activation heatmap** shader overlay (quads, hamstrings, glutes, calves, core/arms), compact **360° Polar Power-Phase & Joint-Angle HUD**, and dedicated sagittal `biomech` camera preset in `src/engine3d/world/cameraController.ts`.

### 2-Device Cap & Cross-Device PB / Profile Sync
- [ ] **2-Device Active Cap:** Enforce configurable 2-device limit (`active_devices` table, `device_swap_token` for self-serve replacement, `POST /billing/refresh` & `DELETE /billing/devices/:deviceId`).
- [ ] **Local Segment PB History (`rideDb.ts` v2):** Upgrade `src/core/storage/rideDb.ts` (`DB_VERSION = 2`) with `segmentEfforts` store (`elapsedSec`, `avgWatts`, `avgWkg`, `avgHrBpm`, `avgCadenceRpm`, compact `ghostSplits` on PR rows), JSON backup/import inclusion, and legacy `velovista.bests.v1` migration.
- [ ] **Personal Segment Benchmark Tiers:** Add static **Gold / Silver / Bronze W/kg benchmark tiers** per curated segment and a subtle post-ride Segment summary teaser for Free users (zero mid-ride popups on Free).
- [ ] **D1 Cloud Profile & PB Sync:** Implement Pro endpoints: `GET/PUT /sync/profile` (`profile_json` ≤16 KB: FTP, weight, units, bike-fit, RiderStyleProfile, Garage loadout), `POST/GET /sync/efforts`, and `DELETE /sync/data` (GDPR erasure).

---

## Target Domain Architecture

Move incrementally from technical folders (`hooks/`, `services/`) to six clear domain boundaries with unidirectional data flow:

```mermaid
flowchart LR
    Devices["1. Devices (BLE FTMS, HRM, Simulator)"] --> Session
    Workouts["4. Workouts (Schema, Parser, Scheduler)"] --> Session
    Content["5. Content (Bikes, Apparel, Routes, Assets)"] --> Session
    Content --> Views

    Session["1b. Ride Session & Activity (Clock, State, FIT/TCX, Strava)"] <--> Dynamics["3. Sports Dynamics (Bike Physics + RiderPose)"]

    Session --> Views["2. Stage Views (3D RigAdapter+Skin, 2D Map, YouTube)"]
    Session --> UI["6. UI Cockpit & Profile (HUD, Garage, IndexedDB)"]
```

| Domain | Responsibility |
| --- | --- |
| **1. Devices** | Web Bluetooth FTMS/CPS/HRM/CSC adapters and Desk Simulator behind one `DeviceSource` interface. |
| **1b. Ride Session & Activity** | Pure TS orchestrator owning ride lifecycle (`idle → active → paused → finished`), monotonic clock, 1 Hz recording, crash checkpoints, `.FIT`/`.TCX` exporters, and direct **Strava** upload. |
| **2. Stage Views / Rendering** | Independent views consuming `RideFrame` snapshots: Three.js `RigAdapter` + `Skin` (`SkinnedMesh`/procedural), 2D GPS map, and YouTube/MP4 video stage. |
| **3. Sports Dynamics** | Pure TS math (zero Three.js): longitudinal bike physics + biomechanics solver emitting an abstract `RiderPose`. |
| **4. Workouts** | Declarative JSON schema (`.zwo`/`.erg`/`.mrc` compatible), parser/importer, interval scheduler, ramp/free-ride logic, and training load math (NP/IF/TSS). |
| **5. Content** | Data-driven bike/wheelset/apparel catalogs (with physical `weightKg` & `cdaDelta`), GPX/route definitions, world themes, and `.glb`/texture assets. |
| **6. UI Cockpit & Profile** | Thin React shell for HUD, Garage showroom, Workout picker, keyboard shortcuts, user settings, and IndexedDB persistence. |

---

## Shipped History *(Completed Foundation)*

### Core Platform, Hardware Trust & Exporters (`v1.1.0` → `v1.2.0`)
- [x] Web Bluetooth FTMS (`0x1826`), CPS (`0x1818`), and HRM (`0x180D`) parsing, 24-speed virtual shifting, FTMS+CPS collision fix, `0x2AD9` control responses, supported range reads (`0x2AD6`/`0x2AD8`), bridged HR, stale-telemetry watchdog, and HR auto-reconnect.
- [x] Pure TS `RideSession` state machine + `DeviceSource` interface + Web Worker `tickClock` (anti-throttle) + IndexedDB persistence (`rideDb.ts`) with crash checkpoints, JSON backup/import, unlimited ride duration, Finish confirmation, auto-pause, and Screen Wake Lock.
- [x] Realistic physics engine: descent coast-down fix, bike/wheelset `weightKg`/`cdaDelta`/`crr`, posture-dependent CdA, altitude air density (`ρ(elev)`), ERG "spiral-of-death" cadence relief, leading-edge shifting coalescing, GPX grade smoothing, and 50% downhill scaling.
- [x] Binary `.FIT` (`sport=2`, `sub_sport=58` VirtualRide) & `.TCX` export with pause/resume timers, multi-track splits, and interval/segment/manual `lap` records; Metric (`km/m/kg`) ↔ Imperial (`mi/ft/lb`) switching.
- [x] Direct Strava OAuth2 & `.FIT` upload via Cloudflare Worker (`workers/strava-oauth/`) with CSRF validation, automatic token refresh, upload status polling, auto-upload toggle, and History status badges.
- [x] Build-time Vite SW precaching (`velotorqSwPrecache`), 2D GPS minimap overlay, basic YouTube + ERG `1.0x` playback, and automated `stop:dev` / deploy-guard scripts (`17/17` Vitest suites, `174/174` tests passing).

### Biomechanics Foundation, Rigged `.glb` Avatars & Real Terrain
- [x] Pro cyclist biomechanics study across 7 reference riders ([docs/PRO_BIOMECHANICS_STUDY.md](docs/PRO_BIOMECHANICS_STUDY.md)), pure-TS `RiderPose` solver (`src/core/dynamics/`), dynamic hoods/aero-hoods/drops grip IK, selectable `RiderStyleProfile` system, and pro name/photo scrubbing from UI & `public/images/pros/`.
- [x] Rigged `.glb` `SkinnedMesh` male & female cyclists (`velovista-quad-cyclist.glb` compressed to 2.1 MB, `velotorq-female-cyclist.glb` 2.3 MB, orphaned `velovista-pro-cyclist.glb` deleted) with `scripts/compress-glb.mjs`, humanoid bone-retargeting IK, PBR micro-textures, `MeshPhysicalMaterial` cloth sheen, `PMREMGenerator` IBL, and dual crisp shadows.
- [x] Baked real-world DEM terrain profiles (`scripts/bake-real-terrain.mjs`, `src/data/realTerrainData.ts`) and regional `ez-tree` flora (`ezTreeFactory.ts`, `regionalFlora.ts`).

### VeloTorq Rebrand & Production Domain
- [x] Renamed app from VeloVista → **VeloTorq** across UI, metadata, PWA icons, and exports while preserving `velovista.*` storage fallbacks and old-origin migration banner.
- [x] Attached `velotorq.com` & `www.velotorq.com` custom domains in `wrangler.jsonc`, updated `ALLOWED_ORIGINS` and GitHub Pages redirect, and deployed live to `https://velotorq.com/`.

---

## Progress Log

| Date | Milestone | Notes |
| --- | --- | --- |
| 2026-12-26 | `v1.1.0` shipped & backlog created | Published GitHub Release `v1.1.0` (`5a49264`); finalized roadmap covering reliability, biomechanics/avatars, and Watch & Train workouts. |
| 2026-12-26 | Core reliability & Metric/Imperial shipped | Extracted `RideSession` & `tickClock`, added IndexedDB + crash recovery + Wake Lock, hardened FTMS/BLE & ERG relief, upgraded physics & `.FIT`/`.TCX` exports, and added unit switching. |
| 2026-12-26 | Biomechanics study & `RiderPose` shipped | Completed [docs/PRO_BIOMECHANICS_STUDY.md](docs/PRO_BIOMECHANICS_STUDY.md), pure-TS `RiderPose` solver, dynamic grip IK, and Garage **Style** tab. |
| 2026-12-30 | Rigged `.glb` avatars, real DEM & Strava | Integrated rigged male & female `.glb` cyclists with GLB compression, PBR/PMREM lighting, real-DEM terrain + `ez-tree` flora, and direct Strava upload. |
| 2026-12-31 | VeloTorq rebrand & `velotorq.com` live | Rebranded to **VeloTorq**, launched `https://velotorq.com/` + `support@velotorq.com`, configured live Stripe account & products, and aligned `BACKLOG.md` 1:1 with the 2-stage launch plan. |
| 2026-12-31 | Stage 1A Alpha implemented | Shipped single-origin `/`, `/app`, `/privacy`, `/terms`, `www`→apex 301, Strava compliance hardening, clickable `1.0×` YouTube controls, D1 `velotorq-billing` (`waitlist`, `funnel_events`, `trainer_reports`) + Resend endpoint, filtered prod PWA SW + Install App, Sentry envelope client, and Report Trainer Issue modal (`18/18` suites, `182/182` tests). |
| 2026-12-31 | Planar Distance LOD & Route Explorer | Fixed non-monotonic flora/hillside/shader LODs via frustum-aligned planar view depth and universal 3-tier proxies; added localhost-only tree-shaken 3D Route Explorer (`1×/5×/15×/30×`, scrubber, `←`/`→` nudge, recording/PB/Strava suppression; `17/17` suites, `179/179` tests). |
