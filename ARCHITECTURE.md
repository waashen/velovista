# VeloTorq Architecture

VeloTorq is a browser-first indoor smart-trainer cycling app built with **React 19, TypeScript, Vite, Three.js, and Cloudflare Workers**. It pairs directly with Web Bluetooth FTMS smart trainers (or runs offline in Desk Simulator mode) and drives speed-synced **3D real-DEM scenic worlds**, **local MP4/MOV videos**, or **YouTube workouts/POV rides**.

## Layer Diagram

```mermaid
flowchart TD
    App["src/App.tsx (Composition Shell)"]
    Cockpit["src/components/Cockpit/* & Modals/*"]
    Hooks["src/hooks/* (State, Loops & Hardware Lifecycle)"]
    Core["src/core/* (Devices, Dynamics, Session, IndexedDB)"]
    Services["src/services/* (FTMS, Physics, Routes, Workouts, Exporters)"]
    Engine3D["src/engine3d/* (Pure Three.js World & Cyclist Engine)"]
    Worker["workers/strava-oauth/ + wrangler.jsonc (Cloudflare Worker API)"]
    Utils["src/utils/* & src/types/* & src/data/*"]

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
| `src/App.tsx` | Declarative root shell composing hooks, stage, cockpit pods, overlays, and lazy-loaded modals. |
| `src/core/` | Pure TypeScript domain core: `devices/` (`DeviceSource` interfaces), `dynamics/` (`ikMath`, `riderPose`, `bikeFitSizing` — zero Three.js), `session/` (`RideSession` state machine + `tickClock` Web Worker), and `storage/` (`rideDb.ts` IndexedDB persistence & crash checkpoints). |
| `src/hooks/` | Isolated state & effect slices: persistence (`usePersistedRideData`), Strava OAuth & upload (`useStravaSync`), toasts (`useToast`), media/object-URL & model selection (`useRouteMedia`), resistance/ERG workouts (`useResistanceWorkout`), Web Bluetooth lifecycle (`useTrainerBluetooth`), viewport/audio/camera/Wake Lock (`useViewportControls`), screenshots & MP4 clips (`useRideScreenshots`, `useRideVideoRecorder`), keyboard bindings (`useCockpitShortcuts`), and the 10 Hz physics loop (`useRideSimulation`). |
| `src/components/Cockpit/` | `TopHeaderBar`, `WelcomeHeroOverlay`, `SimInlineStrip`, `BottomCockpit`, `BikeComputerCard`. |
| `src/components/Modals/` | Accessible `ModalShell` + `TrainerModal`, `RouteVideoModal`, `WorkoutModal`, `ShortcutsModal`, and lazy-loaded `GarageModal` & `SettingsSummaryModal`. |
| `src/components/` | `VideoStage` (lazy-loads `ThreeRoadStage`), `RouteMapOverlay`, `ElevationStrip`, `ResistanceDeck`, `GamificationHUD`. |
| `src/engine3d/` | Pure Three.js engine with zero React dependencies: `core/` (`disposeObject3D`, `webGlUtils`), `cyclist/` (procedural + rigged `.glb` `glbCharacterLoader` / `humanoidBoneDriver`, pluggable `frames/` & `wheels/`), `kinematics/` (`ikSolver`), `shaders/` (`holoReplayMaterial`), `textures/` (`pbrMicroTextures`, `tireTextures`, `lensEnvTexture`), and `world/` (`terrainEngine`, `worldMeshes`, `ezTreeFactory`, `regionalFlora`, `themes`, `cameraController`). |
| `src/data/` | Data-driven catalogs & baked real-world tracks: `garageCatalog.ts`, `riderStyles.ts`, `presets.ts`, `realRoadData.ts`, `realTerrainData.ts` (baked DEM terrain + water bodies), and `proPostures/`. |
| `src/services/` | Pure TypeScript domain modules: longitudinal physics (`physicsEngine.ts`), BLE codecs (`ftmsProtocol.ts`), GATT transport (`trainerBluetooth.ts`), virtual drivetrain (`virtualDrivetrain.ts`), Coggan zones (`powerZones.ts`), video sync (`videoSync.ts`), route distance/GPX parsing (`routeEngine.ts`), 2D GPS projection (`routeProjection.ts`), workout stepping (`workoutEngine.ts`), screenshots & WebCodecs MP4 capture (`rideScreenshots.ts`, `rideVideoRecorder.ts`). |
| `src/services/exporters/` | Registry-driven activity exporters (`ACTIVITY_EXPORTERS`) sharing `sampleNormalizer.ts`: binary `.FIT` (`sport=2`, `sub_sport=58` VirtualRide), Garmin `.TCX` XML, and direct Strava client (`stravaClient.ts`). |
| `src/styles/` | Layered CSS cascade imported by `index.css`: `base` → `primitives` → `stage` → `cockpit` → `overlays` → `modals` → `utilities`. |
| `src/utils/` | Shared pure primitives: `math.ts`, `geo.ts`, `format.ts`, `units.ts` (Metric ↔ Imperial formatting). |
| `src/__tests__/` | 17 domain Vitest suites covering FTMS/BLE recovery, physics/routes/projection, DEM terrain, exporters & Strava, `RideSession` & IndexedDB/clock recovery, cyclist biomechanics/bike-fit/GLB rigging, video/screenshot capture, and deploy guardrails. |
| `workers/strava-oauth/` & `wrangler.jsonc` | Production Cloudflare Worker serving static `dist/` SPA assets plus `/health` and `/strava/*` OAuth token exchange/refresh/deauthorize endpoints on `https://velotorq.com/`. |
| `scripts/` | Build, data, dev & deploy utilities: `bake-real-terrain.mjs`, `compress-glb.mjs`, `stop-dev.mjs` (clears lingering local dev servers on `5173`/`4173`/`8787`), and `check-git-clean-pushed.mjs` (enforces clean & pushed Git state before `npm run deploy:cf`). |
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
