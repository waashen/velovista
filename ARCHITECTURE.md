# VeloTorq Architecture

VeloTorq is a browser-first indoor smart-trainer cycling app built with **React 19, TypeScript, Vite, Three.js, and Cloudflare Workers**. It pairs directly with Web Bluetooth FTMS smart trainers (or runs offline in Desk Simulator mode) and drives speed-synced **3D real-DEM scenic worlds**, **local MP4/MOV videos**, or **YouTube workouts/POV rides**.

## Layer Diagram

```mermaid
flowchart TD
    Router["src/RootRouter.tsx (/, /app, /privacy, /terms)"]
    Pages["src/pages/* (LandingPage, LegalPages)"]
    App["src/App.tsx (Lazy-Loaded /app Cockpit Shell)"]
    Cockpit["src/components/Cockpit/* & Modals/* & ErrorBoundary"]
    Hooks["src/hooks/* (State, Loops, PWA & Hardware Lifecycle)"]
    Core["src/core/* (Devices, Dynamics, Session, IndexedDB)"]
    Services["src/services/* (FTMS, Physics, Routes, Workouts, Exporters, Ops, Sentry)"]
    Engine3D["src/engine3d/* (Pure Three.js World & Cyclist Engine)"]
    Worker["workers/strava-oauth/ + migrations/ + wrangler.jsonc (Cloudflare Worker + D1)"]
    Utils["src/utils/* & src/types/* & src/data/*"]

    Router --> Pages
    Router --> App
    Pages --> Services
    App --> Cockpit
    App --> Hooks
    Cockpit --> Services
    Cockpit --> Engine3D
    Hooks --> Core
    Hooks --> Services
    Core --> Services
    Services --> Worker
    Engine3D --> Core
    Engine3D --> Utils
    Services --> Utils
```

## Directory Guide

