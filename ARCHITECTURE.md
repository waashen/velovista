# VeloVista Architecture

VeloVista is an indoor smart-trainer cycling app built with **React 19, TypeScript, Vite, and Three.js**. It pairs directly with Bluetooth FTMS smart trainers (or runs offline in Desk Simulator mode) and drives speed-synced **3D scenic worlds**, **local MP4/MOV videos**, or **YouTube POV rides**.

## Layer Diagram

```mermaid
flowchart TD
    App["src/App.tsx (Composition Shell)"]
    Cockpit["src/components/Cockpit/* & Modals/*"]
    Hooks["src/hooks/* (State, Loops & Hardware Lifecycle)"]
    Services["src/services/* (Pure Domain Logic & Registries)"]
    Engine3D["src/engine3d/* (Modular Three.js Engine)"]
    Utils["src/utils/* & src/types/* & src/data/*"]

    App --> Cockpit
    App --> Hooks
    Cockpit --> Services
    Cockpit --> Engine3D
    Hooks --> Services
    Engine3D --> Utils
    Services --> Utils
```

## Directory Guide

| Path | Responsibility |
| --- | --- |
| `src/App.tsx` | Declarative root shell composing hooks, stage, cockpit pods, overlays, and lazy-loaded modals. |
| `src/hooks/` | Isolated state & effect slices: persistence (`usePersistedRideData`), toasts (`useToast`), media/object-URL cleanup (`useRouteMedia`), resistance/ERG workouts (`useResistanceWorkout`), Web Bluetooth lifecycle (`useTrainerBluetooth`), viewport/audio/camera (`useViewportControls`), stable keyboard bindings (`useCockpitShortcuts`), and the 10 Hz physics loop (`useRideSimulation`). |
| `src/components/Cockpit/` | `TopHeaderBar`, `WelcomeHeroOverlay`, `SimInlineStrip`, `BottomCockpit`. |
| `src/components/Modals/` | Accessible `ModalShell` + `TrainerModal`, `RouteVideoModal`, `WorkoutModal`, `ShortcutsModal`, and lazy-loaded `GarageModal` & `SettingsSummaryModal`. |
| `src/components/` | `VideoStage` (lazy-loads `ThreeRoadStage`), `RouteMapOverlay`, `ElevationStrip`, `ResistanceDeck`, `GamificationHUD`. |
| `src/engine3d/` | Pure Three.js engine with zero React dependencies: WebGL lifecycle & `disposeObject3D`, `solveLegIK`, HoloReplay GLSL shader, shared tire textures, cyclist builder with pluggable frame/wheel registries (`frames/`, `wheels/`), dynamic `GLTFLoader` (`.glb`), scenic themes, world mesh builders, and spring-damped multi-angle camera controller. |
| `src/services/` | Pure TypeScript domain modules: longitudinal physics (`physicsEngine.ts`), BLE codecs (`ftmsProtocol.ts`), GATT transport (`trainerBluetooth.ts`), virtual drivetrain (`virtualDrivetrain.ts`), Coggan zones (`powerZones.ts`), video sync (`videoSync.ts`), route distance/GPX parsing (`routeEngine.ts`), 2D GPS projection (`routeProjection.ts`), workout stepping (`workoutEngine.ts`). |
| `src/services/exporters/` | Registry-driven activity exporters (`ACTIVITY_EXPORTERS`) sharing `sampleNormalizer.ts` for GPS resolution, fallback samples, and calories. Includes binary `.FIT` (`sport=2`, `sub_sport=58` VirtualRide) and Garmin `.TCX` XML. |
| `src/styles/` | Layered CSS cascade imported by `index.css`: `base` → `primitives` → `stage` → `cockpit` → `overlays` → `modals` → `utilities` (with consolidated responsive breakpoints). |
| `src/utils/` | Shared pure primitives: `math.ts` (`clamp`, `lerp`), `geo.ts` (`haversineMeters`, `degToSemicircles`), `format.ts` (`formatClock`, `escapeXml`). |
| `src/__tests__/` | Split domain Vitest suites: `ftmsProtocol`, `physicsAndRoutes`, `rideExporters`, `cyclistAndGarage3D`, `routeMapProjection`. |

## Runtime Loops & Concurrency

1. **10 Hz Physics & Gamification Loop** (`useRideSimulation.ts`): Steps rider/ghost longitudinal physics, open-GPX out-and-back and closed-loop route distance (`resolveRouteDistance`), drafting slipstream, Flow Streak XP, Sprint/KOM segments, workout targets, and 1 Hz activity samples using mutable refs (`physRef`) to avoid stale closures.
2. **60 fps WebGL Render Loop** (`ThreeRoadStage.tsx`): Dead-reckons between 10 Hz snapshots, locks wheel rotation 1:1 to smoothed ground distance (`WHEEL_OUTER_RADIUS_M = 0.339`), locks roadside scenery pools deterministically by world slot, and suspends rendering when `GarageModal`'s turntable is open (`suspended={activeModal === 'garage'}`).
3. **Serialized BLE GATT Queue** (`trainerBluetooth.ts`): Chains Web Bluetooth writes sequentially with rate-limiting and resistance-level fallback so concurrent ERG/SIM commands never collide.

## How to Extend

- **Add a new Bike Frame / Wheelset / Apparel Kit**:
  1. Add an entry to `BIKE_CATALOG`, `WHEELSET_CATALOG`, or `APPAREL_CATALOG` in `src/data/garageCatalog.ts`.
  2. For a new frame geometry, add a builder under `src/engine3d/cyclist/frames/` and register it in `FRAME_BUILDERS` (`src/engine3d/cyclist/frames/index.ts`).
  3. For a new wheel geometry, add a branch in `src/engine3d/cyclist/wheels.ts`.
- **Add a new 3D Scenic World**:
  1. Add the theme key to `ScenicTheme` (`src/types/ride.ts`).
  2. Register palette & curve parameters in `THEME_VISUALS` (`src/engine3d/world/themes.ts`) and prop geometry in `buildSceneryProp` (`src/engine3d/world/worldMeshes.ts`).
- **Add a new Activity Exporter (e.g. `.GPX` or cloud upload)**:
  1. Create `src/services/exporters/<name>Exporter.ts` consuming `normalizeRideExportInput`.
  2. Register a descriptor in `ACTIVITY_EXPORTERS` (`src/services/exporters/index.ts`) — `SettingsSummaryModal` renders it automatically in both Summary and History tabs.
- **Add a new Route / Trainer Protocol**:
  1. Keep protocol parsing/encoding pure in `src/services/`.
  2. Wrap hardware transport behind `useTrainerBluetooth` so UI/physics remain hardware-agnostic.
