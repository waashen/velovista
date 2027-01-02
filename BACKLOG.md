# VeloTorq Engineering Backlog & Roadmap

**Current Baseline:** `v1.2.0` · **Tests:** 20/20 suites, 213/213 passing · **Live App:** https://velotorq.com/  
**Companion Doc:** Founder strategy, pricing, Free vs. Pro split, and launch checklist live in `docs/private/MONETIZATION_PLAN.md` *(gitignored)*.  
**Task IDs, Owners & Merge State:** Open tasks use permanent sequential IDs (`VT-01`, `VT-02`, …; **next free ID: `VT-48`**), an owner tag (**`[AGENT]`** via the `next-task` skill or **`[HUMAN]`**), and explicit merge state when checked off: `- [x] ... *(pending merge: \`feat/vt-xx\`)*` on a feature branch → `- [x] ... *(merged)*` once merged into `main`. Never renumber existing IDs when tasks move between weeks or stages.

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

**Priority Hierarchy:** **Beta** = Real smart-trainer compatibility on **2 crisp routes (Grimsel Pass Hilly + Coastal Flat; Kyoto disabled)** · **Free** = Both Beta routes + hardware trust + clean `PRO` previews (1-click Email-OTP 14-day trial; existing beta saved `.GPX` routes grandfathered) · **Paid** = **(P0)** Security/privacy & US-only Stripe billing (Email 6-Digit OTP for Jan 31 → Google OAuth in Feb) → **(P1 Jan 31)** Strava *(w/ `.FIT` + 30-day D1 trial contingency if pending)* + Structured Training & Slim Watch & Train HUD + NP/IF/TSS + `.zwo` + local video/new `.GPX` + Pro Garage → **(P2 Feb–Mar)** Pro 3D route drops, Google OAuth, `.erg`/`.mrc`, cycling-specific physics expansion, lightweight world/apparel drops & Bio-Scan/cloud sync.

| Window / Stage | Goal & Key Outcomes | Status |
| --- | --- | --- |
| **Shipped (`v1.1.0` → `v1.2.0`)** | Core BLE/FTMS trust, physics, IndexedDB, `.FIT`/`.TCX`, Strava upload, `RiderPose`, rigged `.glb` male & female avatars, real-DEM terrain, 15s clips, 2 Beta Rider Styles, VeloTorq rebrand & `velotorq.com` live | Done |
| **Week 1 (Jan 1–7) — Stage 1A Hardening** | Fix Strava title/desc forwarding, Worker rate-limits/Turnstile, `SENTRY_DSN` wiring, live BLE (`0x80`/`0x2AD6`) & ERG/crash bugs; prep Stripe `\$49/yr` + free Radar CVC/payment-method settings + D1 `0002` migration → **submit Strava Standard Tier by Jan 7** | In Progress |
| **Week 2 (Jan 8–14) — Billing Core + Stage 1B** | Triage BLE feedback; **add Coastal Flat route (reusing existing `'coastal'` theme) & disable Kyoto**; scrub trademarks (`ENVE`/`SL8`/Fit tab), remove custom `.GLB` upload, hide RoboPacer, fix YouTube top-bar/recorder, ship 60 fps dynamic DPR/shadows & \$10 BLE remote guide; build **Email 6-Digit OTP + US-only Stripe billing + `useEntitlement` + `UpgradeModal`** | Not Started |
| **Week 3 (Jan 15–21) — Stage 2 Pro Value** | Ship **Slim Watch & Train 64 px HUD**, **NP/IF/TSS** (+ `.FIT` export), **`.zwo` import**, **6–8 built-in 30–90m workouts + Ramp/20m FTP Test**, **local video file picker**, and synced `LandingPage.tsx` copy (**Grimsel + Coastal Flat Free Forever**; Pro route drops starting Feb) | Not Started |
| **Week 4 (Jan 22–31) — QA & Winter Launch** | Workers Paid (\$5/mo), real \$4.99 Live smoke test, 45s demo video → **Jan 26–27** Waitlist Founding Pass drop → **Jan 28–31** Public Winter Launch *(30-day D1 trial + `.FIT` if Strava pending)* | Not Started |
| **Stage 3 (`v1.1+`) *(Feb–Mar)*** | **Google OAuth** (same `user_id`), Day-11/14 trial & win-back crons, `.erg`/`.mrc`, **Pro curated 3D route drops**, **cycling-specific physics expansion**, **lightweight world shader/landmark polish + monthly apparel drops**, 3 remaining Rider Styles (2 → 5), Bike-Fit & Bio-Scan, 2-device cap & D1 cloud PB sync, model folder refactor & `ez-tree` trim | Not Started |

---

## Week 1 (Jan 1–7) — Stage 1A Hardening, BLE Fixes & Billing Infra Prep

*Goal: Fix live Strava/Worker/BLE/crash bugs before submitting **Strava Standard Tier by Jan 7**, protect the live Worker & Resend quota from abuse, and lay D1 billing foundations early so Week 3 isn't overloaded.*

