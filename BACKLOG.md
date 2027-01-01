# VeloTorq Engineering Backlog & Roadmap

**Current Baseline:** `v1.2.0` · **Tests:** 17/17 suites, 168/168 passing · **Live App:** https://velotorq.com/  
**Companion Doc:** Business strategy, pricing, and founder launch orchestration live in `velotorq_monetization_plan.md`.

## Product Vision & Signature Highlights

VeloVista (soon **VeloTorq**) is a focused solo indoor smart-trainer platform built around two differentiators that major platforms do not combine:

1. **YouTube During Structured Workouts ("Watch & Train")** — Run full ERG/SIM structured workouts over embed-enabled YouTube videos (race replays, scenic 4K POV, podcasts, films) with minimal unobtrusive HUD, live interval power trace, audio cues, and smooth playback controls.
2. **Enhanced Biomechanics + Realistic 3D Avatars** — Pair high-fidelity rigged `.glb` (`SkinnedMesh`) avatars with real-time cycling biomechanics (IK, bike-fit parameterization, torque-coupled kinematics, BLE Cycling Dynamics, and optional EMG-style muscle-activation visualization).
   - **Combined Signature Mode:** Optional 75/25 Split or floating PiP pairing YouTube playback alongside the live 3D Biomechanics Avatar + Muscle Heatmap + slim interval bar.

### Engineering Guardrails *(Enforce in Every Release)*
- **Lightweight & Fast (<10s / 60 fps):** Keep strict bundle/asset budgets, lazy-load heavy 3D/modal chunks, and maintain smooth 60 fps on older pain-cave laptops and integrated GPUs.
- **Local-First & Offline-Safe:** Persist rides, checkpoints, and PBs locally in IndexedDB; rides must never break when Wi-Fi drops.
- **Hardware-Agnostic Physics Core:** Standard Web Bluetooth FTMS/CPS/HRM + native 24-speed virtual shifting (zero proprietary shifting hardware) and fair, realistic physics.
- **Curated First-Party Content Only:** Keep Garage 100% first-party curated (no user `.glb` upload; clean original names without third-party bike/pro trademarks).
- **Clean Data Ownership:** Always preserve manual `.FIT`/`.TCX` export and JSON backups.

### Explicit Non-Goals
- MMO multiplayer servers, live peloton chat, or global mass-start racing infrastructure.
- Massive open-world fantasy maps or multi-gigabyte native installers.
- User-uploaded custom `.glb` rider/bike imports.

---

## Release Cutline *(What’s Next — Maps Backlog to Launch Stages)*

| Release Stage | Engineering Scope |
| --- | --- |
| **Now — Stage 1: Soft Free Beta** | Polish flagship **Grimsel Pass (`alpine`)** realism & 60 fps performance + localhost Spectator Mode; polish **2 starter Rider Style archetypes** (clean original names); rebrand to `velotorq.com` + legal pages + Strava code compliance fixes; lightweight **`/` landing page** (mobile-to-laptop email capture + OG tags) + `ErrorBoundary`; remove user `.glb` upload (both modals) & scrub Garage trademarks; fix SW registration; add basic funnel analytics, Sentry & "Report Trainer Issue" button. |
| **Next — Stage 2: Public Paid Launch** | Polish additional curated routes; expand polished Rider Style archetypes from **2 → 5**; fix ERG manual-offset overwrite bug; ship **FTP Test**, expanded 30–90 min workouts, `.zwo`/`.mrc` import, **"Interact with YouTube"** ad-skip toggle & local `MP4`/`MOV` picker; ship **Stripe + Cloudflare D1** billing, 14-day trial & Pro gating (with Cancel-at-Period-End + 1-click Resume, Founding refunds/cap, 6-digit email recovery). |
| **Later — v1.1+ Post-Launch** | Full Phase 3 Watch & Train playlists + NP/IF/TSS analytics + Intervals.icu sync; Phase 2 Bio-Scan Muscle Heatmap + BLE Cycling Dynamics + un-hiding Bike-Fit tab; 2-device active cap + D1 cloud PB/profile sync (`rideDb.ts` v2 `segmentEfforts` + `ghostSplits`) + static W/kg Segment benchmark tiers. |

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
| **1. Devices** | Web Bluetooth FTMS/CPS/HRM/CSC adapters and the virtual Desk Simulator behind one `DeviceSource` interface. |
| **1b. Ride Session & Activity** | Pure TS orchestrator owning ride lifecycle (`idle → active → paused → finished`), monotonic clock, 1 Hz recording, crash checkpoints, exporters (`.FIT` VirtualRide, `.TCX`), and direct **Strava** upload. |
| **2. Stage Views / Rendering** | Independent views consuming `RideFrame` snapshots: Three.js `RigAdapter` + `Skin` (`SkinnedMesh`/procedural), 2D GPS map, and YouTube/MP4 video stage. |
| **3. Sports Dynamics** | Pure TS math (zero Three.js): longitudinal bike physics + biomechanics solver emitting an abstract `RiderPose` (joint angles, IK targets, cleat ankling, bike sway, muscle contraction `0..1`, breathing). |
| **4. Workouts** | Declarative JSON schema (`.zwo`/`.erg`/`.mrc` compatible), parser/importer, interval scheduler, ramp/free-ride logic, and training load math (NP/IF/TSS). |
| **5. Content** | Data-driven bike/wheelset/apparel catalogs (with physical `weightKg` & `cdaDelta`), GPX/route definitions, world themes, and `.glb`/texture assets. |
| **6. UI Cockpit & Profile** | Thin React shell for HUD, Garage showroom, Workout picker, keyboard shortcuts, user settings (FTP, weight, bike-fit, units), and IndexedDB persistence. |