| Path | Responsibility |
| --- | --- |
| `src/RootRouter.tsx` & `src/pages/` | Dependency-free single-origin router serving lightweight `LandingPage` (`/`), `LegalPages` (`/privacy`, `/terms`), and lazy-loaded `App` (`/app`) with Strava OAuth callback forwarding. |
| `src/App.tsx` | Declarative `/app` cockpit shell composing hooks, stage, cockpit pods, overlays, non-BLE banner, and lazy-loaded modals. |
| `src/core/` | Pure TypeScript domain core: `devices/` (`DeviceSource` interfaces), `dynamics/` (`ikMath`, `riderPose`, `bikeFitSizing` — zero Three.js), `session/` (`RideSession` state machine + `tickClock` Web Worker), and `storage/` (`rideDb.ts` IndexedDB persistence & crash checkpoints). |
| `src/hooks/` | Isolated state & effect slices: persistence (`usePersistedRideData`), Strava OAuth & upload (`useStravaSync`), toasts (`useToast`), media/object-URL & model selection (`useRouteMedia`), resistance/ERG workouts (`useResistanceWorkout`), Web Bluetooth lifecycle (`useTrainerBluetooth`), viewport/audio/camera/Wake Lock (`useViewportControls`), screenshots & MP4 clips (`useRideScreenshots`, `useRideVideoRecorder`), PWA install prompt (`usePwaInstall`), keyboard bindings (`useCockpitShortcuts`), first-time guided tour (`useQuickTour`), and the 10 Hz physics loop (`useRideSimulation`). |
| `src/components/Cockpit/` | `TopHeaderBar`, `WelcomeHeroOverlay`, `QuickTourOverlay`, `SimInlineStrip`, `BottomCockpit`, `BikeComputerCard`, and localhost-only lazy `DevFlythroughBar`. |
| `src/components/Modals/` | Accessible `ModalShell` + `TrainerModal`, `RouteVideoModal`, `WorkoutModal`, `ShortcutsModal`, and lazy-loaded `GarageModal`, `SettingsSummaryModal`, & `ReportTrainerIssueModal`. |
| `src/components/Strava/` | Official-style `ConnectWithStravaButton` SVG and `PoweredByStravaBadge` components. |
| `src/components/` | `VideoStage` (lazy-loads `ThreeRoadStage` inside `ErrorBoundary`, free clickable `1.0×` YouTube embed), `ErrorBoundary`, `TurnstileField`, `RouteMapOverlay`, `ElevationStrip`, `ResistanceDeck`, `GamificationHUD`. |
| `src/engine3d/` | Pure Three.js engine with zero React dependencies: `core/` (`disposeObject3D`, `webGlUtils`), `cyclist/` (procedural + rigged `.glb` `glbCharacterLoader` / `humanoidBoneDriver`, pluggable `frames/` & `wheels/`), `shaders/` (`holoReplayMaterial`), `textures/` (`pbrMicroTextures`, `tireTextures`, `lensEnvTexture`), and `world/` (`terrainEngine`, `worldMeshes`, `ezTreeFactory`, `ezTreeTextures`, `ringBufferSlots`, `regionalFlora`, `themes`, `cameraController`). |
| `src/data/` | Data-driven catalogs & baked real-world tracks: `garageCatalog.ts`, `riderStyles.ts`, `presets.ts`, `realRoadData.ts`, `realTerrainData.ts` (baked DEM terrain + water bodies), and `proPostures/`. |
| `src/services/` | Pure TypeScript domain modules: longitudinal physics (`physicsEngine.ts`), BLE codecs (`ftmsProtocol.ts`), GATT transport (`trainerBluetooth.ts`), virtual drivetrain (`virtualDrivetrain.ts`), Coggan zones (`powerZones.ts`), YouTube URL parsing (`videoSync.ts`), route distance/GPX parsing (`routeEngine.ts`), 2D GPS projection (`routeProjection.ts`), workout stepping (`workoutEngine.ts`), screenshots & WebCodecs MP4 capture (`rideScreenshots.ts`, `rideVideoRecorder.ts`), PWA install capture (`pwaInstallStore.ts`), cockpit Quick Tour state & popover geometry (`quickTour.ts`), waitlist/funnel/trainer-report client (`opsClient.ts`), and zero-dependency Sentry envelope tracker (`sentryClient.ts`). |
| `src/services/exporters/` | Registry-driven activity exporters (`ACTIVITY_EXPORTERS`) sharing `sampleNormalizer.ts`: binary `.FIT` (`sport=2`, `sub_sport=58` VirtualRide), Garmin `.TCX` XML, and direct Strava client (`stravaClient.ts`). |
| `src/styles/` | Layered cockpit CSS cascade imported lazily by `src/App.tsx`: `base` → `primitives` → `stage` → `cockpit` → `overlays` → `modals` → `utilities`. |
| `src/utils/` | Shared pure primitives: `math.ts`, `geo.ts`, `format.ts`, `units.ts` (Metric ↔ Imperial formatting), and `devRouteFlythrough.ts` (localhost-only flythrough guard & helpers). |
| `public/models/` & `assets/blender/` | Structured first-party 3D assets grouped into `cyclist/`, `bike/`, `wheels/`, and `apparel/` (`male-cyclist.glb`, `female-cyclist.glb` + source `.blend` files). |
| `src/__tests__/` | 20 domain Vitest suites (213 tests) covering FTMS/BLE recovery, physics/routes/projection, DEM terrain, exporters & Strava, `RideSession` & IndexedDB/clock recovery, cyclist biomechanics/bike-fit/GLB rigging, Garage trademark/UI hygiene, incremental ring buffers & slim `ez-tree`, video/screenshot capture, Quick Tour gating & positioning, Stage 1A routing/SW/D1/ops/Sentry/rate-limits/Turnstile, and deploy guardrails. |
| `workers/strava-oauth/`, `migrations/` & `wrangler.jsonc` | Single root Cloudflare Worker config (`"app"`) bound to D1 `velotorq-billing`, serving static `dist/` SPA assets, `www`→apex 301 redirect, `/health` (with optional runtime `sentry_dsn` / `turnstile_site_key`), `/strava/*`, `/billing/waitlist`, `/ops/event`, and `/ops/trainer-report` (with IP sliding-window rate limits, D1 Resend cooldown/burst caps, and optional Turnstile Siteverify) on `https://velotorq.com/`. |
| `scripts/` | Build, data, dev & deploy utilities: `bake-real-terrain.mjs`, `bake-ez-tree-textures.mjs` (compact 512×512 lazy WebP tree textures in `src/assets/ez-tree/`), `compress-glb.mjs`, `sw-precache-filter.mjs`, `stop-dev.mjs` (clears lingering local dev servers on `5173`/`4173`/`8787`), and `check-git-clean-pushed.mjs` (enforces clean & pushed Git state before `npm run deploy:cf`). |
| `docs/` | Engineering studies (`PRO_BIOMECHANICS_STUDY.md`, `BIOMECHANICS_METHODOLOGY.md`) and child feature specs (`docs/specs/*.md`) linked from `BACKLOG.md`. |
| `pages-redirect/` | Static redirect page deployed to GitHub Pages pointing legacy visitors to `https://velotorq.com/`. |