### Shipped Stage 1A Foundation
- [x] **Single-Origin URL Layout, Landing Page & Legal Pages (`/`, `/app`, `/privacy`, `/terms`)** — detailed spec: [docs/specs/site-routing-and-pages.md](docs/specs/site-routing-and-pages.md) *(root-absolute paths, `www.velotorq.com` → `velotorq.com` 301 redirect in Worker + inline `index.html` guard, lazy-loaded `/app` cockpit + exclude 3D/GLB chunks from `/` SW precache, Chrome/Edge/Brave + BLE FTMS badge, mobile-to-laptop email capture, Strava/YouTube/Stripe legal pages, `ErrorBoundary`)*.
- [x] **Consolidate Worker Config & Strava Callback:** Deleted unused duplicate `workers/strava-oauth/wrangler.toml` (single root `wrangler.jsonc` with Worker name `"app"` intact) and normalized Strava OAuth callback redirect URI to `velotorq.com/app`.
- [x] **Keep YouTube Player Controls Free & Remove Playback-Rate Sync:** Enabled clickable official YouTube player controls (`controls: 1`, `pointer-events: auto`, unobstructed bottom bar) for **Free** riders (ToS-safe), and removed dynamic speed/power-coupled playback-rate scaling (`src/services/videoSync.ts`, `src/components/VideoStage.tsx`, `RideSession.ts`, and related UI/tests).
- [x] **Early Waitlist Capture & Launch Ops (Cloudflare D1 + Resend):** Provisioned Cloudflare D1 (`velotorq-billing`, applied `migrations/0001_stage1a_ops.sql`) with `waitlist`, `funnel_events`, and `trainer_reports` tables, `POST /billing/waitlist`, `POST /ops/event`, `POST /ops/trainer-report`, `ReportTrainerIssueModal.tsx`, and re-enabled production Service Worker + `"Install App"` button.
- [x] **15s Highlight Clips & 2 Beta Rider Styles:** `MAX_RIDE_CLIP_SEC = 15` (`src/services/rideVideoRecorder.ts`) and clean `Power All-Rounder` + `Aero Bullet` styles with custom SVGs (`src/data/riderStyles.ts`) shipped.
- [x] **Pro-Authentic Grimsel Pass Segments, Disable Custom GPX Auto-Segments & Localhost Spectator Mode:** Realigned Grimsel Pass segments (`alp-handegg-sprint`, Cat 1 `alp-handegg-kom`, Cat 2 `alp-summit-kom`), disabled auto-segments on custom `.GPX`, and shipped localhost-only Spectator / Route Flythrough mode.
- [x] **Route & Playback Modal Redesign + Video-Mode Control Guards:** Shipped 2-page `Overview | Profile` curated route cards (full-bleed scenic WebP photos, highlighted elevation chart & segment list), imageless custom `.GPX` overview cards, 2-checkpoint Playback Source selector (`Assigned 3D Scenic World` vs. `YouTube Video or Local MP4 File` with local `MP4`/`MOV`/`WebM` file picker), live 4K YouTube presets with error-code recovery UI & `strict-origin-when-cross-origin` referrer policy, draft-staged sticky `Cancel`/`OK` footer, modal shortcut isolation, and disabled `U-Turn`/`Explore`/`3D Camera` controls + shortcuts during video playback.
- [x] **6-Step Guided Cockpit Quick Tour:** Shipped first-visit spotlight coachmarks (`Pair Trainer`, `Set Rider Weight & FTP` with live readout & 1-click `Open Rider Profile` modal pause/resume, `Route & Playback`, `3D Garage`, `SIM/ERG & Workouts`, `Bike Computer & Start Ride`), early turn-off (`Turn Off Tour` / `×` / `Escape`) persisted in `localStorage`, enlarged full-width Welcome card button, and top-bar **Tour** toggle.
- [x] **165 cm Female 3D Cyclist Overhaul & Male/Female Foot-Shoe Calibration:** Resculpted rigged female `.glb`/`.blend` cyclist and procedural fallback head/hair to a `165.0 cm / 53 kg` pro climber reference (proportionate `21.5 cm` oval head/face with rebaked face textures, warm honey-blonde swept ponytail, raised collar/neck, `40.2 cm` rounded shoulders, closer-set narrow-base race-jersey chest drape, balanced `35.6 cm` hip-to-thigh curve, and aligned 30-bone finger rig), updated female default bike-fit (`165 cm` / `77.0 cm` inseam / `53.5 cm` arm → Size `XS`, `680 mm` saddle, `360 mm` bar floor, proportional cleat-to-ankle lever & BDC stack compensation), and calibrated male (EU 43: `27.1 cm` foot / `28.5 cm` shoe) and female (EU 38: `24.0 cm` foot / `25.4 cm` shoe) lengths with GLB regression guards (`20/20` suites, `212/212` tests).
- [x] **Standing/Sprint Cadence-Whip Sync & Male/Female Arm Calibration:** Phase-locked out-of-the-saddle bike roll (`cos(crankAngle + 0.18)`) opposite the pushing foot at BDC and counter-phased torso yaw/roll, 3-bone spine twist/side-bend, and clavicle heave across `climb-stand` and `sprint` (16-step full-revolution anti-correlation guard, `r < -0.95`); calibrated male (`180 cm`: `29.1 + 25.7 = 54.8 cm`) and female (`165 cm`: `26.2 + 23.1 = 49.3 cm`, `79.57 cm` leg sum at `1.000×` runtime scale, `46.8 cm` `HJC → GH` trunk) de Leva joint-center arm lengths, sculpted a smooth `C¹` elbow-to-forearm radial taper with `0.35×` forearm `armFlex` attenuation on both `.blend`/`.glb` models, and added GLB arm-length & diameter-ratio regression guards (`20/20` suites, `213/213` tests).

