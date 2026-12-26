# VeloVista Release Notes

Live App (GitHub Pages): https://waashen.github.io/velovista/

---

## v1.1.0 — 2026-12-26

### Highlights
This release introduces the interactive **3D Garage & Pro Equipment Catalog** (including the Colnago Y1Rs WC and a 5-posture turntable switcher), a **rebuilt anatomical 3D cyclist** with strictly separated body/apparel layers and dynamic GPU muscle morphs, a **live 2D GPS route overlay**, **VirtualRide `.FIT`/`.TCX` exports**, **video mode fixes**, and a full **modular architecture refactor** backed by 40 automated unit tests.

### 3D Garage & Pro Equipment Catalog
- Added the interactive **3D Garage turntable** (`src/components/Modals/GarageModal.tsx`, `src/data/garageCatalog.ts`) with instant loadout hot-swapping and a **5-posture switcher**: **Cruise**, **Climb**, **Sprint**, **Aero Tuck**, and **Stand**.
- **4 Bikes**:
  - **Colnago Y1Rs WC** — bayonet fork, CC.Y1 gullwing handlebar, DEFY dual-Y seatpost, and UCI rainbow stripes.
  - **Velo S-Aero SL8** — dropped seatstays and sculpted Kamm-tail carbon aero tubes.
  - **Alpe Ultralight Climber** — classic high seatstays and slender round tubing.
  - **Concept Z1 Neon** — stealth obsidian monocoque with luminous electric-cyan rails.
  - Upgraded frames with sculpted racing saddles and taillights.
- **4 Wheelsets**:
  - **ENVE SES 4.5 Pro** (`50/56mm` tan-wall), **Z-Aero 60mm Carbon**, **Alpe 32mm Tan-Wall**, and **Pulse Tri-Spoke Neon**, with 1:1 ground-speed-matched wheel rotation (`WHEEL_OUTER_RADIUS_M = 0.339`).
- **5 Apparel Kits**:
  - **Aero Pro Navy & Orange** (new default raglan jersey with white side gussets and chevron bibs).
  - **World Champion Rainbow** (includes a curved `#1` dorsal race dossard).
  - **Sunset Factory Kit**, **Midnight Stealth Kit**, and **Sakura Climb Kit**.

### Rebuilt 3D Cyclist Anatomy, Apparel & Kinematics
- Separated rider anatomy and clothing into strictly disjoint `rig.body` and `rig.apparel` hierarchies (`src/engine3d/cyclist/`): skin/musculature is isolated from the jersey, bib shorts, socks, pebbled fingerless gloves, road shoes, 7-vent aero helmet with Y-straps, and two-tone shield sunglasses.
- **Dynamic GPU Muscle & Breathing Morphs**: Relative morph targets (`quadContract`, `hamstringPullAndQuadStretch`, `calfContract`, `calfStretch`, `armFlex`, `forearmFlex`, `ribcageBreath`) respond continuously to crank phase, power, and cadence.
- **3D Arm IK, Sprint Handlebar Lock & Cleat Ankling**:
  - Added allocation-free 3D 2-bone `solveArmIK` (`src/engine3d/kinematics/ikSolver.ts`) locking hands to the brake hoods during out-of-the-saddle sprints and climbs.
  - Added dynamic `~34°` cleat ankling with counter-rotated pedals.
  - Rebuilt anatomical `260 mm` feet inside `270 mm` dual-BOA road shoes with 3-bolt cleats, sock-to-collar ankle bridges, and seamless deltoid/trochanter joint geometry.

### Live GPS Route Overlay & Deterministic 3D Scenery
- Added a real-time **2D GPS route minimap overlay** (`src/components/RouteMapOverlay.tsx`) showing rider position, ghost pacer, and Sprint/KOM markers.
- Switched 3D roadside scenery pooling (`src/engine3d/world/`) to deterministic world-slot indexing so rendered trees and props keep consistent shapes as you ride past.

### Virtual Ride Export (`.FIT` & `.TCX`)
- Added a binary **`.FIT` exporter** tagged as `VirtualRide` (`sport = 2`, `sub_sport = 58`) alongside GPS-enabled **`.TCX` export** (`src/services/exporters/`).
- Strava, Garmin, and Zwift display virtual GPS maps, elevation, power, cadence, and heart rate without affecting real-world outdoor segment leaderboards.

### Video Mode Fixes & Modular Architecture
- Added a toggle to unlink video playback speed from rider power (locking playback at `1.0x`) and fixed the YouTube scenic preset buttons (`src/components/VideoStage.tsx`).
- Completed a full modular refactor across `src/engine3d/`, `src/hooks/`, `src/components/Cockpit/`, `src/services/exporters/`, and `src/styles/` (documented in `ARCHITECTURE.md`).
- Split and expanded unit tests into 5 Vitest suites (`ftmsProtocol`, `physicsAndRoutes`, `rideExporters`, `cyclistAndGarage3D`, `routeMapProjection`) with **40/40 passing tests**.

---

## v1.0.0 — Initial Release
- Baseline release of VeloVista (`110f23c`): Web Bluetooth FTMS (`0x1826`) zero-shifting trainer control (SIM 24-speed virtual shifting & ERG target watts/workouts), speed-synced local MP4/WebM/MOV and YouTube POV rides, Three.js 3D scenic worlds (Alpine Sunrise, Pacific Sunset, Kyoto Bamboo), Ghost Pacer with drafting slipstream, and `.tcx` ride export.