## Runtime Loops & Concurrency

1. **10 Hz Physics & Gamification Loop** (`RideSession` + `tickClock` Web Worker + `useRideSimulation.ts`): Steps rider/ghost longitudinal physics, open-GPX out-and-back and closed-loop route distance (`resolveRouteDistance`), drafting slipstream, Flow Streak XP, Sprint/KOM segments, workout targets, and 1 Hz activity samples without background-tab throttling.
2. **60 fps WebGL Render Loop** (`ThreeRoadStage.tsx`): Dead-reckons between 10 Hz snapshots, locks wheel rotation 1:1 to smoothed ground distance (`WHEEL_OUTER_RADIUS_M = 0.339`), renders real-DEM terrain ribbons + regional `ez-tree` flora + dual crisp rider shadows + PMREM outdoor lighting, and suspends rendering when `GarageModal`'s turntable is open (`suspended={activeModal === 'garage'}`).
3. **Serialized BLE GATT Queue** (`trainerBluetooth.ts`): Chains Web Bluetooth writes sequentially with leading-edge rate-limiting and resistance-level fallback so concurrent ERG/SIM commands never collide.

## How to Extend

- **Add a new Bike Frame / Wheelset / Apparel Kit:**
  1. Add an entry to `BIKE_CATALOG`, `WHEELSET_CATALOG`, or `APPAREL_CATALOG` in `src/data/garageCatalog.ts`.
  2. For a new frame geometry, add a builder under `src/engine3d/cyclist/frames/` and register it in `FRAME_BUILDERS` (`src/engine3d/cyclist/frames/index.ts`).
  3. For a new wheel geometry, add a branch in `src/engine3d/cyclist/wheels.ts`.
- **Add a new 3D Scenic Route / World:**
  1. Add road coordinates in `src/data/realRoadData.ts` (and bake DEM terrain via `scripts/bake-real-terrain.mjs` into `src/data/realTerrainData.ts` when using real terrain).
  2. Register the route in `BUILT_IN_ROUTES` (`src/data/presets.ts`), and if adding a new `ScenicTheme`, register palette/curves in `THEME_VISUALS` (`src/engine3d/world/themes.ts`) and flora/props in `src/engine3d/world/`.
- **Add a new Activity Exporter (e.g. `.GPX` or Intervals.icu):**
  1. Create `src/services/exporters/<name>Exporter.ts` consuming `normalizeRideExportInput`.
  2. Register a descriptor in `ACTIVITY_EXPORTERS` (`src/services/exporters/index.ts`) — `SettingsSummaryModal` renders it automatically in both Summary and History tabs.
- **Add a new Feature Spec:**
  1. Add a concise checkbox item in `BACKLOG.md`.
  2. For multi-file or architectural tasks, create a child spec under `docs/specs/<feature>.md` and link it from `BACKLOG.md`.