### Week 1 Must-Fix Blockers *(Before Jan 7 Strava Submission & 10-Rider Alpha)*
- [x] **`VT-01` `[AGENT]` Fix Dropped Strava Editable Title/Description & Lock Proxy URL:** Pass the 2nd `{ title, description }` `overrides` argument through `src/App.tsx:864-870` (`onUploadRide: (ride, overrides) => void strava.uploadRide(ride, overrides)`), and lock `stravaProxyUrl` in `SettingsSummaryModal.tsx:969-1015` to the production Worker origin (remove arbitrary user-editable HTTPS proxy override). *(merged)*
- [x] **`VT-02` `[AGENT]` Harden Live Worker Endpoints & Wire Runtime `SENTRY_DSN`:** Add IP rate-limiting / Turnstile / cooldowns to `POST /ops/trainer-report` (currently zero cooldown → Resend spam risk), `POST /billing/waitlist`, and `POST /ops/event` in `workers/strava-oauth/src/index.js`; remove `localhost:5173` and `waashen.github.io` from prod `ALLOWED_ORIGINS` (`wrangler.jsonc:30`); wire `GET /health` `sentry_dsn` into `configureSentryDsn()` (`src/services/sentryClient.ts`). *(merged)*
- [ ] **`VT-03` `[AGENT]` Fix Live BLE/FTMS, HRM, ERG Overwrite & Crash-Recovery Bugs:**
  - Await `0x80` control-point indications on `0x00` Request Control & `0x07` Start/Resume (`src/services/trainerBluetooth.ts:281-282`) so strict Wahoo/Tacx/Elite firmware doesn't drop control.
  - Fix 1-byte `0..200` resistance clamp in `encodeTargetResistanceLevel` (`src/services/ftmsProtocol.ts:370-374`) for trainers whose `0x2AD6` range exceeds 200.
  - **HRM Compatibility Hardening (`ftmsProtocol.ts:302-311`, `trainerBluetooth.ts:385-460`):** Filter `bpm <= 0` and BLE Sensor Contact lost flags (`0b10`) out of `parseHeartRateMeasurement` so dry straps don't log `0 bpm` into `.FIT`/Strava; clean up duplicate `characteristicvaluechanged` listeners and detach prior `hrDevice` on reconnect/re-pair; add standalone HR-only disconnect; add an *"All BLE Devices"* fallback (`optionalServices: [0x180D]`) for broadcast-mode watches/armbands that omit `0x180D` from primary scan packets, plus a pairing tip on single-channel BLE straps & trainer FTMS HR bridging.
  - Fix active-workout ERG overwrite bug in **`src/core/session/RideSession.ts:610-631`** (stop 100 ms `erg_target` ticks from wiping manual `+5W`/`-5W`/zone offsets).
  - Fix crash-recovery route mismatch in `src/hooks/useRideSimulation.ts:446-455` (restore draft onto `recoverableDraft.routeId` instead of current route).
- [ ] **`VT-04` `[AGENT]` Early Stage 2 Infra Prep:** Apply D1 `0002` billing migration (`users`, `entitlements`, `trials`, `webhook_events`, `recovery_codes`, `active_devices`, `profiles`, `segment_efforts`) and update `wrangler.jsonc` `run_worker_first` + `public/sw.js` `isBypassPath` (**preserving `"/ops/*"`** alongside `"/health"`, `"/strava/*"`, `"/billing/*"`, `"/sync/*"`, and `"/auth/*"`).

---

## Week 2 (Jan 8–14) — Billing Core + Lean Stage 1B Cleanup

*Goal: Triage real-trainer compatibility feedback, finish mandatory trademark/GLB/YouTube/60 fps cleanup, and ship the **Email 6-Digit OTP + US-only Stripe billing core** early so Week 3 stays focused purely on Pro training value.*