---

## Phase Status Summary

| Phase | Focus | Status |
| --- | --- | --- |
| **Baseline (`v1.1.0`)** | Prototype foundation, Garage, virtual `.FIT`/`.TCX`, separated procedural anatomy | Done |
| **Phase 1** | Core Trust, Physics Fixes, Metric/Imperial & Domain Architecture | Done (Phase 1A + Phase 1B Strava Integration) |
| **Phase 2** | Enhanced Biomechanics, Realistic Avatars & Lightweight World Polish *(Highlight #2)* | In Progress (Pro study, `RiderPose`, rigged `.glb`, PMREM/PBR, real-DEM terrain done; Grimsel Pass polish next) |
| **Phase 3** | "Watch & Train" YouTube Workouts & Analytics *(Highlight #1)* | Not Started |
| **Phase 4** | VeloTorq Rebrand, Personal Segments / PB Sync & Stripe Entitlements | Not Started |

---

## Baseline (`v1.1.0`) — Shipped

- [x] Web Bluetooth FTMS (`0x1826`), CPS (`0x1818`), and HRM (`0x180D`) parsing with 24-speed virtual shifting and ERG target control (`src/services/ftmsProtocol.ts`, `src/services/trainerBluetooth.ts`).
- [x] Binary `.FIT` (`sport=2`, `sub_sport=58` VirtualRide) and GPS `.TCX` export (`src/services/exporters/`).
- [x] Interactive 3D Garage turntable with 4 bikes (including Colnago Y1Rs WC), 4 wheelsets, 5 apparel kits, and 5-posture switcher (`src/components/Modals/GarageModal.tsx`, `src/data/garageCatalog.ts`).
- [x] Strictly separated procedural `rig.body` vs `rig.apparel`, 3D 2-bone arm/leg IK, cleat ankling, sculpted saddle, dual-BOA road shoes, and GPU relative muscle/breathing morphs (`src/engine3d/cyclist/`).
- [x] Live 2D GPS route minimap overlay (`src/components/RouteMapOverlay.tsx`) and deterministic 3D scenery pooling.
- [x] Basic YouTube + ERG coexistence with `1.0x` playback speed unlink toggle (`src/components/VideoStage.tsx`).
- [x] Modular code structure (`ARCHITECTURE.md`) with 40/40 passing Vitest tests.

---

## Phase 1 — Core Trust, Physics Fixes & Domain Architecture

*Goal: Make every ride rock-solid on real smart trainers, eliminate silent data loss, fix physics disconnects, and put the clean domain boundaries in place before building flagship features.*

### Domain Refactor
- [x] Extract pure TypeScript `RideSession` class out of `src/hooks/useRideSimulation.ts` (decoupling simulation clock, state machine, recording, and ghost/segments from React).
- [x] Define unified `DeviceSource` interface in `Devices` (`src/core/devices/types.ts`) covering BLE trainer, HRM, and simulation parameters.

### Hardware & BLE Trust
- [x] Fix FTMS + CPS dual-service subscription collision so CPS never overwrites direct FTMS cadence (`src/services/trainerBluetooth.ts`).
- [x] Parse FTMS Control Point (`0x2AD9`) `0x80` response indications and read supported power/resistance ranges (`0x2AD6`, `0x2AD8`), plus bridged FTMS HR (`0x2AD2` Bit 9).
- [x] Add stale-telemetry dropout watchdog (clear phantom watts/cadence/HR on silent stall) and HR strap auto-reconnect.

### Recording & Persistence Durability
- [x] Remove the 2-hour (`7200` sample) silent cap in `src/core/session/RideSession.ts`.
- [x] Migrate ride history samples and custom GPX routes from `localStorage` to **IndexedDB** (`src/core/storage/rideDb.ts`) with JSON backup/import and per-ride delete (`src/hooks/usePersistedRideData.ts`).
- [x] Drive the simulation clock from a Web Worker (`src/core/session/tickClock.ts`) to prevent background-tab throttling from dropping ride time/distance.
- [x] Add periodic live-ride crash-recovery checkpoints in IndexedDB and a `beforeunload` guard during active rides.
- [x] Add **Screen Wake Lock API** support so laptops/tablets stay awake during rides (`src/hooks/useViewportControls.ts`).

### Ride Flow & Activity Export Accuracy
- [x] Add Finish confirmation menu (`Save Ride / Discard Ride / Resume`), configurable auto-pause on zero cadence/power, and route-switch confirmation mid-ride.
- [x] Emit proper `.FIT` pause/resume timer `event` messages (`total_elapsed_time` vs `total_timer_time`), `device_info`, and `.TCX` multi-`<Track>` splits across pauses (`src/services/exporters/fitExporter.ts`, `tcxExporter.ts`).
- [x] Emit per-interval, completed Sprint/KOM segment, and manual `lap` records in `.FIT` and `.TCX`.

### Units (Metric / Imperial)
- [x] Add **Metric (`km / m / kg`) ↔ Imperial (`mi / ft / lb`)** unit switching (`src/utils/units.ts`, `SettingsSummaryModal.tsx`) across cockpit, HUD, route map, route modal, Garage bike weights, and ride summary/history while keeping physics/exports in SI metric.

### Direct Strava Activity Upload *(Phase 1B — Implemented)*
- [x] Deploy-ready stateless Cloudflare Worker OAuth token-exchange/refresh/deauthorize proxy (`workers/strava-oauth/`) keeping Strava `client_secret` off the static GitHub Pages bundle (`activity:write` scope).
- [x] Implement Strava OAuth2 connect/disconnect, CSRF state validation & automatic token refresh flow in Settings (`src/services/exporters/stravaClient.ts`, `src/hooks/useStravaSync.ts`, `SettingsSummaryModal.tsx`).
- [x] Upload binary VirtualRide `.FIT` files directly to Strava via `POST /api/v3/uploads` (`data_type=fit`, preserving `sport=2` / `sub_sport=58` VirtualRide + custom activity title/description) and poll `GET /api/v3/uploads/{id}` until processed, returning the clickable Strava activity link.
- [x] Support one-click **"Upload to Strava"** (with optional auto-upload toggle on ride save), zero-OAuth manual `.FIT` upload shortcut, and retry/status badges per ride in History (`uploading` / `synced` with `stravaActivityId`).

### ERG & Shifting Responsiveness
- [x] Add ERG "spiral-of-death" cadence safety relief (temporarily relax target when cadence drops below 45 RPM during hard intervals, restoring at ≥60 RPM).
- [x] Switch shifting dispatch to leading-edge immediate + latest-write coalescing (separate ERG and SIM debounce timers).
- [x] Add GPX grade smoothing (`smoothGradePct`) and 50% downhill difficulty scaling in `src/services/virtualDrivetrain.ts`.

### Bike Physics & PWA Readiness
- [x] Fix descent coast-down bug in `src/services/physicsEngine.ts` (integrate gravity/aero/rolling forces instead of linear braking when `powerW < 5 && cadenceRpm < 10`).
- [x] Add numeric `weightKg`, `cdaDelta`, and `crr` to `BikeCatalogItem` / `WheelsetCatalogItem` (`src/data/garageCatalog.ts`, `src/types/ride.ts`) and wire resolved loadout into `stepBikePhysics`.
- [x] Wire posture-dependent CdA (`sprint`, `tuck`, `climb`, `cruise`) and altitude-adjusted air density (`ρ(elev)`) into `stepBikePhysics` and FTMS `encodeSimulationParams`.
- [x] Replace runtime-only `public/sw.js` with build-time Vite asset precaching (`velovistaSwPrecache` in `vite.config.ts`) and offline `index.html` navigation fallback.

---

## Phase 2 — Enhanced Biomechanics & Realistic Avatars *(Highlight #2)*

*Goal: Deliver Zwift/MyWhoosh-grade visual realism paired with bike-fit & Cycling Dynamics insights no mass-market platform exposes cleanly.*

### Pro Cyclist Posture Study & Rider Style Archetypes
- [x] Watch and analyze race/training footage of 7 reference pro cyclists to extract efficient joint mechanics across **ankle (ankling angle & heel drop), knee (extension, tracking & cadence snap), hip/pelvis (pelvic tilt, stability & forward rotation), upper body (spinal flexion, shoulder shrug & head drop), and arms (elbow bend, forearm angle & hand placement)** — documented in [PRO_BIOMECHANICS_STUDY.md](docs/PRO_BIOMECHANICS_STUDY.md):
  1. **Tadej Pogačar** (short-crank high-cadence seated power-climber & explosive attacker)
  2. **Remco Evenepoel** (ultra-aero low-CdA "bullet" posture, flat back, shrugged shoulders, horizontal forearms)
  3. **Isaac del Toro** (fluid punchy GC climber with lively seated-to-standing transitions)
  4. **Paul Seixas** (modern tall/lean GC & TT all-rounder with long-lever smooth tracking)
  5. **Tom Pidcock** (agile puncheur & technical descender with compact tuck & reactive upper body)
  6. **Jasper Philipsen** (pure sprinter with deep drop-bar crouch, low head, aggressive bike throw & high-torque ankling)
  7. **Jonas Vingegaard** (pure mountain GC spinner with quiet upper body, smooth high-RPM cadence & steady climbing form)
- [x] Distill findings into a reusable **`RiderStyleProfile` / Biomechanical Archetype** feature in Sports Dynamics & Garage (`src/data/riderStyles.ts` + `GarageModal.tsx` **Style** tab + live joint-angle readout) so users can select which type of cyclist they are (*Power Climber*, *Aero Bullet*, *Mountain Spinner*, *Pure Sprinter*, *Puncheur & Descender*, *Tall GC All-Rounder*), tuning crank length (`160–172.5 mm`), joint angles, ankling curve, pelvic tilt, torso/arm posture, bike sway, and baseline CdA.
- [ ] **Final 5-Style Roster & Polish Scope (2 Beta → 5 Full):** Trim `src/data/riderStyles.ts` from 6 → **5 distinct styles**, each modeled on one real pro biomechanics reference *(pro names & photos already removed from UI — display clean original style names & custom SVGs only; keep `public/images/pros/` temporarily while polishing the 3D rider postures, then remove from `public/` before public deploy so Vite doesn't bundle them into `dist/`)*:
  1. **Power All-Rounder** *(Ref: Tadej Pogačar)* — **Stage 1 Beta (#1)**
  2. **Aero Bullet** *(Ref: Remco Evenepoel)* — **Stage 1 Beta (#2)**
  3. **Pure Climber** *(Ref: Jonas Vingegaard)* — **Stage 2 / Pro**
  4. **Pure Sprinter** *(Ref: Jasper Philipsen)* — **Stage 2 / Pro**
  5. **Puncheur & Descender** *(Ref: Tom Pidcock)* — **Stage 2 / Pro**

### Pure Biomechanics vs. Pluggable Rendering
- [x] Split pure-TS `RiderPose` (`src/core/dynamics/ikMath.ts`, `src/core/dynamics/riderPose.ts` — Sports Dynamics, zero Three.js) from `createCyclistRig3D.ts` (3D Rendering) so procedural and `.glb` riders share identical kinematics and posture math.
- [x] Implement humanoid bone-retargeting IK (`src/engine3d/cyclist/humanoidBoneDriver.ts`, `glbCharacterLoader.ts`) so loaded rigged `.glb` `SkinnedMesh` avatars pedal smoothly, phase-lock to the crank, and blend postures.

### Realistic `.glb` Avatar & Materials
- [x] Produce and integrate a realistic rigged `.glb` `SkinnedMesh` cyclist (`public/models/velovista-quad-cyclist.glb`) with separated apparel layers and dynamic kit materials.
- [x] Upgrade materials with PBR micro-normal/roughness maps (`src/engine3d/textures/pbrMicroTextures.ts`) and `MeshPhysicalMaterial` cloth sheen.
- [x] Add scene-wide `PMREMGenerator` IBL (`createOutdoorEnvironment` in `src/components/ThreeRoadStage.tsx` and `GarageModal.tsx`).
- [x] Tighten the player directional shadow frustum (`riderShadowSun` + dual crisp shadow shader) and add soft tire/ground contact shadows.
- [x] Bake real-world DEM roadside terrain profiles (`scripts/bake-real-terrain.mjs`, `src/data/realTerrainData.ts`) and regional `ez-tree` flora (`src/engine3d/world/ezTreeFactory.ts`, `regionalFlora.ts`).
- [ ] **Organize 3D Model Assets & Simplify Cyclist Filenames:** Restructure `public/models/` (and matching `assets/blender/`) into clean subfolders — `cyclist/`, `bike/`, `wheels/`, `apparel/` — and rename cyclist models to simple brand-neutral names (`velovista-quad-cyclist.glb` → `cyclist/male-cyclist.glb`, `velotorq-female-cyclist.glb` → `cyclist/female-cyclist.glb`), updating references in `src/hooks/useRouteMedia.ts`, `scripts/compress-glb.mjs`, and tests.

### Lightweight World Realism & GPU/CPU Performance *(60 fps on Pain-Cave Laptops)*
> **v1 Polish Scope:** Focus all v1 visual realism upgrades strictly on **Grimsel Pass — Swiss Alps (`alpine`)** as the flagship showcase route. Keep **Big Sur (`coastal`)** and **Kyoto (`kyoto`)** intact in the app—do **not** delete or modify them for now.

- [ ] **Photographic Sky, Cloud Shadows & Atmospheric Depth:** Upgrade `createSkyDome` (`src/engine3d/world/worldMeshes.ts`) to compressed 2K panoramic WebP skies per theme (or baked/scrolling cloud layer) + matching horizon haze band, cool sky-blue hemisphere shadow fill with warmer sun key / ACES Filmic contrast, exponential fog matched to lower sky horizon, **scrolling valley cloud shadows** multiplying road & terrain sunlight (`0.82–1.0` slow 2D noise in fragment shaders), and **distant mountain horizon rock/snow breakup + cool blue aerial perspective** in `buildMountainHorizon`.
- [ ] **Water Shading Realism (Anti-Moiré, Fresnel & Wet Shore):** In `buildCurvedLakeWaterRibbon` / `buildCorridorWaterSurfaceMesh` (`src/engine3d/world/terrainEngine.ts`), switch to dual-scale scrolling normal maps with mipmaps + anisotropy to eliminate grazing-angle moiré striping, add cheap analytic Fresnel sky-horizon reflection (`pow(1.0 - dot(N, V), 4.0)` — zero extra render pass), and darken a damp shoreline terrain band (`~1.5 m` above water level).
- [ ] **Photographic PBR Surface Textures:** Replace pure canvas-noise road/terrain fills with compact tileable CC0 photographic PBR textures (albedo + normal + roughness WebP/KTX2 for weathered alpine tarmac, fractured cliff rock, pine soil, coastal grass) layered with existing `applyTerrainAntiTilingShader`, slope-based rock/grass blending, and a softened/feathered gravel road-to-terrain edge transition.
- [ ] **Instanced Trees + Baked Far-Hillside Billboards:** Convert near-road `ez-tree` props (`src/engine3d/world/ezTreeFactory.ts`, `ThreeRoadStage.tsx`) to `THREE.InstancedMesh` with **per-instance `instanceColor` foliage tint variation** (dark spruce, olive, sun-lit tips) and pre-bake tree impostor billboards (2 crossed alpha-tested quads, 4 tris) for 70–350 m hillsides (dense forests in ~2 draw calls).
- [ ] **Low-Poly Hero Landmarks, Roadside Micro-Clutter & Grounding AO:** Add theme-authentic instanced landmarks with baked vertex-color base AO (alpine snow-poles, granite guard stones, stone retaining walls/galleries, km markers/trail signs, coastal bridge arches, wooden guardrails, Kyoto cedar posts/torii gates), instanced roadside scree pebbles/wildflowers, and baked base AO (~30% darkened bottom vertices) on rocks, posts, and grass clumps plus soft ground contact AO under props.
- [ ] **Incremental Ring-Buffer Slot Updates:** In `src/components/ThreeRoadStage.tsx`, recompute only newly entered slots (`delta = firstSlot - lastSlot`) on `prop`, `grass`, and `accent` advance instead of rebuilding entire pools (~95% less slot-advance CPU spike).
- [ ] **Shadow Budget, Dynamic DPR & Asset Compression:** Decouple world `sun` shadow resolution (512–1024px / optional half-rate update) from crisp `riderShadowSun`, add automatic FPS-aware dynamic DPR scaling (`2.0 → 1.25` when `<50 fps`), delete orphaned `public/models/velovista-pro-cyclist.glb` (5.5 MB), and Meshopt/Draco-compress `velovista-quad-cyclist.glb` (12 MB).
- [ ] **Localhost-Only Spectator / Route Flythrough Mode *(Dev Tooling)*:** Strictly gated to localhost (`import.meta.env.DEV` / `localhost` / `127.0.0.1`, never exposed in production builds) for rapid 3D route & scenery QA: toggleable fast-travel speed multiplier (`1× / 5× / 15× / 30×`), route distance scrubber / jump-to-meter slider (e.g., jump straight to KOMs/bridges/landmarks), `←`/`→` distance nudge, and automatic suppression of ride recording, PB writes, and Strava export while active.

### Parameterized Bike-Fit & Advanced Kinematics
- [ ] Parameterize Rider Anthropometry & Bike-Fit (height, inseam, torso/arm ratio, saddle height & setback, crank length `165–175 mm`, bar stack/reach, cleat fore-aft) and expose controls in `GarageModal.tsx`.
- [ ] Upgrade kinematics to torque- & cadence-aware motion: 3D knee tracking (Q-factor / varus-valgus), pelvic rock when over-extended, dead-spot ankling lag at low cadence, and subtle fatigue posture drift.
- [x] Move hand IK targets dynamically to **drops in `sprint`** (and `tuck` for descenders/sprinters) and **aero-hoods** positions in `tuck`/`aero-bullet` (instead of staying locked to STI hoods in every posture).

### BLE Cycling Dynamics Telemetry
- [ ] Parse extended fields in `parseCyclingPowerMeasurement` (`src/services/ftmsProtocol.ts`): L/R Pedal Power Balance, Accumulated Torque, Extreme Force/Torque Angles, and Top/Bottom Dead-Spot Angles.
- [ ] Provide a realistic physics-modeled Cycling Dynamics fallback for single-sided trainers and Desk Simulator mode so L/R visuals and HUD always remain meaningful.

### Live "Bio-Scan" Visualization
- [ ] Add a toggleable **EMG-style muscle-activation heatmap** shader overlay on the 3D rider (quads, hamstrings, glutes, calves, core/arms) driven by real-time muscle contraction/torque intensity.
- [ ] Build a compact **360° Polar Power-Phase & Joint-Angle HUD** (L/R balance bar, live knee/hip/ankle/torso angles).
- [ ] Add a dedicated sagittal `biomech` bike-fit camera preset in `src/engine3d/world/cameraController.ts`.

---

## Phase 3 — "Watch & Train" YouTube Workouts & Analytics *(Highlight #1)*

*Goal: Make VeloVista the best platform available for executing structured workouts while watching any YouTube video.*

### Workout Execution Fixes & Controls
- [ ] Fix active-workout ERG overwrite bug in `src/hooks/useRideSimulation.ts` (stop 100 ms ticks from erasing manual `+5W`/`-5W`/`[1–5]` offsets).
- [ ] Add Skip Block, Previous/Restart Block, Extend Warmup/Cooldown, and keyboard shortcuts for `workoutBiasPct`.
- [ ] Keep workout strip/progress visible and advancing when switching temporarily to SIM mode mid-workout.

### "Watch & Train" Minimal YouTube UX
- [ ] Build a slim, transparent **"Watch & Train" bottom workout bar** (~64 px) that auto-hides unrelated 3D-route widgets (`Ghost Pacer`, `Flow Streak`, `RouteMapOverlay`, `ElevationStrip`) when watching YouTube.
- [ ] Render a **live interval timeline + scrolling actual-power trace + next-block preview** inside the bar (with interval + total countdowns).
- [ ] Add toggleable **Web Audio cues** (independent of YouTube mute): 3-2-1 interval countdown ticks, transition chimes, virtual-shift click, and PR chimes.

### Upgraded YouTube Playback Controls
- [ ] Add an **"Interact with YouTube" mode toggle** (temporarily enables `pointer-events` + `controls: 1` for skipping ads, captions, and quality selection, auto-reclaiming keyboard focus).
- [ ] Add cockpit YouTube controls via IFrame API (`seekTo`, `±15s`/`±60s`, scrub bar, `&t=` start-time parsing, and muted-autoplay recovery prompt).
- [ ] Default video playback to **Entertainment `1.0x` (fixed speed)** when starting an ERG workout or loading non-POV YouTube URLs, while keeping **POV Speed-Sync** optional.
- [ ] Add **YouTube playlist (`&list=`) and multi-video queue support** plus saved favorite channels/recent URLs for 60–90 minute workouts.

### Declarative Workout Schema & Ecosystem
- [ ] Upgrade `WorkoutBlock` (`src/types/ride.ts`, `src/services/workoutEngine.ts`) to a declarative JSON schema supporting **steady blocks, ramps, repeat intervals, free-ride (auto-SIM) blocks, cadence targets, and timed coaching text events**.
- [ ] Add **`.zwo` (Zwift XML), `.erg`, and `.mrc` workout file importer**.
- [ ] Expand built-in catalog to cover 30/45/60/90-min workouts plus a **Ramp Test & 20-min FTP Test** with auto-FTP calculation and save prompt.

### Training Analytics & Post-Ride Insights
- [ ] Compute and display **30s Normalized Power (NP)**, **Intensity Factor (IF)**, **TSS**, **Variability Index (VI)**, **W/kg**, **3s smoothed live power**, and **Time-in-Zone** bars (fixing `kcal` formula accuracy in `sampleNormalizer.ts` and exporting metrics to `.FIT` session fields).
- [ ] Upgrade `src/components/Modals/SettingsSummaryModal.tsx` with interactive **Power/HR/Cadence/Elevation time-series chart**, **Peak Power Curve (MMP)**, and **per-interval compliance table**.
- [ ] Evaluate optional additional cloud sync integrations (e.g., Intervals.icu API key, Garmin Connect).

### Highlight #1 + #2 Combined Mode
- [ ] Add an optional **75/25 Split-View / floating PiP mode** pairing YouTube playback alongside the live 3D Biomechanics Avatar + Bio-Scan Muscle Heatmap + slim interval bar.

---

## Phase 4 — VeloTorq Rebrand, Landing / Ops, Personal PB Sync & Stripe Entitlements

*Goal: Ship production domain/brand polish, Stage 1 beta onboarding/compliance, rich local+cloud personal PB tracking, and hardened Stripe + Cloudflare D1 Pro gating without password bloat.*

### Stage 1 — Rebrand, Domain, Landing, Compliance & Ops
- [x] **Rename app from VeloVista → VeloTorq (`velotorq.com`):** Update brand name across UI (`TopHeaderBar`, hero, modals, toasts), `index.html`, `package.json`, `README.md`, `public/manifest.webmanifest`, PWA icons, `.FIT`/`.TCX`/backup export labels, and Strava Worker metadata — while preserving `velovista.*` `localStorage`/IndexedDB read fallback and adding a JSON backup/migration prompt on the old `app.velovista.workers.dev` origin.
- [ ] Attach `velotorq.com` custom domain in `wrangler.jsonc` (keeping Worker name stable so secrets stay intact; consolidate duplicate `workers/strava-oauth/wrangler.toml`) and update `ALLOWED_ORIGINS` + Strava OAuth callback URL.
- [ ] **Single-origin URL layout, Landing Page & Legal Pages (`/`, `/app`, `/privacy`, `/terms`)** — detailed spec: [docs/specs/site-routing-and-pages.md](docs/specs/site-routing-and-pages.md) *(root-absolute paths, lazy-loaded `/app` cockpit so `/` never downloads Three.js, mobile-to-laptop CTA, Strava/Stripe legal pages, `ErrorBoundary`)*
- [ ] Fix Strava compliance & security gaps before Standard Tier submission: official **"Connect with Strava"** SVG button & **"View on Strava"** links, editable ride description (remove hardcoded promo footer & `app.velovista.workers.dev` in `stravaClient.ts`), verify `cb.scope` includes `activity:write` and auto-clear tokens on `401` in `useStravaSync.ts`, and reject missing `Origin` in `workers/strava-oauth/src/index.js`.
- [ ] Remove user custom `.GLB` upload UI from **both** `src/components/Modals/GarageModal.tsx` and `src/components/Modals/RouteVideoModal.tsx` (keep `glbCharacterLoader` for first-party avatar) and scrub third-party bike/wheel/pro trademarks (`Colnago`/`ENVE`/`Alpecin`/pro likenesses) to original names + fair Segment PR physics.
- [ ] Simplify pacer mode to **HoloReplay only** (remove RoboPacer toggle) and shorten `.MP4` highlight clip duration from 30s → **15s** (`src/services/rideVideoRecorder.ts`) for lower RAM & faster exports.
- [ ] Audit & re-enable Service Worker PWA registration in `src/main.tsx`, link `public/manifest.webmanifest` in `index.html`, add `"Install App"` button, and update `public/sw.js` to bypass `/billing/*`, `/sync/*`, and `/.well-known/*`.
- [ ] Add lean launch ops: privacy-friendly funnel analytics (landing, email-to-laptop, trainer pair, trial, upgrade, pause), Sentry client error tracking, and 1-click **"Report Trainer Issue"** modal (auto-capturing browser UA & trainer device/protocol).

### Stage 2 — Curated Content, Video Picker & Stripe Billing
- [ ] Re-wire missing local `MP4`/`MOV` video file picker in `src/components/Modals/RouteVideoModal.tsx` and clarify that imported custom `.GPX` files drive elevation/grade physics only.
- [ ] Expand curated real-GPS route library (`src/data/realRoadData.ts`, `src/data/presets.ts`) and support regular route additions.
- [ ] Provision **Cloudflare D1** (`velotorq-billing`) with `entitlements`, `webhook_events`, `recovery_codes`, `active_devices`, `profiles`, and `segment_efforts` tables and bind it in `wrangler.jsonc` (`run_worker_first: ["/health", "/strava/*", "/billing/*", "/sync/*"]`).
- [ ] Update Worker router & CORS (`GET/POST/PUT/DELETE` + `Authorization` header + raw `request.text()` body for `Stripe-Signature`) and implement hardened billing routes:
  - `POST /billing/checkout` (Stripe Checkout for Monthly subscription & one-time \$79 Founding Pass)
  - `POST /billing/webhook` (`crypto.subtle.timingSafeEqual` `Stripe-Signature` check, atomic `env.DB.batch` with `webhook_events` `event.id` idempotency; handles `checkout.session.completed` [auto-canceling monthly sub on Founding upgrade + atomic Founding cap], `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` [Cancel-at-Period-End + 1-click Resume], `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`)
  - `POST /billing/activate` (single-use `?session_id=` with direct Stripe `GET /v1/checkout/sessions/{id}` race-condition fallback, strips query param via `history.replaceState`, returns signed HMAC-SHA256 Pro token with `kid`/`dev`/`ver`)
  - `POST /billing/recover` & `POST /billing/verify-code` (Cloudflare Turnstile + rate-limited 6-digit hashed single-use OTP via Resend `auth.velotorq.com`, normalized lowercase email, generic `200 OK`, 10-min TTL / 5-attempt max)
  - `POST /billing/portal` (verified against D1; returns short-lived Stripe Billing Portal session for Cancel-at-Period-End / Resume / Update Card)
- [ ] Add centralized `src/config/entitlements.ts` and `src/hooks/useEntitlement.ts` (14-day no-card trial → Free fallback, 7–14d offline token cache, automatic `?session_id=` activation without colliding with `useStravaSync` URL cleanup).
- [ ] Build `src/components/Modals/UpgradeModal.tsx` and wire non-intrusive `PRO` badges & Membership/Pause controls across `RouteVideoModal`, `WorkoutModal`, `GarageModal`, and `SettingsSummaryModal`.

### Later (v1.1+) — 2-Device Cap & Cross-Device PB / Profile Sync
- [ ] Enforce configurable **2-device active cap** (`active_devices` table, `device_swap_token` for 3rd-device replacement, `POST /billing/refresh` & `DELETE /billing/devices/:deviceId`).
- [ ] Upgrade `src/core/storage/rideDb.ts` (`DB_VERSION = 2`) with `segmentEfforts` store (`elapsedSec`, `avgWatts`, `avgWkg`, `avgHrBpm`, `avgCadenceRpm`, compact `ghostSplits` on PR rows), JSON backup/import inclusion, and legacy `velovista.bests.v1` migration.
- [ ] Add static **Gold / Silver / Bronze W/kg benchmark tiers** per curated segment and a clean post-ride Segment summary teaser for Free users (zero mid-ride popups on Free).
- [ ] Implement D1-verified Pro sync endpoints: `GET/PUT /sync/profile` (`profile_json` ≤16 KB: FTP, weight, units, bike-fit, RiderStyleProfile, Garage loadout), `POST/GET /sync/efforts`, and `DELETE /sync/data` (GDPR erasure).

---

## Progress Log

| Date | Milestone | Notes |
| --- | --- | --- |
| 2026-12-26 | `v1.1.0` shipped & `plan.md` created | Published GitHub Release `v1.1.0` (`5a49264`); completed 4-area platform gap audit; finalized 3-phase roadmap with Biomechanics/Avatars as Phase 2, YouTube Workouts/Analytics as Phase 3, and Direct Strava Upload in Phase 1. |
| 2026-12-26 | Phase 1A complete + Metric/Imperial units | Extracted `RideSession` & `tickClock`, added IndexedDB storage + crash recovery + Wake Lock, hardened FTMS/CPS/dropout handling & ERG relief, wired Garage/posture/altitude physics + descent coast-down, upgraded `.FIT`/`.TCX` pauses & multi-lap exports, added Metric/Imperial unit switching, and enabled build-time SW precaching. |
| 2026-12-26 | Core stability & failure-recovery test suites | Hardened transient IndexedDB open retry, `RideSession` NaN/legacy checkpoint guards, and non-finite FTMS encoder guards; added BLE/storage/clock recovery suites and long-ride/edge-case tests (8/8 files, 74/74 passing). |
| 2026-12-26 | Phase 2 plan expanded | Added pro cyclist biomechanics study (Pogačar, Evenepoel, del Toro, Seixas, Pidcock, Philipsen, Vingegaard) and selectable `RiderStyleProfile` archetypes to Phase 2 in `plan.md`. |
| 2026-12-26 | Phase 2A: Pro study, `RiderPose` & Style tab | Completed literature + YouTube frame study (`docs/PRO_BIOMECHANICS_STUDY.md`), built pure-TS `RiderPose` solver (`src/core/dynamics/`), added 6 selectable `RiderStyleProfile` archetypes (`src/data/riderStyles.ts`), dynamic hoods/aero-hoods/drops grip IK, true per-style crank length, Garage **Style** tab + live joint-angle strip. |
