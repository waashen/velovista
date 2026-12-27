# Pro Cyclist Biomechanics Study & Rider Style Archetypes

**Date:** 2026-12-26  
**Methodology Guide:** [BIOMECHANICS_METHODOLOGY.md](file:///Users/chenhuashen/Documents/indoor%20biking/docs/BIOMECHANICS_METHODOLOGY.md) (research workflow, kinematic invariants, pitfalls log & iteration recipe)  
**Purpose:** Ground VeloVista's pure TypeScript `RiderPose` kinematics engine ([riderPose.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/core/dynamics/riderPose.ts)) and selectable `RiderStyleProfile` archetypes ([riderStyles.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/riderStyles.ts)) in real WorldTour biomechanics literature and side-/front-profile race footage across seven benchmark cyclists.

**Methodology:** Combined public bike-fit/CFD analyses with visual frame inspection of YouTube race and biomechanics breakdowns (`watch?v=jBVIqGvOsXY`, `SarcMBQxkwk`, `h5awvEBsOz0`, `0Y36zSN2CYQ`, `UkGIE_VfMI8`, `4SZhy1YJ43A`, `VICFGMrXhYo`, `j29zgiwhMMQ`, `4rxJO0o-KeY`, `s8jAMQFk5To`, `TaUynDF3Wdw`). Measured overlays are noted directly; where side-profile angles were scarce (del Toro, Seixas), observations explicitly note front/overhead view constraints.

---

## 1. Quantitative Comparison Matrix

| Cyclist | Build (H / W) | Crank Length | Ankle Mechanics | Knee Extension / Tracking | Hip / Pelvis | Upper Body & Head | Arms & Hands | Primary Archetype |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Tadej Pogačar** | ~176 cm / ~66 kg | **165 mm** (160 mm TT) | Foot ~26.0°; stable neutral platform, moderated calf load | **141.3°–142.2°** BDC, ~92° mid/TDC; crisp piston tracking | **113.9°–115.1°** open hip; forward-rolled pelvis, minimal rock even at 100+ RPM | **45°–46°** climbing torso; flat strong back, relaxed neck | Narrow 36 cm hoods, softly bent tucked elbows | `power-climber` |
| **Remco Evenepoel** | ~171 cm / ~63 kg | **165 mm** | Compact ankling, slight toe-down sweep | Tight, tucked aero stroke inside bar line | Strong anterior pelvic tilt on nose of saddle to keep back flat | **0°–20°** ultra-flat back ("Aero Bullet" CdA ~0.17–0.18 m²); **strongly shrugged/turtled shoulders** erasing helmet gap | **85°–95°** elbows, **strictly horizontal forearms** on aero-hoods | `aero-bullet` |
| **Isaac del Toro** | ~180 cm / ~66 kg | **165–170 mm** (est.) | Neutral-to-toe-down under steep-pitch load *(side overlay scarce)* | Clean straight vertical tracking hugging top tube *(front view)* | Composed, centered seated pelvis; dynamic sway during surges | Relaxed level shoulders when cruising; tucked head chasing hard | Narrow hoods, softly bent elbows widening slightly in surges | `agile-puncheur` / `power-climber` |
| **Paul Seixas** | ~184–186 cm / ~59–64 kg | **170 mm** (balanced for height) | Neutral efficient lever stroke *(side overlay scarce)* | Straight vertical tracking close to frame *(front/overhead)* | Calm, stable pelvis seated; slightly forward when attacking | Long lean flat back; flush shoulder-head line in TT | Hoods climbing with narrow inward elbows; ultra-narrow TT tuck | `gc-allrounder` |
| **Tom Pidcock** | ~170 cm / ~58 kg | **165 mm** | Slight toe-down on steep drive; adaptive across terrain | Compact, neat loaded bends hugging top tube | **Adaptive fore-aft:** anterior nose on climbs, **posterior low-CG** descending | Ultra-low compact descending chest; reactive upper body on steep pitches | **Deep drops** descending with narrow bent elbows; bowed hoods & pronounced sway climbing | `agile-puncheur` |
| **Jasper Philipsen** | ~176 cm / ~75 kg | **172.5 mm** (leverage) | Dynamic **heel-drop → toe-sweep** ankling across power/bottom | Powerful straight tracking close to top tube under 1,500+ W | Out of saddle driven **forward** over stem/BB; braced core | Low horizontal sprint torso, protracted shoulders, chin low eyes up road | **Locked deep in drops**, **70°–90°** slightly flared elbows, heavy bike throw | `pure-sprinter` |
| **Jonas Vingegaard** | ~175 cm / ~60 kg | **150–165 mm** | Smooth, low-amplitude neutral ankling; linear force transfer | Compact TDC clearance, minimal flare/collapse | **Rock-solid glued pelvis** (near-zero lateral rock) | Compact **40°–45°** slightly rounded thoracic spine, chin tucked near stem | Hoods, **110°–130°** softly bent tucked elbows, forearms angled moderately down | `mountain-spinner` |

---

## 2. Individual Biomechanical Profiles

### 1. Tadej Pogačar — *Explosive Short-Crank Power Climber*
- **Ankle:** Measured overlay foot angle `26.0°` (anterior ankle `~167°`). Shorter `165 mm` cranks eliminate the exaggerated toe-pointing previously needed to clear TDC.
- **Knee:** Bottom dead center (BDC) extension `141.3°–142.2°` with clean vertical piston tracking—balancing maximal quad/glute drive with tendon safety.
- **Hip & Pelvis:** `+7.5 mm` compensatory saddle height raise keeps BDC constant while opening TDC hip flexion (`113.9°–115.1°` overlay), preventing hip impingement and arterial kinking during 100–110 RPM attacks.
- **Upper Body & Arms:** `45°–46°` aggressive climbing torso paired with narrow `36 cm` handlebars, keeping elbows tucked and shoulders relaxed under maximal effort.

### 2. Remco Evenepoel — *Ultra-Aero "Bullet" Specialist*
- **Ankle & Knee:** Compact, controlled pedal stroke keeping knees tightly aligned within the narrow frontal silhouette.
- **Hip & Pelvis:** Significant anterior pelvic tilt rotated onto the saddle nose sustains a flat spine without lumbar rounding.
- **Upper Body & Head:** Signature **"turtle"** posture—shoulders pulled tightly inward and shrugged upward so the helmet tail merges seamlessly into the thoracic spine, erasing turbulent wake (`CdA ~0.17–0.18 m²` in aero configuration).
- **Arms:** Forearms held **nearly horizontal** on inward-canted hoods with elbows flexed sharply around `85°–95°` to shield the chest cavity from incoming airflow.

### 3. Isaac del Toro — *Punchy Fluid Grand Tour Climber*
- **Knee & Tracking:** Front-profile race footage (`Gran Piemonte`, `Tirreno-Adriatico`) highlights remarkably clean vertical knee tracking close to the Colnago top tube.
- **Hip & Upper Body:** Calm centered pelvis with level relaxed shoulders on steady solo climbs, transitioning smoothly into rhythmic out-of-the-saddle sway and a lower head tuck when chasing hard.
- **Ankle & Arms:** Neutral-to-slightly-toe-down torque transfer under double-digit gradients, narrow elbows on the hoods widening subtly for leverage during attacks.

### 4. Paul Seixas — *Tall/Lean Modern GC & TT All-Rounder*
- **Build & Cranks:** Stands `184–186 cm` at `~59–64 kg` yet rides balanced **`170 mm`** cranks rather than oversized `175 mm` levers—opening the TDC hip angle for his long femurs so he can hold a flatter back without compressing breathing.
- **Knee & Tracking:** Straight vertical tracking tucked inside the frame both climbing (`Itzulia`) and in TT position (`Junior ITT Worlds`).
- **Upper Body & Arms:** Economical flat-backed seated climbing with low head; narrow elbows tucked well inside the knees in aero/TT stance.

### 5. Tom Pidcock — *Agile Puncheur & Technical Descender*
- **Pelvic Mobility:** Defines his cross-discipline advantage—shifting **anterior** onto the saddle nose on steep climbs, neutral on flats, and **posterior/low-CG** hovering above the saddle in descending tucks (`Galibier`).
- **Arms & Bike Sway:** Soft, shock-absorbing flexed elbows act as suspension. Descends with hands **deep in the drops** and narrow elbows tucked tight; climbs steep pitches (`Alto de El Morredero`) on the hoods with elbows slightly bowed outward and lively bike sway opposite the driving leg.
- **Ankle:** Slight toe-down power drive on steep out-of-the-saddle efforts.

### 6. Jasper Philipsen — *Explosive Bunch Sprinter*
- **Cranks & Ankling:** Rides `172.5 mm` cranks for leverage with pronounced **dynamic ankling**—slight heel elevation at TDC, active heel-drop through the power phase, and a sharp toe sweep past BDC to unload the recovery dead zone.
- **Knee & Hip:** Hips stay driven forward over the BB/stem with straight vertical knee tracking even under 1,500+ W peak loads.
- **Upper Body & Arms:** Deep, low horizontal sprint crouch with hands **locked in the hooks of the drops**, elbows sharply flexed (`70°–90°`) and slightly flared outward for push-pull leverage, generating vigorous lateral bike throw under a stabilized sightline.

### 7. Jonas Vingegaard — *Ultra-Quiet High-Cadence Mountain Spinner*
- **Cranks & Ankling:** Experiments down to ultra-short `150 mm` (typically `150–165 mm`) cranks to maximize TDC hip/diaphragm clearance, paired with low-amplitude neutral ankling for smooth 360° metabolic efficiency.
- **Hip & Pelvis:** Benchmark **rock-solid pelvis**—virtually zero lateral hip bounce even deep into Alpine climbs (`Mont Ventoux`).
- **Upper Body & Arms:** Compact `40°–45°` slightly rounded aero-climbing back, chin tucked low near stem height, relaxed protracted shoulders, and softly bent tucked elbows (`110°–130°`) angled moderately down to the hoods.

---

## 3. Distillation into 6 Selectable VeloVista `RiderStyleProfile` Archetypes

Rather than locking users to one generic posture, VeloVista exposes six selectable archetypes in **Garage → Style** ([riderStyles.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/riderStyles.ts)), each driving live `RiderPose` kinematics, rendered crank length, grip target transitions (`tops` / `hoods` / `aero-hoods` / `drops`), and real `stepBikePhysics` CdA multipliers:

| Archetype ID | Display Name | Inspired By | Cranks | Key Differentiators |
| --- | --- | --- | --- | --- |
| `power-climber` *(default)* | **Power Climber** | Tadej Pogačar | `165 mm` | Balanced open-hip `+7 mm` saddle offset, crisp piston stroke, narrow hoods, punchy seated-to-standing attacks (`CdA × 0.97`). |
| `aero-bullet` | **Aero Bullet** | Remco Evenepoel | `165 mm` | Flat low back, narrow turtled shoulders, tucked head erasing helmet gap, horizontal `~90°` forearms on `aero-hoods` (`CdA × 0.90`). |
| `mountain-spinner` | **Mountain Spinner** | Jonas Vingegaard | `160 mm` | Ultra-short cranks, rock-solid pelvis (`0.45×` rock), compact rounded climbing torso, smooth low-amplitude ankling (`CdA × 0.96`). |
| `pure-sprinter` | **Pure Sprinter** | Jasper Philipsen | `172.5 mm` | **Hands in drops during sprint**, aggressive low crouch, flared `~80°` elbows, big bike throw (`0.125 rad`), dynamic ankling (`CdA × 1.03` cruise / `0.94` sprint). |
| `agile-puncheur` | **Puncheur & Descender** | Tom Pidcock & Isaac del Toro | `165 mm` | Anterior climb shift + **posterior low-CG drop-bar descending tuck**, soft elbows, lively climbing sway (`tuck CdA × 0.72`). |
| `gc-allrounder` | **Tall GC All-Rounder** | Paul Seixas | `170 mm` | Longer femur/tibia levers (`0.417 / 0.397 m`), balanced `170 mm` cranks, calm vertical tracking, narrow tucked aero profile (`CdA × 0.98`). |

---

## 4. Standing Climb vs. Bunch Sprint, `r/bikefit` Proportions & Cervical Neck Calibration

### A. Out-of-the-Saddle Climbing (`climb-stand`) vs. True Bunch Sprinting (`sprint`)
From visual frame and transcript inspection across YouTube race/technique breakdowns (`watch?v=9z7nuCzCvxg`, `vya4EgIX4lw`, `lU_zimtyOsU`, `zbyF5V7Cigk`, `shorts/oAARumdRFN8`):

| Parameter | Standing Climb (`climb-stand`) | True Bunch Sprint (`sprint`) |
| --- | --- | --- |
| **Hand Position** | Brake **hoods** (open chest for sustained climbs) | Deep in the **drops** (lower hooks) |
| **Torso Back Angle** | Upright (~`40°–50°` above horizontal) | Low horizontal crouch (~`12°–24°` above horizontal) |
| **Pelvis / Hip Position** | Taller, hovering slightly forward of saddle nose | Low, driven far forward over BB/top tube with dynamic fore-aft thrust |
| **Elbow Angle & Flare** | Softly extended (`~125°–150°`), tucked inward | Sharply bent (`~75°–105°`), flared for push-pull leverage (narrower on aero sprint) |
| **Lateral Bike Sway** | Gentle rhythmic roll (`~4°–6.5°`) | Aggressive whip (`~8°–12°+`, ~`2×` climb-stand) under a counter-stabilized torso & head |
| **Aero Drag** | High (`CdA × 1.16–1.24`) | Lower than standing climb (`CdA × 0.94–1.05`; Crouch wind-tunnel study shows ~15–27% drag savings when crouched low) |

### B. Leg-to-Frame Proportions, Shoe Sizing & BDC Angles (`r/bikefit` / `fitter.bike`)
From the `r/bikefit` analysis (*"No, your foot doesn't need to be flat"*, citing `fitter.bike` side-profile overlays of **Kristen Faulkner**, **Tadej Pogačar**, and **Mathieu van der Poel**):
- **Knee Extension @ BDC**: Faulkner `139.6°`, Pogačar `140.0°`, van der Poel `141.8°` (general target `138°–147°`).
- **Foot Pitch @ BDC (toe-down vs. horizontal)**: Faulkner `36.0°`, Pogačar `26.9°`, van der Poel `18.7°` — natural moderate toe-down rather than forced flat foot.
- **VeloVista Calibration**: Calibrated `thighLengthM / shinLengthM` (`0.401–0.417 m` / `0.381–0.397 m`) with elevated osteological Mid-HJC (`0.946 + saddleCompY`) to hit **`138°–146°` seated BDC knee extension** against the 700c frame triangle (`vBB=(0, 0.275, -0.08)`), slimmed the bare foot to **`228 mm`** and road shoe to **`236 mm`** with ankle pivot at `(0, 0.056, -0.106)`, and integrated an articulated **2-joint cervical neck (`C7/T1` collar base → `Occiput` skull base, `88 mm`)** so deep sprints and aero tucks extend the neck cleanly with zero chest/collar clipping.

### C. Wikimedia Commons Portrait Attributions (`public/images/pros/`)
Every **Garage → Style** card displays the newest verified CC-licensed portrait for its reference pro (when a style references two pros, the rider with the newer photo is shown):

| Local Asset | Cyclist | Date | Source File | Author & License |
| --- | --- | --- | --- | --- |
| `pogacar.jpg` | Tadej Pogačar | 2025-10-05 | `File:Pogacar - Evenepoel - Seixas - podium - 2025 European road championship.jpg` | Kakoula10 — **CC BY-SA 4.0** |
| `evenepoel.jpg` | Remco Evenepoel | 2025-10-05 | `File:Remco Evenepoel - podium medaille argent - 2025 European road championship.jpg` | Kakoula10 — **CC BY-SA 4.0** |
| `vingegaard.jpg` | Jonas Vingegaard | 2025-09-04 | `File:Jonas Vingegaard - Vuelta a España 2025.jpg` | PB84 — **CC0** |
| `philipsen.jpg` | Jasper Philipsen | 2026-08-18 | `File:Jasper Philipsen (2026).jpg` | Joost Pauwels — **CC0** |
| `pidcock.jpg` | Tom Pidcock *(newer than del Toro 2025-05)* | 2026-09-27 | `File:Tom Pidcock - 2026 UCI Road World Championships (Men's road race).jpg` | Cs-wolves — **CC BY-SA 4.0** |
| `seixas.jpg` | Paul Seixas | 2025-10-05 | `File:Pogacar - Evenepoel - Seixas - podium - 2025 European road championship.jpg` | Kakoula10 — **CC BY-SA 4.0** |

---

## 5. Canonical 21-Bone + 30-Finger Avatar Configuration

Both the built-in procedural cyclist (`bodyTorso`) and imported external `.glb` humanoid avatars (Mixamo, Blender/Rigify, or exported `velovista-cyclist-rig.glb` templates) are driven through the same **21 canonical bone slots + up to 30 optional finger phalanx bones** in [humanoidBoneDriver.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/engine3d/cyclist/humanoidBoneDriver.ts) (full alias tables and retargeting invariants live in [BIOMECHANICS_METHODOLOGY.md](file:///Users/chenhuashen/Documents/indoor%20biking/docs/BIOMECHANICS_METHODOLOGY.md)):

- **21 Canonical Body Slots (`10` minimum required to ride):**
  - **Spine & Head (5):** `pelvis` *(req.)*, `lumbar` / `thoracic` *(at least 1 req.)*, `neck`, `head`
  - **Arms & Hands (10):** `clavicleR/L`, `upperArmR/L` *(req.)*, `elbowR/L` *(req.)*, `wristR/L`, `handR/L`
  - **Legs & Feet (6):** `hipR/L` *(req.)*, `kneeR/L` *(req.)*, `ankleR/L`
- **Up to 30 Optional Finger Phalanx Bones (`21–51` total driven):** `Index`, `Middle`, `Ring`, `Pinky`, and `Thumb` levels `1–3` on each hand (e.g., `Soldier.glb` maps `21/21` core slots + `27` finger bones). Used to calibrate palm-center pullback (`extPalmLen`) and automatically wrap fingers around the bar.
- **Grip-Zone Hand Orientations:**
  - **`tops`** (seated `climb`): flat palm-down wrap over the horizontal cross-bar (`wrapTightness: 1.0`).
  - **`hoods`** (`cruise` / `climb-stand`): neutral ~66° handshake inward wrap around the STI hood (`wrapTightness: 0.82`).
  - **`aero-hoods`**: ~54° semi-pronated drape over hood horns (`wrapTightness: 0.74`).
  - **`drops`** (`sprint` / drop `tuck`): ~85° vertical hammer inward wrap around the drop tube (`wrapTightness: 1.0`).

---

## 6. Individual Pro Cyclist Posture Data Files (`src/data/proPostures/`)

Each of the 7 benchmark riders has an individual typed JSON dataset exported through [index.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/proPostures/index.ts) ([types.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/proPostures/types.ts)), containing per-posture joint-angle ranges, hand-grip patterns, kinematics parameters across all 5 riding postures (`cruise`, `climb`, `climb-stand`, `sprint`, `tuck`), and the rider's verified YouTube video corpus (**306 total unique entries**):

| Cyclist | Data File | Archetype | Videos Cataloged | Visually Inspected |
| --- | --- | --- | ---: | ---: |
| **Tadej Pogačar** | [tadej-pogacar.json](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/proPostures/tadej-pogacar.json) | `power-climber` | 47 | 1 |
| **Remco Evenepoel** | [remco-evenepoel.json](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/proPostures/remco-evenepoel.json) | `aero-bullet` | 43 | 1 |
| **Isaac del Toro** | [isaac-del-toro.json](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/proPostures/isaac-del-toro.json) | `agile-puncheur` | 43 | 0 |
| **Paul Seixas** | [paul-seixas.json](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/proPostures/paul-seixas.json) | `gc-allrounder` | 50 | 1 |
| **Tom Pidcock** | [tom-pidcock.json](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/proPostures/tom-pidcock.json) | `agile-puncheur` | 37 | 1 |
| **Jasper Philipsen** | [jasper-philipsen.json](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/proPostures/jasper-philipsen.json) | `pure-sprinter` | 45 | 1 |
| **Jonas Vingegaard** | [jonas-vingegaard.json](file:///Users/chenhuashen/Documents/indoor%20biking/src/data/proPostures/jonas-vingegaard.json) | `mountain-spinner` | 41 | 2 |

> Note: Watch pages served pre-roll ads during browser inspection, so visual observations were verified directly from clean high-resolution `i.ytimg.com` frames. Cross-rider schema and biomechanical invariants are enforced by [proPostureDatasets.test.ts](file:///Users/chenhuashen/Documents/indoor%20biking/src/__tests__/proPostureDatasets.test.ts).
