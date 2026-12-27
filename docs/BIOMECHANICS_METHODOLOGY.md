# VeloVista Cycling Biomechanics Analysis Methodology

**Date:** 2026-12-26  
**Companion Study:** [PRO_BIOMECHANICS_STUDY.md](file:///Users/chenhuashen/Documents/indoor%20biking/docs/PRO_BIOMECHANICS_STUDY.md) (individual rider profiles, quantitative matrix, and photo attributions)

This document captures **how** VeloVista researches, models, calibrates, verifies, and iterates on cyclist biomechanics—along with the hard-won lessons and bugs solved along the way—so future iterations (new rider archetypes, TT/gravel postures, glTF/skinned avatars, or motion-capture refinement) can build directly on proven invariants.

---

## 1. Architecture & End-to-End Pipeline

VeloVista strictly separates **biomechanical math**, **rider style data**, **physics drag**, and **3D rendering** so posture tuning never tangles with Three.js scene graphs:

```text
Research (fitter.bike, YouTube, Wind-Tunnel)
   │
   ▼
src/data/riderStyles.ts          ── 6 RiderStyleProfile archetypes + CdA overrides + CC portraits
   │
   ▼
src/core/dynamics/ikMath.ts      ── Pure TS math (rotateEulerXYZ, solveLegIK2D, solveArmIK3D, angleBetweenDeg)
src/core/dynamics/riderPose.ts   ── Pure TS RiderPose solver (zero Three.js / zero DOM)
   │
   ├──► src/services/physicsEngine.ts          ── computePostureCdaMultiplier / inferRiderPosture
   ├──► src/engine3d/cyclist/createCyclistRig3D.ts ── Binds RiderPose to body & apparel meshes
   │       ├── cyclistBody.ts                  ── Disjoint anatomical body (skin, muscles, bodyNeck, clavicles)
   │       ├── cyclistApparel.ts               ── Disjoint wearables (jersey, shorts, socks, 236mm shoes, gloves)
   │       ├── headAndHelmet.ts                ── Sculpted head, helmet, shield eyewear, buildCyclistNeckGeometry
   │       └── meshPrimitives.ts               ── Parametric lofted muscles, shoes, feet, neck, clavicle
   └──► src/components/Modals/GarageModal.tsx  ── 360° turntable, live joint angles, posture bar, pro portraits
```

**Core Principle:** `solveRiderPose()` is the single source of truth for joint positions, angles, crank length, grip targets, clavicle/neck vectors, and muscle morph weights. Both the 3D WebGL renderer and the headless Vitest biomechanics suite execute the exact same pure solver.

---

## 2. Research & Visual Triangulation Workflow

Never rely on a single camera angle or anecdotal "rule of thumb." Every posture or proportion change combines **four complementary sources**:

1. **Calibrated Side-Profile Overlays (`fitter.bike` / Retül / `r/bikefit`)**
   - Used for absolute **numeric ground truth** on leg-to-frame proportions, shoe sizing, BDC knee extension, and BDC foot pitch.
   - Reference thread: `r/bikefit` — *"No, your foot doesn't need to be flat"* (`1mfszcy`):
     - **Kristen Faulkner (2024 Olympics)**: `139.6°` Knee @ BDC, `36.0°` Foot pitch (toe-down).
     - **Tadej Pogačar (Strade Bianche 2025)**: `140.0°` Knee @ BDC, `26.9°` Foot pitch.
     - **Mathieu van der Poel (Paris–Roubaix 2023)**: `141.8°` Knee @ BDC, `18.7°` Foot pitch.
     - Consensus target window: **138°–147°** knee extension @ BDC; neutral-to-moderate toe-down foot angle rather than forcing a flat foot.
2. **Front & Overhead Race Footage (YouTube)**
   - Used for **coronal/lateral mechanics** invisible in side profiles: knee tracking inside top tube, elbow flare vs. tuck, handlebar width, lateral bike whip amplitude, shoulder shrug/protraction, and pelvic rock.
   - **Rule:** When side-profile angle overlays are scarce for a rider (e.g., Isaac del Toro, Paul Seixas), explicitly document view constraints rather than inventing precise degree figures.
3. **Slow-Motion Technique Comparisons (YouTube)**
   - Essential for distinguishing dynamically different efforts that look superficially similar in static frames—especially **Out-of-the-Saddle Climbing** (Contador / GCN) vs. **True Bunch Sprinting** (TdF head-on sprints, slow-motion sprint clinics).
4. **Aerodynamic & Biomechanics Literature**
   - Used to ground physics multipliers (`CdA`)—e.g., Crouch et al. wind-tunnel study of Caleb Ewan showing ~15–27% drag reduction in low forward aero sprints vs. upright standing postures (where air resistance dominates >95% at 65+ km/h).

### Reference Portrait Sourcing Standard
- **Never** bundle all-rights-reserved press photos (e.g., `letour.fr` / A.S.O.) in a public repository or GitHub Pages deployment.
- Fetch the **newest clear Creative Commons / CC0 portraits** from Wikimedia Commons using a descriptive `User-Agent` header, batching titles in a single pipe-separated API request to avoid HTTP `429` rate limits.
- When an archetype references two or more pros (e.g., Tom Pidcock & Isaac del Toro for `agile-puncheur`), display the **single rider with the newest portrait**.
- Always visually inspect downloaded files via `read_file` (race TT shots far from the camera often look awful when cropped!), square-crop around the face (`sips -c` + `sips -Z 256`), target ~15–35 KB per JPEG under `public/images/pros/`, record author/date/license credits in [PRO_BIOMECHANICS_STUDY.md](file:///Users/chenhuashen/Documents/indoor%20biking/docs/PRO_BIOMECHANICS_STUDY.md), and rely on `vite.config.ts`'s `images/` collector so `dist/sw.js` precaches them for offline use.

---

## 3. Coordinate System, Frame Scale & Kinematic Invariants

Every measurement in [riderPose.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/core/dynamics/riderPose.ts) and [meshPrimitives.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/engine3d/cyclist/meshPrimitives.ts) is in **meters** and **radians**:

- **Axes**: `+Z` forward, `+Y` up from ground/tire contact (`y = 0`), `+X` bike-left (`side = -1` right/drive side, `side = +1` left/non-drive side).
- **Euler Rotation Order**: Three.js uses **intrinsic `'XYZ'`**, meaning `rotateEulerXYZ(v, rx, ry, rz)` MUST apply rotations in **`Z → Y → X`** order (`R_x · R_y · R_z`).
- **Frame & Contact Anchors** (shared across `standardFrames.ts` and `colnagoY1rsFrame.ts`):
  - `WHEEL_OUTER_RADIUS_M = 0.339` (700c wheel outer diameter `0.678 m`).
  - `vBB = (0, 0.275, -0.080)` (bottom bracket center).
  - `vSeatTop = (0, 0.870, -0.248)` (seatpost top; saddle shell top `~0.90 m`).
  - `GRIP_CONTACTS`:
    - `hoods`: `(±0.198, 0.888, 0.476)`, `rotX: 0.34`
    - `aero-hoods`: `(±0.188, 0.884, 0.494)`, `rotX: 0.42`
    - `drops`: `(±0.204, 0.722, 0.478)`, `rotX: 0.14`
- **Crank / Saddle Compensation & Synced Saddle Height**:
  - `saddleCompY = (0.172 - style.crankLengthM) + style.saddleHeightOffsetM`.
  - Both `hipBaseY` (`0.946 + saddleCompY`) AND the physical 3D saddle (`vSeatTop`, `bikeSaddle`, rails, `seatClamp`) shift together so shorter cranks (160/165 mm) and taller archetypes preserve exact IT-to-saddle contact.
- **Leg-to-Frame Proportions** (calibrated against `fitter.bike` + osteological HJC-above-saddle height):
  - `thighLengthM`: `0.401–0.417 m`, `shinLengthM`: `0.381–0.397 m` (`sum = 0.782–0.814 m`).
  - Matches elevated Mid-HJC (`0.946 m`, `+54.5 mm` above the `0.8915 m` saddle deck) to hit **136°–147°** knee extension @ BDC with zero saddle clipping.
- **Osteological Hip & Pelvis Complex (Mid-HJC FK, Greater Trochanter & 3D Leg IK)**:
  - `pelvisFrame` origin `(0, 0, 0)` sits at **Mid-HJC** (midpoint between left/right acetabula).
  - Exact rigid-body FK (`transformPelvisPoint`) derives `hipPos` (`±84 mm` constant `0.168 m` inter-HJC across ALL 6 styles × 6 postures), dorsal `L5–S1` `sacrumPos` (`(0, +0.072, -0.022)`), and inferior-posterior `ischialPos` (`(0, -0.050, -0.032)`).
  - Physiological **in-phase BDC pelvic obliquity** (`-cos(crankAngle)`) drops the drive-side hip cleanly at 6 o'clock; anterior pelvic tilt drives `Cruise → Aero Tuck` forward onto the pubic rami.
  - **Sculpted Pelvis (`buildCyclistPelvisGeometry`)**: closed outward-wound anatomical cradle (`±0.138 m` iliac breadth, `-0.049 m` bare / `-0.0535 m` bib floor clearing the `0.8915 m` saddle deck) with matching `bodyGluteR/L` (`0.054 m`) and `bibGluteR/L` (`0.0585 m`, `+4.5 mm` clearance).
  - **Femoral Neck / Greater Trochanter & `solveLegIK3D`**: `trochanterPos` (`~39.8 mm` lateral offset rotating with the femur) drives thigh proximal trochanteric flare and rotating `bibHipCap`; 3D 2-bone leg IK preserves exact femur/tibia lengths even during `±10–12°` sprint bike whip.
- **Foot, Shoe & Ankling Mechanics**:
  - Origin `(0, 0, 0)` sits directly on the **ball-of-foot SPD-SL cleat axis**; the pedal rotates in lockstep (`pedalRotX = shoePitch - crankAngle`).
  - Bare foot: `z ∈ [-0.156, +0.072]` (**228 mm** total length).
  - Road shoe shell: `z ∈ [-0.162, +0.074]` (**236 mm** total length, `+3.5 mm` clearance outside bare foot).
  - Talocrural ankle joint pivot: `(0, 0.056, -0.106)`; sock collar bridge: `(0, 0.043, -0.106)`.
  - Dynamic ankling curve peaks heel-down during power drive (`~3:45 o'clock`, `< 0.12 rad`), hits natural toe-down at BDC (`6:00`, `14°–32°`), and points down past BDC/recovery (`9:00`, `> 0.45 rad`), with `> 0.50 rad` (`> 28.6°`) peak-to-peak articulation.
- **Upper-Body 3-Bone / 4-Joint Shoulder Complex (`SC → Clavicle → AC → ST Scapula → GH → Elbow → Wrist → Hand`)**:
  - Upper thoracic ribcage half-width refined from `0.168 m` → **`0.136 m`** so the deltoids and acromial shelves sit anatomically outside the ribcage.
  - **SC Joint (Sternoclavicular)**: anchored on the anterior/ventral manubrium (`scLocal = (0, 0.185, 0.424)`, ~48 mm ventral to the thoracic spine centerline at `u = 0.88`).
  - **Clavicle**: S-curved strut of exact constant length `max(0.118, style.shoulderWidthM - 0.004)` sweeping posterolaterally (`-0.34 rad` resting retroversion) with true anatomical superior elevation (`+E_SUP`) and anterior protraction (`+E_VENT`). Oriented via right-handed `alignOrientedSegment` (zero gimbal flip & L/R consistent).
  - **AC Joint (Acromioclavicular)** & **GH Joint (Glenohumeral)**: separated by exact constant `0.0267 m` (`-24 mm` inferior, `+10 mm` anterior, `-6 mm` medial in thoracic space, tilting slightly with **2:1 scapulohumeral rhythm** from arms-down `offbike` to forward-reach cycling). An oriented acromial-deltoid cap (`buildCyclistDeltoidCapGeometry`) bridges AC across GH into the proximal upper arm (`tStart = -0.10` / sleeve `-0.11`).
  - **ST Joint (Scapulothoracic)**: dorsal scapula pads (`bodyScapulaR/L`, `jerseyScapulaR/L`) glide flush along the parametric dorsal ribcage surface (`ribcageDorsalPoint`).
  - 2-bone arm IK solves from true GH `shoulderPos` to the articulated **radiocarpal wrist joint** (`bodyWristR/L`, offset `26 mm` behind palm center along hand local `-Z`) with fixed lengths **upper `0.262 m` + forearm `0.216 m` = `0.478 m` max wrist reach** (total elbow→hand stays `~0.236–0.242 m`). Every posture × style × crank angle MUST keep `dist(shoulderPos, wristPos) <= 0.478 m`.
  - Bike-fit `torsoAngleDeg` & `hipAngleDeg` are measured using the standard **`acromionPos`** landmark.
- **3-Bone `SkinnedMesh` Spine (`Pelvis → Lumbar → Thoracic`) & Neck-Coupled Collar**:
  - `bodyTorso`, `jerseyShell`, `frontZipper`, `raceDossard`, and `bibWaistShell` are smooth-weighted `THREE.SkinnedMesh` instances bound to disjoint 3-bone skeletons (`SPINE_LUMBAR_U = 0.32`, `SPINE_THORACIC_U = 0.68`, weights `(0,0,1)` above `u = 0.84`).
  - `solveRiderPose()` drives sagittal bend (`lumbarRot.x`, `thoracicRot.x`: straight/extended in `offbike`/`climb-stand`, deep C-curve in `sprint`/`tuck`), dynamic axial counter-twist (`y`), and lateral side-bend (`z`), and computes `neckBasePos`, `sternumPos`, `clavicleStartPos`, `acromionPos`, `shoulderPos`, and `scapulaMedPos`/`scapulaInfPos` through the exact same 3-bone FK chain (`0.000 mm` drift).
  - `jerseyCollarYoke`, `zipPull`, and Holo/Robo core attach directly to `jerseySpineRig.thoracicBone`; `bodyTorso` and `jerseyShell` also carry 3 relative GPU morph targets (`breath`, `aeroHunch`, `uprightExtend`) in 1:1 lockstep.
  - `jerseyCollar` is mounted in rider/body space and aligned dynamically along `neckBasePos → neckTopPos` (`32 mm` cuff height) so it remains concentric around the neck across every posture.
  - `holoReplayMaterial.ts` includes Three.js `#include <skinning_*>` vertex chunks and `disposeObject3D.ts` disposes unique `THREE.Skeleton` instances cleanly.
- **Articulated 2-Joint Cervical Neck (Dorsal `C7/T1 → Occiput → Skull`)**:
  - Neck mesh (`bodyNeck`, `buildCyclistNeckGeometry()`) and `headAnchor` are mounted directly on `bodyGroup` (NOT parented to `bodyTorsoGroup`) so the neck bends freely in rider space.
  - Per Cleveland Clinic cervical spine & Polygon Bikes posture studies, the entire vertebral column hugs the **posterior/dorsal wall** of the torso. `neckBaseLocal = (0, 0.2656, 0.4462)` (`spineRest(0.94) + 0.026*E_DORS + 0.008*E_SUP`) places `C7/T1` flush along the upper back rather than the center of the chest.
  - `cervicalPitchRad` (`0.94` base cruise, `+0.14` sprint, `+0.24` tuck, `-0.32` climb-stand, `0.06` offbike) extends smoothly forward along the upper thoracic line (eliminating the vertical periscope kink) while `headRotX` pitches gently up at the occiput (`C1`) to gaze down the road, keeping `neckLengthM = 0.088 m` and `neckTopPos.y > neckBasePos.y`.

---

## 4. Posture Taxonomy & Auto-Routing Rules

VeloVista models **6 distinct postures** (plus `'auto'` telemetry routing in [riderPose.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/core/dynamics/riderPose.ts) and [physicsEngine.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/services/physicsEngine.ts)):

| Preset ID | Garage Pill | Hand Grip | Torso Back Angle | Pelvis Offset (vs. Cruise) | Lateral Bike Sway | Physics CdA Mult | Auto-Trigger |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `cruise` | **Cruise** | `style.cruiseGrip` (`hoods` / `aero-hoods`) | `~25°–32°` | Baseline (`y≈0.915`, `z≈-0.23`) | Minimal | `1.00×` | Default seated riding |
| `climb` | **Climb** | `style.cruiseGrip` | Slightly more upright | Anterior (`+climbHipShiftZ`) | Minimal | `1.08×` | `gradePct > 3%`, seated |
| `climb-stand` | **Stand** | Always **`hoods`** | Upright **`~36°–46°`** | `+0.032 m` Y, `+0.185 m` Z | Moderate (`0.065–0.105 rad`) | `1.22×` | `gradePct > 7.5%`, `cadence > 42` |
| `sprint` | **Sprint** | Always **`drops`** | Flat **`~10°–22°`** | `+0.008 m` Y, `+0.252 m` Z + `±2 cm` fore-aft thrust | Whip **`0.145–0.215 rad` (~2× Stand)** | `1.06×` | `gradePct ≤ 7.5%`, `powerW > ftp * standPowerRatio` |
| `tuck` | **Aero Tuck** | `style.tuckGrip` | Ultra-flat | `-0.014 m` Y, `+tuckHipShiftZ` | None | `0.78×` | `gradePct < -3%`, coasting |
| `offbike` | **Off-Bike** | Free beside bike | Upright standing | `x=0.32`, `y=0.056 + 0.978*(L_t+L_s)` | Static lean (`0.04 rad`) | — | Garage preview only |

### Key Design Insight: Why `climb-stand` ≠ `sprint`
In real road cycling, standing on a 10% Alpine pitch and contesting a 68 km/h bunch sprint are biomechanically opposite:
- **`Stand` (`climb-stand`)** keeps hands on the hoods, opens the chest for oxygen uptake, stays taller over the BB/saddle nose, uses softer elbows (`~100°–135°`), and gently sways the bike.
- **`Sprint`** slams hands deep into the drops, flattens the back ~20°–30° lower, thrusts the pelvis clear ahead of the saddle, flares sharply bent leverage elbows (`~67°–105°`), whips the bike ~2× harder underneath a counter-stabilized head/torso, and drives heavier asymmetric clavicle push-pull.
- Keeping `climbStandFactor` and `sprintFactor` separate preserves both distinct visuals AND existing auto-routing invariants (e.g., `gradePct: 10` routes to `climb-stand` on the hoods).

---

## 5. Hard-Won Pitfalls & Lessons Log

| Pitfall Encountered | Root Cause | Solution / Guardrail |
| --- | --- | --- |
| **`1.03 mm` ankle mismatch in `rotateEulerXYZ`** | Applied Euler angles `X→Y→Z` instead of Three.js intrinsic `'XYZ'` (`Z→Y→X`). | Fixed `rotateEulerXYZ` to `Z → Y → X` so pure TS solver matches Three.js `applyEuler` identically. |
| **Overly long legs & bunched knees** | Earlier `thigh/shin = 0.43/0.42 m` (`0.85 m` total) exceeded our 700c bike frame scale. | Calibrated to `0.382–0.398 / 0.362–0.378 m` against `fitter.bike` overlays (`136°–147°` BDC knee). |
| **Chunky oversized shoes** | `270 mm` shoe shell looked disproportionately huge against the crank & frame. | Scaled bare foot to `228 mm`, shoe shell to `236 mm`, and matched BOA dials/sole/collar/ankle pivot `(0, 0.056, -0.106)`. |
| **Neck clipping into chest during sprints** | Rigid `CylinderGeometry` neck was a child of the head group with fixed tilt. | Built standalone `buildCyclistNeckGeometry()` (`bodyNeck`) in body space, aligned `C7/T1 → Occiput` (`88 mm`) with independent skull gaze rotation. |
| **Standing elbows straight (`142°`) / over-reaching** | Raising `hipBaseY` by `+0.088 m` while hands dropped `-0.166 m` to the drops stretched shoulders beyond comfort. | Separate `climbStandFactor` (`+0.032 m` Y, hoods) from `sprintFactor` (`+0.008 m` Y, forward `+0.252 m` Z, drops); enforce `dist(shoulder, hand) <= 0.500 m` across all 6×6 combos. |
| **Missing upper-body sprint motion** | Arms attached directly to fixed torso shoulders with no shoulder girdle. | Added constant-length `SC → Clavicle → Shoulder` chain (`bodyClavicleR/L`, `jerseyClavicleR/L`) with coupled thoracic yaw/roll and asymmetric pull/brace heave. |
| **Garage overlay wiped by WebGL mount** | `stageRef` runs `container.innerHTML = ''` on mount. | Wrap `div.garage-preview-stage` in a sibling `.garage-stage-wrap` container and mount React overlays (`.garage-stage-portrait`) outside `stageRef`. |
| **`tsc --noEmit` failing on Vitest files** | No `@types/node` in app tsconfig; `node:fs` / `process` inside `src/__tests__/*.test.ts` breaks `npm run build`. | Keep test files pure TypeScript with zero Node-only imports. |
| **Wikimedia Commons `429` & Python SSL errors** | macOS Python lacked CA bundle; rapid search loops tripped burst rate limits. | Use `curl` (system trust store), descriptive `User-Agent`, and single pipe-separated `titles=` metadata queries with polite delays. |
| **`image-generator` unavailable** | Returned `no image generation models available` in this environment. | Generate crisp biomechanical posture SVGs directly from `solveRiderPose()` and pair them with verified CC-licensed portraits. |

---

## 6. Verification Playbook (Automated + Visual QA)

Every biomechanical change must pass **both** gates:

### A. Automated Headless Tests (`npm test && npm run build`)
Key assertions in [riderBiomechanics.test.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/__tests__/riderBiomechanics.test.ts) and [cyclistAndGarage3D.test.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/__tests__/cyclistAndGarage3D.test.ts):
1. **Seated BDC knee extension** (`crankAngle = π`) within `136°–147°` and foot pitch within `13°–32°` across all 6 styles.
2. **Stand vs. Sprint separation**: `climb-stand` on hoods (`y > 0.82`), `torsoAngleDeg > 36°`; `sprint` in drops (`y < 0.78`), `torsoAngleDeg < 26°` (`>= 18°` flatter), `torsoPos.z` further forward (`> +0.04 m`), elbow `60°–120°`, bike roll `> 1.6×` standing climb.
3. **Constant bone & joint invariants** across all **6 styles × 6 postures**:
   - `dist(neckBasePos, neckTopPos) === neckLengthM` (`0.088 m`) and `neckTopPos.y > neckBasePos.y`.
   - `dist(clavicleStartPos, shoulderPos) === clavicleLengthM`.
   - `dist(shoulderPos, handPos) <= 0.500 m`.
   - All joint angles, positions, and quaternions strictly finite (`!NaN`).
4. **Geometry & rigging integrity**: outward normals (`meanDot > 0.7`), sleek shoe bounding box (`0.22–0.25 m`), dynamic cleat rotation (`> 28.6°` p2p), locked ankle/sock continuity (`< 1 mm`), strictly disjoint `cyclistBody` vs `cyclistApparel` meshes, and synced GPU muscle morph targets.

### B. Live Browser Visual QA Checklist (`http://localhost:5173/` → Garage)
Inspect screenshots directly via `read_file`—**never trust unit tests alone for visual realism**:
- **Side Profile (`Cruise`)**: Leg length looks natural vs. 700c frame triangle; shoes look sleek relative to cranks; knee clears top tube cleanly.
- **Side Profile (`Stand`)**: Upright chest, hands cleanly on hoods, relaxed elbows, hips hovering just forward of saddle nose.
- **Side Profile (`Sprint`)**: Hands deep in drops, flat crouched back (`~10°–20°`), saddle visibly clear behind glutes, neck curves smoothly out of jersey collar with zero clipping.
- **Rear 3/4 Profile (`Sprint`)**: Noticeable lateral bike whip underneath a centered head/torso, flared leverage elbows, seamless clavicle-to-shoulder bridge.
- **UI**: All 6 posture pills (`Cruise`, `Climb`, `Stand`, `Sprint`, `Aero Tuck`, `Off-Bike`) sit cleanly on one row; Style card portraits + stage portrait badge load with `HTTP 200` and frame faces cleanly.

---

## 7. Recipe for Future Iterations

- **Adding a new Pro Archetype (`RiderStyleProfile`)**:
  1. Collect side-profile + front-profile references and note view constraints in `PRO_BIOMECHANICS_STUDY.md`.
  2. Download the newest CC/CC0 Wikimedia Commons portrait, visually verify, crop `256×256` to `public/images/pros/<slug>.jpg`, and add attribution.
  3. Append profile parameters to `RIDER_STYLE_CATALOG` (`src/data/riderStyles.ts`) and generate matching biomechanical SVG (`./images/styles/<id>.svg`).
  4. Run `npm test && npm run build` (all 6×N posture invariants run automatically) + visual QA in Garage.
- **Adding a new Posture (e.g., TT Aero Bars, Gravel, Out-of-Saddle Attack)**:
  1. Add a separate blend factor in `RiderPoseBlendState` / `RiderPose` (`riderPose.ts`) rather than overloading an existing posture.
  2. Define explicit grip contact coordinates in `GRIP_CONTACTS` and corresponding `computePostureCdaMultiplier` value in `physicsEngine.ts`.
  3. Verify `neckTopPos.y > neckBasePos.y` and `dist(shoulder, hand) <= 0.500 m` across all styles and crank angles.
  4. Add a concise single-row Garage pill and side/rear visual QA assertions.
- **Upgrading to glTF / Skinned Meshes later**:
  - Keep `solveRiderPose()` untouched as the kinematic brain—retarget `torsoRot`, `neckBasePos→neckTopPos`, `clavicleStart→acromionPos`, `scapulaMed→acromion/inf`, `arm/leg IK` vectors, and `footRot` directly onto humanoid skeleton bones, preserving all `fitter.bike` angles, physics coupling, and unit tests.

---

## 8. Completed Iteration Log: Hip & Pelvic Osteology (P0–P3 Resolved)

All 6 gaps from our hip bone anatomy audit are now implemented and verified:
1. **P0 — Mid-HJC Elevation & Sculpted Saddle Cradle**: Raised Mid-HJC to `0.946 + saddleCompY` (`+54.5 mm` above `0.8915 m` saddle deck) with sculpted `buildCyclistPelvisGeometry` (`-0.049 m` bare / `-0.0535 m` bib floor), eliminating saddle/rail clipping across `Cruise`, `Climb`, and `Tuck`.
2. **P0 — Rigid-Body Pelvis FK**: `hipPos` (`±84 mm`, constant `0.168 m` width across all 6×6 postures), `sacrumPos` (dorsal `L5–S1`), and `ischialPos` now move deterministically with `(torsoPos, torsoRot)`, including in-phase BDC pelvic obliquity.
3. **P1 — Greater Trochanter & Matched Glutes/Hip Cap**: Added `trochanterPos` (`~39.8 mm` lateral femoral-neck offset), proximal thigh trochanteric flare, femur-rotated `bibHipCap` (`0.060 m`), and matched `bodyGlute` (`0.054 m`) / `bibGlute` (`0.0585 m`).
4. **P1 — Anterior Pelvic Tilt & `SPINE_LUMBAR_U = 0.24`**: Shifted lumbar pivot closer to `L5–S1` and shifted aero-tuck flexion toward anterior pelvic rotation.
5. **P2 — 3D 2-Bone Leg IK (`solveLegIK3D`)**: Preserves exact 3D thigh/shin bone lengths across `±10–12°` lateral sprint bike whip.
6. **P3 — Style-Synced Saddle Height**: `vSeatTop`, `bikeSaddle`, rails, and `seatClamp` track `saddleCompY` across all frames and pro styles.