### Real-Trainer Compatibility & Mandatory Pre-Launch Cleanup
- [ ] **`VT-05` `[HUMAN]` Real-Trainer & HRM Compatibility Hardening *(Beta #1 Priority)*:** Triage and fix any BLE FTMS/CPS/HRM pairing, resistance scaling, cadence, dry-strap/watch HR broadcast, or ERG issues reported from the 10-rider alpha & `trainer_reports` (covering Polar, Garmin, Wahoo TICKR, Coospo & optical armbands alongside Wahoo/Tacx/Elite/Saris/JetBlack trainers).
- [ ] **`VT-06` `[AGENT]` Beta 2-Route Roster (Grimsel Pass Hilly + Coastal Flat; Disable Kyoto):** Bake 1 real-world flat coastal road (`0–1.5%` grade, e.g. Monterey Bay / Pacific Coast Flat) reusing the existing `'coastal'` ocean theme (`scripts/bake-real-terrain.mjs`, `src/data/realRoadData.ts`, `src/data/presets.ts`) with clean flat sprint segment(s), and remove/disable `kyoto-bamboo` from `BUILT_IN_ROUTES` so Beta & Free Forever ship cleanly with **1 Hilly + 1 Flat** route.
- [x] **`VT-07` `[AGENT]` Scrub Remaining Trademarks & Remove User `.GLB` Upload:** Rename `ENVE SES 4.5 Pro` (`src/data/garageCatalog.ts:45-47`), `Velo S-Aero SL8`, and hidden Fit-tab strings (`Canyon PPS · Colnago Y1Rs · Tarmac SL8` in `GarageModal.tsx:913-918` & `bikeFitSizing.ts:78-158`) to clean original names; remove user custom `.GLB` upload UI from **both** `GarageModal.tsx` and `RouteVideoModal.tsx` (keep `glbCharacterLoader` for first-party avatars); hide the `RoboPacer` toggle pill in `RouteVideoModal.tsx:180-196` (HoloReplay only). *(merged)*
- [x] **`VT-08` `[AGENT]` YouTube Top-Bar & Mid-Recording Safeguards:** Ensure `.top-bar` (`src/styles/cockpit.css:3-15`) does not obstruct YouTube's top title/Share controls in YouTube mode, and auto-stop `useRideVideoRecorder` if the user switches from 3D → YouTube mid-recording. *(merged)*
- [ ] **`VT-09` `[AGENT]` Lightweight 60 fps Performance Pass:** Decouple world `sun` shadow resolution (512–1024px / optional half-rate update) from crisp `riderShadowSun` and add automatic FPS-aware dynamic DPR scaling (`2.0 → 1.25` when `<50 fps`).
- [ ] **`VT-10` `[HUMAN]` Verified \$10 Bluetooth Handlebar-Remote Guide:** Validate and document a cheap Bluetooth media/page-turner handlebar remote mapped to VeloTorq's existing virtual-shift keys so cyclists can shift mid-effort without touching a sweaty laptop keyboard.
- [ ] **`VT-11` `[AGENT]` Live BLE Diagnostics Drawer & General Report Issue / Feedback Modal:**
  - Expose rich live FTMS control telemetry from `trainerBluetooth.ts` (`simFallbackActive` `0x11` vs `0x04`, `routeGradePct` → `effectiveGradePct` / `lastSentGrade` / `lastSentPower` / `Crr` / `Cw`, `supportedResistanceRange` `0x2AD6`, raw `resistanceLevel` from `0x2AD2` Bit 5, packet rate `Hz`, and a rolling last-10 `0x80` Control Point command/response log) inside a **collapsed-by-default `"Live BLE Diagnostics"` drawer** in `TrainerModal.tsx` (also scrub stale *"video speed sync"* copy at `TrainerModal.tsx:153`).
  - Expand `ReportTrainerIssueModal.tsx` into a general **"Report Issue / Feedback"** modal (categories: Trainer/Bluetooth, 3D World & FPS, Workouts/YouTube/Strava/Export, Billing/Account, Feature Request/Feedback; auto-attach the enriched BLE diagnostics + active route, graphics preset & WebGL GPU renderer), and add 1-click report links inside the `/app` `ErrorBoundary` crash fallback and `/` Landing Page footer.
- [ ] **`VT-47` `[AGENT]` Security Headers (`public/_headers` + Worker CSP), `/strava/*` Rate Limit & Privacy Policy Alignment:**
  - Add **`public/_headers`** (required because Cloudflare Workers Static Assets serves `/`, `/app`, `/privacy`, `/terms` directly without running `index.js`) **and** Worker API response headers: `Content-Security-Policy` (allowing only `'self'`, YouTube IFrame/API, Stripe, Cloudflare Turnstile, Sentry, and `wasm-unsafe-eval`/`blob:` for Draco/WebGL/video), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Strict-Transport-Security` (HSTS).
  - Add per-IP sliding-window rate limiting (e.g., `15 req / 10 min`) to `/strava/exchange`, `/strava/refresh`, and `/strava/deauthorize` in `workers/strava-oauth/src/index.js` (protecting Strava API quota), and raise `WAITLIST_COOLDOWN_MS` from 10 min → 24h (protecting `velotorq.com` Resend reputation).
  - Privacy minimization & policy sync (`src/pages/LegalPages.tsx`, `index.js`): stop storing `user_agent` on `waitlist` (or disclose `ble_supported`/`referrer`), add Cloudflare (Hosting, D1 & Turnstile) disclosure to `/privacy`, and verify WebGL/GLB, YouTube playback, and Turnstile load cleanly under the new CSP.

### Lightweight Accounts (`Email 6-Digit OTP`), US-Only Stripe Billing & Pro Gating
- [ ] **`VT-12` `[AGENT]` Email 6-Digit OTP Auth (`user_id`, Guest-First Free):** Keep Free riding **100% guest-first** (zero login wall on `/app`). Implement `POST /billing/recover` & `POST /billing/verify-code` (Cloudflare Turnstile + per-IP & per-email rate limits, `crypto.getRandomValues` 6-digit OTP stored as SHA-256/HMAC hash only and compared via `crypto.subtle.timingSafeEqual`, 5-attempt lockout, 10-min TTL, single-use burn, generic `200 OK` with zero email enumeration) resolving to canonical `users.id` and setting a signed HMAC-SHA256 **`HttpOnly; Secure; SameSite=Lax` session cookie** (`user_id`/`kid`/`dev`/`ver`, unreadable by JS). Require sign-in **before** `POST /billing/checkout` (zero orphan Stripe sessions).
- [ ] **`VT-13` `[AGENT]` Hardened Worker Billing API (US-Only Stripe Checkout):** Update Worker router & CORS (`GET/POST/PUT/DELETE` + credentials/cookie support + raw `request.text()` body for `Stripe-Signature`), enforce **100% parameterized D1 `.bind(...)` queries** and **zero IDOR** (always resolve `stripe_customer_id` server-side from the authenticated `user_id` session cookie — never trust client-supplied `customer_id`/`email`), and implement:
  - `POST /billing/checkout` (US-only Stripe Checkout tied to authenticated `user_id` for **\$4.99/mo Monthly**, **\$49/yr Annual**, & **\$79 Founding Pass** — enforces free Cloudflare `request.cf?.country === 'US'` gate, `payment_method_types: ['card', 'link']`, `billing_address_collection: 'required'`, and **pre-checkout 50-pass cap check**)
  - `POST /billing/webhook` (`crypto.subtle.timingSafeEqual` `Stripe-Signature` check over raw body + 5-min timestamp replay window, atomic `env.DB.batch` with `webhook_events` `event.id` idempotency, webhook `5xx` alerting; handles `checkout.session.completed` [auto-refund + cancel if VPN user paid with non-US `card.country`, auto-canceling monthly/annual sub on Founding upgrade + atomic Founding 50-cap with automatic overflow refund], `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` [Cancel-at-Period-End + 1-click Resume], `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`)
  - `POST /billing/activate` (single-use `?session_id=` with direct Stripe `GET /v1/checkout/sessions/{id}` race-condition fallback, strips query param via `history.replaceState`, refreshes signed `HttpOnly` Pro session cookie + returns non-sensitive entitlement status)
  - `POST /billing/trial/start` (requires signed-in `user_id` via Email OTP; records `trial_ends_at` in D1 `trials` table using configurable `TRIAL_DAYS` env var — **14 days** standard, **30 days** if Strava review is pending on Jan 31)
  - `POST /billing/portal` (resolves `stripe_customer_id` strictly from authenticated D1 `user_id`; returns short-lived Stripe Billing Portal session for Cancel-at-Period-End / Resume / Update Card)
  - Gate `/strava/exchange` & `/strava/refresh` behind verified Pro `user_id` session cookie once Stage 2 paid launch is live *(with manual `.FIT` always Free)*.
- [ ] **`VT-14` `[AGENT]` Client Auth, Entitlements, Grandfathering & Upgrade UI:** Add `src/config/entitlements.ts`, `src/hooks/useEntitlement.ts` (`credentials: 'include'` backed by `HttpOnly` session cookie + 7–14d non-sensitive offline display cache, safe `?session_id=` handling alongside `useStravaSync`, visible *"Signed in as … · VeloTorq Pro"* in Settings, keeping existing beta riders' already-saved IndexedDB `.GPX` routes grandfathered/rideable while gating new `.GPX` imports, the new `RouteVideoModal` local `MP4`/`MOV` video picker, and 15s clips to Pro), and `UpgradeModal.tsx` + clean `PRO` previews across modals.

---

## Week 3 (Jan 15–21) — Stage 2 Pro Value Core & Launch Sync

*Goal: Deliver undeniable Pro training utility (**Slim Watch & Train HUD, NP/IF/TSS, `.zwo` import, FTP Test + 30–90m workouts, local video picker**) and sync all Free/Pro copy before Week 4 QA & Jan 28–31 winter launch.*

### Watch & Train Core, Analytics & Workouts
- [ ] **`VT-15` `[AGENT]` Minimal "Watch & Train" Workout Bar *(Pro Headline Feature)*:** Build a slim, transparent bottom workout bar (~64 px) that auto-hides unrelated 3D-route widgets (`Ghost Pacer`, `Flow Streak`, `RouteMapOverlay`, `ElevationStrip`) when watching YouTube, rendering a **live interval timeline + scrolling actual-power trace + next-block preview** with countdowns (never covering YouTube controls/ads).
- [ ] **`VT-16` `[AGENT]` Core Training Load Metrics (`NP` / `IF` / `TSS` / `W/kg`):** Compute and display **30s Normalized Power (NP)**, **Intensity Factor (IF)**, **TSS**, **Variability Index (VI)**, **W/kg**, **3s smoothed live power**, and **Time-in-Zone** bars (fixing `kcal` formula accuracy in `sampleNormalizer.ts` and exporting session metrics to `.FIT`).
- [ ] **`VT-17` `[AGENT]` Workout Playback Controls:** Add Skip Block, keyboard shortcuts for `workoutBiasPct`, and keep workout progress visible/advancing when temporarily toggling SIM mode mid-workout *(stretch if time allows: Previous/Restart Block & Extend Warmup/Cooldown)*.
- [ ] **`VT-18` `[AGENT]` Declarative Workout Schema & `.zwo` Importer:** Upgrade `WorkoutBlock` (`src/types/ride.ts`, `src/services/workoutEngine.ts`) to support steady blocks, ramps, repeat intervals, free-ride (auto-SIM) blocks, cadence targets, and timed coaching text events (strictly plain-text escaped, zero `dangerouslySetInnerHTML`); add **`.zwo` (Zwift XML)** importer *(defer `.erg`/`.mrc` to Feb `v1.1+`)*.
- [ ] **`VT-19` `[AGENT]` FTP Test & Expanded Built-In Catalog:** Ship **Ramp Test & 20-min FTP Test** (with auto-FTP calculation & save prompt) plus **6–8 built-in 30/45/60/90-min structured workouts** (3–4 Free starter workouts + FTP Test; full library Pro).
- [ ] **`VT-20` `[AGENT]` Custom `.GPX` Note, Legal & Landing Page Copy Sync:** Local `MP4`/`MOV`/`WebM` video file picker is already re-wired in `src/components/Modals/RouteVideoModal.tsx`; clarify custom `.GPX` is elevation/grade only in the UI, update `/privacy` & `/terms` (`LegalPages.tsx`) for Stage 2 accounts/`HttpOnly` cookies + `Grimsel Pass & Coastal Flat` Free Forever, and sync `LandingPage.tsx` Free vs. Pro copy honestly (**Grimsel Pass + Coastal Flat Free Forever**; Pro leads with Slim Watch & Train HUD, `.zwo`/workouts, NP/IF/TSS, Strava, 15s clips, local video/new `.GPX`, and Pro Garage, with Pro curated 3D route drops starting in Feb `v1.1+`).

---

## Stage 3 (`v1.1+`) — Feb–Mar Retention Drops & Pro Depth *(Post-Launch)*

*Goal: Compound retention and justify future price step-up (\$6.99–\$7.99/mo) with **Google OAuth + retention crons**, **cycling-specific physics differentiators**, **lightweight world/route/apparel drops**, expanded Watch & Train media, 5 Rider Styles + Bio-Scan biomechanics, and cross-device personal PB sync.*

### Auth, Retention Automation & Workout Ecosystem *(Early Feb Priority)*
- [ ] **`VT-21` `[AGENT]` Sign in with Google OAuth:** Implement `/auth/google/start` & `/auth/google/callback` (OIDC Auth Code + PKCE, requiring `email_verified: true`) resolving seamlessly to the same `users.email` (`user_id`) created by Email OTP.
- [ ] **`VT-22` `[AGENT]` Daily Trial & Seasonal Win-Back Cron:** Add a single Cloudflare Workers scheduled daily cron reading `trial_ends_at` / `paused_at` in D1 to send Day-11 / Day-14 trial expiry reminders (ship by Feb 7) and autumn pause win-back emails via Resend.
- [ ] **`VT-23` `[AGENT]` `.erg` & `.mrc` Workout Importers:** Extend the `.zwo` parser to support `.erg` and `.mrc` files.
- [x] **`VT-24` `[AGENT]` Cleanup & Bundle Diet:** Restructure `public/models/` & `assets/blender/` into `cyclist/`, `bike/`, `wheels/`, `apparel/` (`male-cyclist.glb`, `female-cyclist.glb`), fully remove dead `RoboPacer` code, implement incremental ring-buffer slot updates (`ThreeRoadStage.tsx`), and trim `/app` initial load (`ez-tree.es` 3.8 MB). *(merged)*

### Cycling-Specific Physics Differentiation *(Pure TS, Zero GPU Bloat)*
- [ ] **`VT-25` `[AGENT]` Customizable Real Outdoor Drivetrains:** Let riders select authentic outdoor gearing (`50/34`, `52/36`, `53/39` chainrings × `11–30`, `11–34` cassettes) in Garage/Settings rather than fixed arcade gear steps.
- [ ] **`VT-26` `[AGENT]` Authentic Hairpin Cornering & Inertia Feel:** Add realistic corner-radius speed deceleration on alpine hairpins (e.g., Grimsel Pass switchbacks) and smooth flywheel inertia across sharp gradient transitions.
- [ ] **`VT-27` `[AGENT]` Optional Wind & Aero Realism:** Add toggleable headwind/crosswind modeling and refined posture-dependent CdA / honest non-sticky drafting physics.

### Lightweight Stylized World Polish & Monthly Route / Apparel Drops *(Grimsel First)*
- [ ] **`VT-28` `[AGENT]` Photographic Sky, Cloud Shadows & Atmospheric Depth:** Upgrade `createSkyDome` (`src/engine3d/world/worldMeshes.ts`) to compressed 2K panoramic WebP skies (or baked/scrolling cloud layer) + matching horizon haze band, cool sky-blue hemisphere shadow fill with warmer sun key / ACES Filmic contrast, exponential fog matched to lower sky horizon, **scrolling valley cloud shadows**, and **distant mountain horizon rock/snow breakup + cool blue aerial perspective** in `buildMountainHorizon`.
- [ ] **`VT-29` `[AGENT]` Water Shading Realism (Anti-Moiré, Fresnel & Wet Shore):** In `buildCurvedLakeWaterRibbon` / `buildCorridorWaterSurfaceMesh` (`src/engine3d/world/terrainEngine.ts`), switch to dual-scale scrolling normal maps with mipmaps + anisotropy, add cheap analytic Fresnel sky-horizon reflection, and darken a damp shoreline terrain band (`~1.5 m` above water level).
- [ ] **`VT-30` `[AGENT]` Compact PBR Surface Textures:** Upgrade road/terrain fills with compact tileable CC0 PBR textures (albedo + normal + roughness WebP/KTX2 for weathered alpine tarmac, fractured cliff rock, pine soil) layered with `applyTerrainAntiTilingShader`, slope-based blending, and feathered gravel road edges.
- [ ] **`VT-31` `[AGENT]` Instanced Trees + Baked Far-Hillside Billboards:** Convert near-road `ez-tree` props (`src/engine3d/world/ezTreeFactory.ts`, `ThreeRoadStage.tsx`) to `THREE.InstancedMesh` with per-instance foliage tint variation and pre-bake tree impostor billboards for 70–350 m hillsides (~2 draw calls).
- [ ] **`VT-32` `[AGENT]` Low-Poly Hero Landmarks, Roadside Micro-Clutter & Grounding AO:** Add theme-authentic instanced landmarks with baked vertex-color base AO (alpine snow-poles, granite guard stones, stone retaining walls/galleries, km markers/trail signs) and roadside scree pebbles/wildflowers + monthly Pro apparel/bike/route drops.

### Extended "Watch & Train" & Summary Charts
- [ ] **`VT-33` `[AGENT]` Web Audio Workout & Ride Cues:** Add toggleable Web Audio cues (independent of YouTube mute): 3-2-1 interval countdown ticks, transition chimes, virtual-shift click, and PR chimes.
- [ ] **`VT-34` `[AGENT]` Advanced YouTube Cockpit Controls & Playlists:** Add IFrame API `seekTo` (`±15s`/`±60s`), scrub bar, `&t=` start-time parsing, muted-autoplay recovery prompt, **YouTube playlist (`&list=`) & multi-video queue support**, and saved favorite channels/recent URLs for 60–90m workouts.
- [ ] **`VT-35` `[AGENT]` Interactive Post-Ride Summary Charts:** Upgrade `SettingsSummaryModal.tsx` with interactive **Power/HR/Cadence/Elevation time-series chart**, **Peak Power Curve (MMP)**, and **per-interval compliance table**.
- [ ] **`VT-36` `[HUMAN]` Additional Cloud Sync Evaluation:** Evaluate optional Intervals.icu API key and Garmin Connect sync.
- [ ] **`VT-37` `[AGENT]` Combined Signature Mode (Split / PiP):** Add optional **75/25 Split-View / floating PiP** pairing YouTube playback alongside the live 3D Biomechanics Avatar + Bio-Scan Muscle Heatmap + slim interval bar.

### Full 5-Style Roster, Parameterized Bike-Fit & Live "Bio-Scan"
- [ ] **`VT-38` `[AGENT]` Expand Polished Rider Styles (2 → 5):** Complete the remaining 3 Pro archetypes in `src/data/riderStyles.ts` (clean original names & custom SVGs only):
  3. **Pure Climber** *(Ref: Jonas Vingegaard)*
  4. **Pure Sprinter** *(Ref: Jasper Philipsen)*
  5. **Puncheur & Descender** *(Ref: Tom Pidcock)*
- [ ] **`VT-39` `[AGENT]` Parameterized Bike-Fit Controls:** Expose rider anthropometry & bike-fit (height, inseam, torso/arm ratio, saddle height & setback, crank length `165–175 mm`, bar stack/reach, cleat fore-aft) in `GarageModal.tsx`.
- [ ] **`VT-40` `[AGENT]` Torque- & Cadence-Aware Kinematics:** Upgrade biomechanics with 3D knee tracking (Q-factor / varus-valgus), pelvic rock when over-extended, dead-spot ankling lag at low cadence, and subtle fatigue posture drift.
- [ ] **`VT-41` `[AGENT]` BLE Cycling Dynamics Telemetry:** Parse extended fields in `parseCyclingPowerMeasurement` (`src/services/ftmsProtocol.ts`: L/R Pedal Power Balance, Accumulated Torque, Extreme Force/Torque Angles, Dead-Spot Angles) plus a realistic physics-modeled fallback for single-sided trainers & Desk Simulator.
- [ ] **`VT-42` `[AGENT]` Live "Bio-Scan" Visualization:** Add toggleable **EMG-style muscle-activation heatmap** shader overlay (quads, hamstrings, glutes, calves, core/arms), compact **360° Polar Power-Phase & Joint-Angle HUD**, and dedicated sagittal `biomech` camera preset in `src/engine3d/world/cameraController.ts`.

### 2-Device Cap & Cross-Device PB / Profile Sync
- [ ] **`VT-43` `[AGENT]` 2-Device Active Cap:** Enforce configurable 2-device limit (`active_devices` table, `device_swap_token` for self-serve replacement, `POST /billing/refresh` & `DELETE /billing/devices/:deviceId`).
- [ ] **`VT-44` `[AGENT]` Local Segment PB History (`rideDb.ts` v2):** Upgrade `src/core/storage/rideDb.ts` (`DB_VERSION = 2`) with `segmentEfforts` store (`elapsedSec`, `avgWatts`, `avgWkg`, `avgHrBpm`, `avgCadenceRpm`, compact `ghostSplits` on PR rows), JSON backup/import inclusion, and legacy `velovista.bests.v1` migration.
- [ ] **`VT-45` `[AGENT]` Personal Segment Benchmark Tiers:** Add static **Gold / Silver / Bronze W/kg benchmark tiers** per curated segment and a subtle post-ride Segment summary teaser for Free users (zero mid-ride popups on Free).
- [ ] **`VT-46` `[AGENT]` D1 Cloud Profile & PB Sync:** Implement Pro endpoints: `GET/PUT /sync/profile` (`profile_json` ≤16 KB: FTP, weight, units, bike-fit, RiderStyleProfile, Garage loadout), `POST/GET /sync/efforts`, and `DELETE /sync/data` (GDPR erasure).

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
| 2027-01-01 | Cleanup (`VT-07`/`VT-08`/`VT-24`), Route UI & Quick Tour | Completed trademark/GLB/RoboPacer cleanup, YouTube top-bar & recorder guards, model folder reorg, incremental ring buffers, and `ez-tree` slimming; shipped 2-page Route & Playback modal with draft `Cancel`/`OK` & live 4K YouTube presets, disabled 3D-only controls in video mode, added 6-step Guided Quick Tour with Weight & FTP step and enlarged toggle buttons, and fixed modal shortcut/`Escape` isolation (`20/20` suites, `206/206` tests). |
| 2027-01-01 | Female 3D Cyclist Overhaul & Foot/Shoe Calibration | Rebuilt `165 cm` female `.blend`/`.glb` cyclist (head/face textures, honey-blonde ponytail, neck/shoulders, race-jersey chest drape, hip-to-shoulder balance, 30-bone finger alignment) & procedural head/hair, updated Size `XS` female bike-fit defaults + proportional cleat-to-ankle lever, and calibrated EU 43 male / EU 38 female foot & road-shoe lengths (`20/20` suites, `212/212` tests). |
| 2027-01-02 | Stand/Sprint Whip Sync & Arm Taper Calibration | Phase-locked standing & sprint bike whip opposite the BDC downstroke foot with counter-phased spine/torso/clavicle motion (`r < -0.95`), calibrated male (`29.1 / 25.7 cm`) & female (`26.2 / 23.1 cm`, `1.000×` leg-sum scale) joint-center arm lengths, and refined `C¹` elbow-to-forearm cross-section tapers across `.blend`/`.glb` assets with GLB regression guards (`20/20` suites, `213/213` tests). |
