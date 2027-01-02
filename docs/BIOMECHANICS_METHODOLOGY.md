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
   ├──► src/engine3d/cyclist/createCyclistRig3D.ts ── Binds RiderPose to body, apparel & optional .glb avatar
   │       ├── cyclistBody.ts                  ── Unified 21-bone SkinnedMesh (bodyTorso, 13 GPU morphs)
   │       ├── cyclistApparel.ts               ── Unified 8-bone jerseyShell, 5-bone bibShortsShell, socks, 236mm shoes, gloves
   │       ├── headAndHelmet.ts                ── Sculpted head, helmet, shield eyewear, hair/ears attachments
   │       ├── meshPrimitives.ts               ── Parametric lofted muscles, shoes, feet, neck, clavicle
   │       ├── humanoidBoneDriver.ts           ── 21-bone canonical + up to 30 optional finger phalanx retargeter (10 min core)
   │       ├── glbCharacterLoader.ts           ── Draco/Meshopt .glb character loader + binary 21-bone rig template exporter
   │       └── glbRigLoader.ts                 ── Rideable humanoid attach with AnimationMixer fallback for static .glb
   └──► src/components/Modals/GarageModal.tsx  ── 360° turntable, live joint angles, posture bar, pro portraits, pinned-stage listbox & Avatar tab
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
  - `GRIP_CONTACTS` (`rotYSign` / `rotZSign` multiplied by arm side `s = -1` right / `+1` left):
    - `tops` (seated `climb`): `(±0.145, 0.852, 0.440)`, `rotX: 0.34`, `rotYSign: 0.12`, `rotZSign: -0.14`, `wrapTightness: 1.0` — flat pronated palm-down wrap over the horizontal cross-bar.
    - `hoods` (`cruise` / `climb-stand`): `(±0.194, 0.882, 0.488)`, `rotX: -0.06`, `rotYSign: -0.08`, `rotZSign: -1.16`, `wrapTightness: 0.82` — neutral ~66° handshake inward wrap around the STI hood & brake lever.
    - `aero-hoods`: `(±0.188, 0.882, 0.502)`, `rotX: 0.22`, `rotYSign: -0.14`, `rotZSign: -0.94`, `wrapTightness: 0.74` — ~54° semi-pronated drape over the hood horn for horizontal aero forearms.
    - `drops` (`sprint` / drop `tuck`): `(±0.204, 0.720, 0.472)`, `rotX: -0.12`, `rotYSign: -0.06`, `rotZSign: -1.48`, `wrapTightness: 1.0` — ~85° vertical hammer inward wrap around the longitudinal drop tube.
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
  - 2-bone arm IK solves from true GH `shoulderPos` to the articulated **radiocarpal wrist joint** (`bodyWristR/L`, offset `26 mm` behind palm center along hand local `-Z`) using calibrated de Leva (1996) skeletal joint-center lengths (`GH → EJC → WJC`, distinct from surface Acromion-to-Wrist `armLengthCm` ~`4.7 cm` above `GH`): **`0.291 m` upper + `0.257 m` forearm = `0.548 m`** at the `180 cm` male baseline (`armScale = 1.0`), scaling proportionally via `armScale` to **`0.262 m` upper + `0.231 m` forearm = `0.493 m`** for the `165 cm` female default (`53.5 cm` surface `armLengthCm`). Every posture × style × crank angle MUST keep `dist(shoulderPos, wristPos) <= upperArmLenM + forearmLenM`.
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
- **Canonical 21-Bone + 30-Finger Rig Configuration ([humanoidBoneDriver.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/engine3d/cyclist/humanoidBoneDriver.ts)):**
  - `mapHumanoidBones()` strips namespace prefixes (`mixamorig:`) and leading exporter tags (`mixamorig\d*_?`, `armature_`, `rig_`, `def_`, `org_`, `mch_`, `bip\d*_?`, `cc_base_`), normalizes `[.\-\s]+` to `_`, and maps any `velovista`, `mixamo`, `blender`/Rigify, or `generic` rig onto **21 canonical humanoid bone slots**.
  - **Minimum to ride (`isRideableHumanoid`):** **10 bones** — `pelvis`, at least one spine bone (`lumbar` or `thoracic`), both `hipR`/`hipL`, both `kneeR`/`kneeL`, both `upperArmR`/`upperArmL`, and both `elbowR`/`elbowL`.
  - **Spine & Head (5 slots):**

    | # | Slot | Required? | VeloVista Name | Mixamo Example | Blender / Rigify Aliases |
    | --- | --- | --- | --- | --- | --- |
    | 1 | `pelvis` | **Yes** | `bodySpinePelvis` | `mixamorigHips` | `hips`, `pelvis`, `hip`, `root_hips` |
    | 2 | `lumbar` | *One of 2 or 3* | `bodySpineLumbar` | `mixamorigSpine` | `spine`, `spine_01`, `spine1`, `lumbar`, `abdomen` |
    | 3 | `thoracic` | *One of 2 or 3* | `bodySpineThoracic` | `mixamorigSpine2` | `spine2`, `spine_02`, `spine_03`, `chest`, `upper_chest`, `thoracic`, `thorax` |
    | 4 | `neck` | Optional | `bodyNeck` | `mixamorigNeck` | `neck`, `neck_01`, `cervical` |
    | 5 | `head` | Optional | `bodyHead` | `mixamorigHead` | `head`, `headtop_end` |

  - **Arms & Hands (10 slots — Right & Left):**

    | # | Slot | Required? | VeloVista Name | Mixamo Example | Blender / Rigify Aliases |
    | --- | --- | --- | --- | --- | --- |
    | 6–7 | `clavicleR` / `clavicleL` | Optional | `bodyClavicleR` / `L` | `RightShoulder` / `LeftShoulder` | `shoulder.R/L`, `clavicle.R/L`, `collar.R/L` |
    | 8–9 | `upperArmR` / `upperArmL` | **Yes** | `bodyUpperArmR` / `L` | `RightArm` / `LeftArm` | `upper_arm.R/L`, `arm.R/L` |
    | 10–11 | `elbowR` / `elbowL` | **Yes** | `bodyElbowR` / `L` | `RightForeArm` / `LeftForeArm` | `forearm.R/L`, `lower_arm.R/L`, `elbow.R/L` |
    | 12–13 | `wristR` / `wristL` | Optional* | `bodyWristR` / `L` | `RightHand` / `LeftHand` | `wrist.R/L`, `hand.R/L` |
    | 14–15 | `handR` / `handL` | Optional* | `bodyHandR` / `L` | `RightHand` / `LeftHand` | `hand.R/L`, `handpalm.R/L` |

  - **Legs & Feet (6 slots — Right & Left):**

    | # | Slot | Required? | VeloVista Name | Mixamo Example | Blender / Rigify Aliases |
    | --- | --- | --- | --- | --- | --- |
    | 16–17 | `hipR` / `hipL` | **Yes** | `bodyHipR` / `L` | `RightUpLeg` / `LeftUpLeg` | `thigh.R/L`, `upleg.R/L`, `upper_leg.R/L`, `hip.R/L` |
    | 18–19 | `kneeR` / `kneeL` | **Yes** | `bodyKneeR` / `L` | `RightLeg` / `LeftLeg` | `shin.R/L`, `calf.R/L`, `lower_leg.R/L`, `knee.R/L` |
    | 20–21 | `ankleR` / `ankleL` | Optional | `bodyAnkleR` / `L` | `RightFoot` / `LeftFoot` | `foot.R/L`, `ankle.R/L` |

  - *\*On Mixamo/Blender rigs without a separate palm bone, `RightHand`/`LeftHand` maps cleanly to both `wrist` and `hand`.*
  - **Optional Finger Phalanx Bones (up to 30 additional bones; `21–51` total driven):**
    - `parseFingerBoneName()` automatically discovers `Index`, `Middle`, `Ring`, `Pinky` (`little`), and `Thumb` phalanges at levels `1`, `2`, and `3` on both hands (e.g., Mixamo `mixamorigRightHandIndex1..3` / `mixamorigLeftHandThumb1..3`, Blender/Rigify `DEF-f_index.01..03.R` / `DEF-thumb.01..03.L`, `finger_middle_03_r`), skipping `4` fingertip end-bones.
    - For example, Three.js's sample `Soldier.glb` maps **`21/21` core humanoid slots + `27` finger bones** (`48` driven bones out of `49` total skeleton bones).
  - **External `.GLB` Retargeting & Hand-Wrap Invariants:**
    - **Preserve non-Bone parent transforms:** Never call `skeleton.pose()` on freshly loaded external GLTFs (Mixamo `Armature` / `Character` nodes carry `scale = 0.01` and `rotation.x = ±π/2`).
    - **Auto-scale & live stature rescaling:** Scales via `root.scale.multiplyScalar(...)` (clamped `[0.005, 200]`) matching `thighLengthM + shinLengthM`. Switching Styles invokes `setStature(thighLengthM, shinLengthM)` in place (rescaling `torsoLen`, limb lengths, `extPalmLen`, and `report.scaleFactor` with zero reload/flicker).
    - **Auto-flip `-Z`-facing rigs:** Measures `hipL.x < hipR.x` strictly inside `root.parent` (`riderGroup`) local space (so turntable spin never false-triggers) and rotates `root.rotation.y += π` (`flippedFacing: true`, e.g., `Soldier.glb`).
    - **Mid-HJC anchor & spine curvature split:** Anchors `0.5 × (hipR + hipL)` onto `pose.torsoPos` (`< 2 mm` drift, solving Mixamo's ~8–10 cm elevated `Hips` offset). Splits sagittal spine curvature around the chord already matched by `qSpineSwing` (`-0.45 × sagCurveRad` on `pelvis`, `0.55×` on `lumbar` and `thoracic`) to avoid upper-back double-bend. Applies external head gaze lift (`-0.12 × (1 - offbikeFactor) - 0.08 × (sprintFactor + descentTuckFactor)`).
    - **Auto-reach forward spine lean:** When `pose.offbikeFactor < 0.5` and `dist(actualShoulder, wristTarget) > 0.96 × (extUpperArmLen + extForearmLen)`, leans `qTorsoDelta` forward around `+X` (clamped `≤ 0.42 rad`), re-applies spine/clavicles, and re-anchors `Mid-HJC` before solving 2-bone arm IK.
    - **Palm-centered wrist target & basis alignment:** Measures `extPalmLen = clamp(0.52 × dist(wrist, middle1), 0.032, 0.078)` (fallback `0.045`), pulls wrist IK targets back to `handPos − extPalmLen × vGripFwd + 0.018 × vGripUp` (blended back to `wristPos` off-bike) so the palm center lands directly on the bar/hood/drop tube, and aligns the wrist using orthonormal `restHandBasisInv → handRot` basis (preserving inward roll around hoods/drops and flat wrap on tops).
    - **Automatic finger grip curling:** Curls each phalanx around `localCurlAxis = bindWorldQ⁻¹ × normalize(cross(fingerDir, palmRef))` (using `(0, -1, 0)` for fingers and normalized `(0, -1, -0.35)` for thumb opposition) by angles scaled by `wrap = (1 - offbikeFactor) × (0.78 + 0.35 × gripWrapTightness)` (`0.78 / 1.08 / 0.88 rad` base fingers; `0.48 / 0.58 / 0.44 rad` base thumbs).

---

## 4. Posture Taxonomy & Auto-Routing Rules

VeloVista models **6 distinct postures** (plus `'auto'` telemetry routing in [riderPose.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/core/dynamics/riderPose.ts) and [physicsEngine.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/services/physicsEngine.ts)):

| Preset ID | Garage Pill | Hand Grip | Torso Back Angle | Pelvis Offset (vs. Cruise) | Lateral Bike Sway | Physics CdA Mult | Auto-Trigger |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `cruise` | **Cruise** | `style.cruiseGrip` (`hoods` / `aero-hoods`) | `~25°–32°` | Baseline (`y≈0.915`, `z≈-0.23`) | Minimal | `1.00×` | Default seated riding |
| `climb` | **Climb** | `style.climbGrip ?? 'tops'` (flat palm-down on horizontal tops) | Slightly more upright | Anterior (`+climbHipShiftZ`) | Minimal | `1.08×` | `gradePct > 3%`, seated *(guarded off during standing climb/sprint)* |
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
| **Overly long legs & bunched knees** | Earlier `thigh/shin = 0.43/0.42 m` (`0.85 m` total) exceeded our 700c bike frame scale. | Calibrated to `0.401–0.417 / 0.381–0.397 m` against `fitter.bike` overlays + osteological Mid-HJC height (`136°–147°` BDC knee). |
| **`skeleton.pose()` wiping Mixamo `Armature`** | `THREE.Skeleton.prototype.pose()` overwrites root bones whose parent is a non-Bone `Group` (`scale = 0.01`, `rotation.x = ±π/2`), causing `Michelle.glb` / `Xbot.glb` to scale 100× or explode. | Never call `skeleton.pose()` on loaded external GLTFs; calibrate bind transforms directly from `matrixWorld` in `riderGroup` space and rescale with `multiplyScalar`. |
| **Mixamo `Hips` offset from saddle** | `mixamorigHips` sits ~8–10 cm above `LeftUpLeg`/`RightUpLeg`, floating/offsetting external avatars off the saddle. | Anchor **Mid-HJC** (`0.5 × (hipR + hipL)`) directly onto `pose.torsoPos` (`< 2 mm` drift) instead of anchoring `pelvis`. |
| **False `-Z` facing flip under turntable spin** | Comparing `hipL.x < hipR.x` in world space misfired whenever Garage rotated the rig past 90°. | Transform `hipL`/`hipR` into `root.parent` (`riderGroup`) local space via `worldToLocal()` before checking facing. |
| **Upper-back double-bend & downward visor gaze on external rigs** | Applying full `lumbarRot.x + thoracicRot.x` on top of `qSpineSwing` (which already covers `neckBase - torsoPos`) over-hunched `Soldier.glb` by ~12° in Sprint. | Split sagittal curvature (`-0.45×` pelvis, `0.55×` lumbar/thoracic) and add external head gaze lift (`-0.12` riding, `-0.08` extra in sprint/tuck). |
| **Palm overshoot & flat sideways hands on external rigs** | Placing Mixamo `Hand` directly at `wristPos` pushed fingers 6–8 cm past the bar; T-pose hands bind along `±X` so raw `ap.handRot` turned palms sideways and left fingers flat. | Pull wrist target back by `extPalmLen` so palm center hits `handPos`, align via `restHandBasisInv → handRot` (`tops`/`hoods`/`aero-hoods`/`drops`), and curl up to 30 finger phalanges around `localCurlAxis`. |
| **Chunky oversized shoes** | `270 mm` shoe shell looked disproportionately huge against the crank & frame. | Scaled bare foot to `228 mm`, shoe shell to `236 mm`, and matched BOA dials/sole/collar/ankle pivot `(0, 0.056, -0.106)`. |
| **Neck clipping into chest during sprints** | Rigid `CylinderGeometry` neck was a child of the head group with fixed tilt. | Built standalone `buildCyclistNeckGeometry()` (`bodyNeck`) in body space, aligned `C7/T1 → Occiput` (`88 mm`) with independent skull gaze rotation. |
| **Standing elbows straight (`142°`) / over-reaching** | Raising `hipBaseY` by `+0.088 m` while hands dropped `-0.166 m` to the drops stretched shoulders beyond comfort. | Separate `climbStandFactor` (`+0.032 m` Y, hoods) from `sprintFactor` (`+0.008 m` Y, forward `+0.252 m` Z, drops); enforce `dist(shoulder, hand) <= 0.500 m` across all 6×6 combos. |
| **Missing upper-body sprint motion** | Arms attached directly to fixed torso shoulders with no shoulder girdle. | Added constant-length `SC → Clavicle → Shoulder` chain (`bodyClavicleR/L`, `jerseyClavicleR/L`) with coupled thoracic yaw/roll and asymmetric pull/brace heave. |
| **Garage overlay wiped by WebGL mount** | `stageRef` runs `container.innerHTML = ''` on mount. | Wrap `div.garage-preview-stage` in a sibling `.garage-stage-wrap` container and mount React overlays (`.garage-stage-portrait`) outside `stageRef`. |
| **`tsc --noEmit` failing on Vitest files** | No `@types/node` in app tsconfig; `node:fs` / `process` inside `src/__tests__/*.test.ts` breaks `npm run build`. | Keep test files pure TypeScript with zero Node-only imports. |
| **Wikimedia Commons `429` & Python SSL errors** | macOS Python lacked CA bundle; rapid search loops tripped burst rate limits. | Use `curl` (system trust store), descriptive `User-Agent`, and single pipe-separated `titles=` metadata queries with polite delays. |
| **`image-generator` unavailable** | Returned `no image generation models available` in this environment. | Generate crisp biomechanical posture SVGs directly from `solveRiderPose()` and pair them with verified CC-licensed portraits. |
| **Out-of-sync standing/sprint bike swing & upper-body fight** | `-sin(crankAngle)` lagged BDC by 90°, and sprint spine/clavicle waves on `sin(crankAngle)` fought the bike lean. | Drive `bikeRoll` & standing `rockX` with `standSwayWave = cos(effectiveCrankAngle + 0.18)` (opposite the BDC foot) and lock standing/sprint torso yaw/roll, spine twist/bend, and `pullSign` to `standCounterWave = -standSwayWave` (`r < -0.95` full-revolution anti-correlation). |
| **Oversized arms, thin pinched elbow & bulbous forearm on `.GLB` avatars** | Placing surface Acromion-to-Wrist `armLengthCm` onto `DEF-upper_arm` double-counted the `4.5–4.9 cm` Acromion-to-GH offset, and earlier radial scaling pinched distal upper arm (`15.9 cm` circ) above a wide forearm belly (`19.5 cm` female / `33.7 cm` male). | Calibrate `GH → EJC → WJC` to de Leva joint-center lengths (`29.1 / 25.7 cm` male, `26.2 / 23.1 cm` female with `79.57 cm` leg sum → `1.000×` scale), apply a `C¹` elbow-bisector radial taper + `0.35×` forearm `armFlex` attenuation, and enforce GLB bone-length, 30-finger alignment, and diameter-ratio guards. |

---

## 6. Verification Playbook (Automated + Visual QA)

Every biomechanical change must pass **both** gates:

### A. Automated Headless Tests (`npm test && npm run build`)
Key assertions in [riderBiomechanics.test.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/__tests__/riderBiomechanics.test.ts), [bikeFitSizing.test.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/__tests__/bikeFitSizing.test.ts), [cyclistAndGarage3D.test.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/__tests__/cyclistAndGarage3D.test.ts), and [glbCharacterLoader.test.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/__tests__/glbCharacterLoader.test.ts) (**20/20 files, 213/213 tests passing** across the full suite):
1. **Seated BDC knee extension** (`crankAngle = π`) within `136°–147°` and foot pitch within `13°–32°` across all 6 styles.
2. **Stand vs. Sprint separation**: `climb-stand` on hoods (`y > 0.82`), `torsoAngleDeg > 36°`; `sprint` in drops (`y < 0.78`), `torsoAngleDeg < 26°` (`>= 18°` flatter), `torsoPos.z` further forward (`> +0.04 m`), elbow `60°–120°`, bike roll `> 1.6×` standing climb.
3. **Constant bone & joint invariants** across all **6 styles × 6 postures**:
   - `dist(neckBasePos, neckTopPos) === neckLengthM` (`0.088 m`) and `neckTopPos.y > neckBasePos.y`.
   - `dist(clavicleStartPos, shoulderPos) === clavicleLengthM`.
   - `dist(shoulderPos, handPos) <= 0.500 m`.
   - All joint angles, positions, and quaternions strictly finite (`!NaN`).
4. **Geometry & rigging integrity**: outward normals (`meanDot > 0.7`), sleek shoe bounding box (`0.22–0.25 m`), dynamic cleat rotation (`> 28.6°` p2p), locked ankle/sock continuity (`< 1 mm`), strictly disjoint `cyclistBody` vs `cyclistApparel` meshes, and synced GPU muscle morph targets.
5. **21-bone + 30-finger `.GLB` retargeting (`glbCharacterLoader.test.ts`, 7 tests)**: multi-convention mapping (`velovista`/`mixamo`/`blender`/`unrigged`), full binary `.glb` export→load→attach round-trip, Mixamo `Armature`/`Character` non-Bone transform preservation (`scale = 0.01`, `rotation.x = ±π/2`), `-Z`-facing auto-flip & turntable spin invariance, short-torso/short-arm auto-reach forward lean, live `setStature` rescaling across Styles with non-destructive detachment, palm-center contact `< 22 mm` on `handPos`, and explicit grip orientation + finger curl checks for `tops` (palm down `y < -0.85`), `hoods` (palm inward `|x| > 0.75`), and `drops` (palm strictly inward `|x| > 0.90`).

### B. Live Browser Visual QA Checklist (`http://localhost:5173/` → Garage)
Inspect screenshots directly via `read_file`—**never trust unit tests alone for visual realism**:
- **Side Profile (`Cruise`)**: Leg length looks natural vs. 700c frame triangle; shoes look sleek relative to cranks; knee clears top tube cleanly.
- **Side Profile (`Stand`)**: Upright chest, hands cleanly on hoods, relaxed elbows, hips hovering just forward of saddle nose.
- **Side Profile (`Sprint`)**: Hands deep in drops, flat crouched back (`~10°–20°`), saddle visibly clear behind glutes, neck curves smoothly out of jersey collar with zero clipping.
- **Rear 3/4 Profile (`Sprint`)**: Noticeable lateral bike whip underneath a centered head/torso, flared leverage elbows, seamless clavicle-to-shoulder bridge.
- **UI**: All 6 posture pills (`Cruise`, `Climb`, `Stand`, `Sprint`, `Aero Tuck`, `Off-Bike`) sit cleanly on one row; all 5 Garage tabs (`Bikes`, `Wheels`, `Apparel`, `Style`, `Avatar`) fit on one row; scrolling the recessed **listbox** keeps the 3D stage, posture pills, and joint-angle strip pinned with `0 px` drift (resetting `scrollTop = 0` on tab switch); Style card portraits + stage portrait badge load with `HTTP 200` and frame faces cleanly.
- **Custom `.GLB` Avatar (`Garage → Avatar`)**: Upload `Soldier.glb` / `Xbot.glb` / `Michelle.glb` and verify the bone/finger/scale badge (e.g. `21/21 bones · mixamo · 27 fingers · scale 0.90×`), instant zero-flicker Style rescaling, forward visor gaze in `Sprint`, and distinct hand wraps across **Climb** (tops), **Cruise** (hoods), and **Sprint** (drops).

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
- **Authoring & Importing 21-Bone (+ 30-Finger) `.GLB` Avatars**:
  1. Export the canonical bind-pose template (`velovista-cyclist-rig.glb`) from **Garage → Avatar → Export .GLB Rig Template** to sculpt or retopologize in Blender while keeping `bodySpinePelvis`–`bodyHandL` names intact.
  2. Alternatively, import any Mixamo (`mixamorig*`) or Blender/Rigify (`DEF-*`) humanoid `.glb` (minimum 10 core bones; 21 core + up to 30 finger phalanges recommended for full clavicle, head/POV, foot ankling, and handlebar finger-wrap support). Draco and Meshopt compression are supported natively (`public/draco/`).
  3. Keep `solveRiderPose()` untouched as the kinematic brain — `humanoidBoneDriver.ts` adapts any external rig directly to `RiderPose`, preserving all `fitter.bike` angles, physics coupling, and unit tests.

---

## 8. Completed Iteration Log: Hip & Pelvic Osteology (P0–P3 Resolved)

All 6 gaps from our hip bone anatomy audit are now implemented and verified:
1. **P0 — Mid-HJC Elevation & Sculpted Saddle Cradle**: Raised Mid-HJC to `0.946 + saddleCompY` (`+54.5 mm` above `0.8915 m` saddle deck) with sculpted `buildCyclistPelvisGeometry` (`-0.049 m` bare / `-0.0535 m` bib floor), eliminating saddle/rail clipping across `Cruise`, `Climb`, and `Tuck`.
2. **P0 — Rigid-Body Pelvis FK**: `hipPos` (`±84 mm`, constant `0.168 m` width across all 6×6 postures), `sacrumPos` (dorsal `L5–S1`), and `ischialPos` now move deterministically with `(torsoPos, torsoRot)`, including in-phase BDC pelvic obliquity.
3. **P1 — Greater Trochanter & Matched Glutes/Hip Cap**: Added `trochanterPos` (`~39.8 mm` lateral femoral-neck offset), proximal thigh trochanteric flare, femur-rotated `bibHipCap` (`0.060 m`), and matched `bodyGlute` (`0.054 m`) / `bibGlute` (`0.0585 m`).
4. **P1 — Anterior Pelvic Tilt & `SPINE_LUMBAR_U = 0.24`**: Shifted lumbar pivot closer to `L5–S1` and shifted aero-tuck flexion toward anterior pelvic rotation.
5. **P2 — 3D 2-Bone Leg IK (`solveLegIK3D`)**: Preserves exact 3D thigh/shin bone lengths across `±10–12°` lateral sprint bike whip.
6. **P3 — Style-Synced Saddle Height**: `vSeatTop`, `bikeSaddle`, rails, and `seatClamp` track `saddleCompY` across all frames and pro styles.

---

## 9. Completed Iteration Log: Unified 21-Bone `SkinnedMesh`, 21+30 Bone `.GLB` Retargeting & Grip-Specific Hand Wrap

1. **Unified Procedural Rig (`a2bf377`)**: Merged head, neck, torso, shoulders, arms, hands, pelvis, thighs, knees, calves, ankles, and feet into one watertight 21-bone `SkinnedMesh` (`bodyTorso`, `13` GPU morphs), paired with an 8-bone `jerseyShell` and 5-bone `bibShortsShell`.
2. **Multi-Convention 21-Bone + 30-Finger `.GLB` Loader (`humanoidBoneDriver.ts`, `glbCharacterLoader.ts`, `glbRigLoader.ts`)**: Added Draco/Meshopt `.glb` loading, binary `.glb` rig template export, 21-slot canonical bone mapping (`10` minimum required), up to `30` optional finger phalanges, non-Bone `Armature`/`Character` preservation, `riderGroup`-local `-Z`-facing auto-flip, `Mid-HJC` saddle anchoring, split spine curvature, external head gaze lift, auto-reach forward lean, and live `setStature` rescaling with Garage caching.
3. **Grip-Specific Hand Wrap (`tops` / `hoods` / `aero-hoods` / `drops`)**: Added `'tops'` for seated `climb` (guarded off during standing climbs/sprints), full handshake/hammer `handRot` orientations, palm-center wrist pullback (`extPalmLen`), and grip-modulated finger/thumb curling (`gripWrapTightness`).
4. **Garage `Avatar` Tab & Pinned-Stage Listbox**: Moved Custom `.GLB` Avatar controls into a dedicated 5th **Avatar** tab (showing bone, convention, finger count, and scale badge) and wrapped catalog items in a recessed scrollable `role="listbox"` so the 3D stage, posture pills, and joint-angle strip remain continuously visible while scrolling.

---

## 10. Completed Iteration Log: Anthropometric Bike Frame Sizing (`XS`–`XL`) & Dynamic Fit (`bikeFitSizing.ts`)

Calibrated to standard modern compact aero/all-round road-race geometry (`XS`–`XL`), `resolveBikeFit()` translates rider **height**, **leg length (inseam)**, and **arm length (surface Acromion → Wrist)** into synchronized 3D frame geometry, cockpit reach, LeMond saddle height, and biomechanical limb/torso scaling:

| Size | Height (cm) | Inseam (cm) | Stack / Reach (mm) | S:R | STA / HTA | Stem / Bar (mm) | Frame Class Reference |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **XS** *(female base)* | 158–168 | 73.0–78.0 | 495 / 368 | 1.35 | 75.0° / 70.8° | 90 / 360 | 48–50 cm Class · Compact Race |
| **S** | 168–176 | 78.0–82.5 | 520 / 377 | 1.38 | 74.5° / 71.9° | 100 / 370 | 51–52 cm Class · Race Fit |
| **M** *(male base)* | 176–183 | 82.5–87.0 | 552 / 392 | 1.41 | 74.0° / 73.0° | 115 / 386 | 54 cm Class · Standard Race |
| **L** | 183–190 | 87.0–91.5 | 565 / 395 | 1.43 | 73.7° / 73.5° | 120 / 390 | 56 cm Class · Tall Race |
| **XL** | 190–200 | 91.5–97.0 | 590 / 404 | 1.46 | 73.0° / 73.5° | 130 / 400 | 58–60 cm Class · Extended Race |

- **Proportion Tie-Breaking**: `inseam / height > 0.482` (`leggy`) biases size borders down for shorter reach (`+6 mm` spacer assist); `inseam / height < 0.454` (`long-torso`) biases up. `arm / height` tunes stem length (`±` around `0.33056`) and comfort spacers (`80–140 mm` stem clamp).
- **LeMond Saddle Height**: `0.883 × inseam` projected along the active frame's `seatTubeAngleDeg` plus proportional foot/ankle BDC stack compensation, moving both `hipBaseY/Z` and the 3D saddle/rails/clamp in lockstep.
- **Gender Defaults & Zero-Drift Baseline**: Male default **`180 / 84.5 / 59.5 cm`** (`Size M`) produces strictly `0` geometry deltas and `1.0×` limb scales. Female default **`165 / 77.0 / 53.5 cm`** (`Size XS`) enforces a `360 mm` handlebar width floor (`barHalfWidthM = 0.18 m`).
- **Parametric 3D Frames & `.GLB` Scaling**: `dualYAeroFrame.ts`, `standardFrames.ts`, `frames/index.ts`, `createCyclistRig3D.ts`, `riderPose.ts`, `GarageModal.tsx` (**Fit** tab), and `ThreeRoadStage.tsx` resize the frame triangle, front axle/wheelbase (keeping 700c `R = 0.339 m` constant), stem, handlebar width/reach/drop, saddle, grip contacts, and `.GLB` rider stature live.

---

## 11. Completed Iteration Log: 165 cm Female Overhaul, Foot/Arm Calibration & Stand/Sprint Whip Sync

1. **165 cm Female Cyclist Overhaul**: Resculpted `female-cyclist.blend` / `female-human-base.blend` → `public/models/cyclist/female-cyclist.glb` (`2.24 MB`, `10` meshes, `51` joints, `36` morphs, `17/17` materials) and procedural fallback head/hair to a `165.0 cm / 53 kg` pro climber reference: proportionate `21.5 cm` oval head with rebaked face textures, warm honey-blonde swept ponytail, raised collar/neck, `40.2 cm` rounded shoulders, closer-set narrow-base race-jersey chest drape, balanced `35.6 cm` hips, and aligned 30-bone finger rig (`0` inverted phalanges, `max_02_03_off = 2.39 mm`).
2. **Foot & Road-Shoe Calibration**: Calibrated male (EU 43: `27.1 cm` bare foot / `28.5 cm` shoe) and female (EU 38: `24.0 cm` bare foot / `25.4 cm` shoe) lengths across all source `.blend` files and compressed `.glb` exports, with BVHTree internal clearance checks and GLB test guards.
3. **de Leva Joint-Center Arm Lengths, Female Leg-Sum Alignment & `C¹` Radial Taper**: Replaced Acromion-length bone assignments with skeletal `GH → EJC → WJC` lengths in `male-cyclist.glb` (`29.10 + 25.70 = 54.80 cm`, `2.26 MB`, `16/16` materials), `female-cyclist.glb` (`26.20 + 23.10 = 49.30 cm`, `79.57 cm` leg sum for `0.9997×` runtime scale, `46.75 cm` `HJC → GH` trunk), `bikeFitSizing.ts`, `riderPose.ts`, and `humanoidBoneDriver.ts`. Applied a smooth `C¹` elbow-bisector radial taper + `0.35×` forearm `armFlexL`/`armFlexR` attenuation (female biceps `22.8 cm` → elbow `18.9 cm` → forearm 25% `18.0 cm` → mid-forearm `15.7 cm`; male biceps `35.1 cm` → elbow `27.6 cm` → forearm 25% `28.0 cm` → mid-forearm `25.0 cm`) guarded by per-gender `minDistalUaRatio` (`0.76` male / `0.82` female) and `forearm25Dia` checks in `glbCharacterLoader.test.ts`.
4. **Standing & Sprint Cadence-Whip Sync**: Phase-locked `bikeRoll` and standing `rockX` to `standSwayWave = cos(effectiveCrankAngle + 0.18)` so the bike swings opposite the pushing foot at BDC (`a = 0` Left BDC → bike right `-X`; `a = π` Right BDC → bike left `+X`), and locked standing/sprint `rideTorsoYaw`, `rideTorsoRoll`, `lumbarRot.y/z`, `thoracicRot.y/z`, and `buildArm`'s `pullSign` to `standCounterWave = -standSwayWave` (verified via 16-step full-revolution anti-correlation guard `r < -0.95` in `riderBiomechanics.test.ts`).
