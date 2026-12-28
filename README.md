# VeloVista

A laptop-friendly **indoor cycling cockpit** combining speed-synced POV cycling videos, a real **Three.js WebGL 3D scenic road world**, and **zero-shifting smart trainer control** over Web Bluetooth (FTMS).

**Live App:** https://app.velovista.workers.dev/

## Features
- **Zero-Shifting Trainer Control (Web Bluetooth FTMS `0x1826`)**
  - **SIM Mode (24-Speed Virtual Shifting):** Leave your bike in one quiet straight chainline gear and shift resistance with `↑` / `↓` (`W` / `S`).
  - **ERG Mode (Target Power):** Locks exact target watts regardless of cadence, with `1`–`5` Zone presets and 4 structured ERG workouts.
  - Fallback support for Cycling Power (`0x1818`) and optional Bluetooth Heart Rate straps (`0x180D`).
- **Real 3D Scenic Worlds (Three.js)**
  - Alpine Sunrise, Pacific Sunset, and Kyoto Bamboo 3D routes with real-time shadows, Sprint/KOM gantries, and ambient peloton riders.
  - Articulated 3D bike & athlete with exact 2-bone leg IK, forward pedaling, spinning rims/tires, and seated ↔ out-of-the-saddle climbing animations.
  - Switch between **Zwift HoloReplay** (Fresnel hologram shader) and **RoboPacer** ghost pacers, or import your own `.GLB` / `.GLTF` rider model.
  - 4 camera angles (`[C]`): **Chase**, **POV**, **Side**, and **Drone**.
- **Speed-Synced POV Videos & GPX**
  - Load local `MP4` / `WebM` / `MOV` videos (ultra-smooth `0.2x–2.5x` speed sync with audio & auto-pause) or paste any YouTube POV cycling URL.
  - Import custom `.gpx` elevation profiles to drive smart trainer slope feel.
- **Gamification & Export**
  - Ghost Pacer with drafting slipstream (`-28%` aero drag), Sprint/KOM segment PB tracking, Flow Streak XP, VirtualRide `.FIT` / GPS `.TCX` export, 1-click Strava upload, and in-ride screenshots & 30s `.MP4` clips.

## Install as a Desktop App (macOS / Windows)
1. Open the hosted HTTPS link in **Chrome**, **Edge**, or **Brave** (required for Web Bluetooth smart trainer pairing).
2. Click **Install App** in the top bar (or the install icon in the browser address bar).
3. Launch **VeloVista** from your Applications folder / Dock as a standalone fullscreen app.

## Keyboard Shortcuts
| Key | Action |
| --- | --- |
| `Space` | Start / Pause / Resume ride |
| `M` | Toggle SIM (Virtual Shifting) ↔ ERG Mode |
| `↑` / `W` | Virtual Gear `+1` (SIM) or `+5W` (ERG; `Shift` = `+25W`) |
| `↓` / `S` | Virtual Gear `-1` (SIM) or `-5W` (ERG; `Shift` = `-25W`) |
| `1`–`5` | Jump ERG Target to Power Zones Z1–Z5 |
| `C` | Cycle 3D Camera (Chase / POV / Side / Drone) |
| `B` | 5-second Sprint Boost (Desk Simulator) |
| `U` | Mute / Unmute video audio |
| `F` | Toggle Fullscreen |
| `H` | Toggle Minimal Cinema HUD |
| `?` | Show / Hide shortcut sheet |

## Local Development
```bash
npm install
npm run dev
npm test
npm run build
npm run deploy:cf
```
