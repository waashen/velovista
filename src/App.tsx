import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bluetooth,
  Camera,
  Download,
  Eye,
  EyeOff,
  Film,
  Flag,
  HelpCircle,
  HeartPulse,
  Keyboard,
  Maximize,
  Minimize,
  Pause,
  Play,
  Settings,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type {
  CameraViewMode,
  ControlMode,
  GhostVisualStyle,
  RideSample,
  RideSummary,
  RiderSettings,
  RouteDefinition,
  RouteSegment,
  SegmentBestRecord,
  TrainerTelemetry,
  VideoSourceConfig,
  WorkoutDefinition,
} from './types/ride';
import { BUILT_IN_ROUTES, ZONE_PRESETS } from './data/presets';
import { computeEffectiveTrainerGrade, clamp } from './services/ftmsProtocol';
import { TrainerBluetoothManager } from './services/trainerBluetooth';
import {
  computeReferenceSpeedKmh,
  computeTargetPlaybackRate,
  getPowerZone,
  sampleRouteAtDistance,
  stepBikePhysics,
} from './services/physicsEngine';
import { VideoStage } from './components/VideoStage';
import { ElevationStrip } from './components/ElevationStrip';
import { ResistanceDeck } from './components/ResistanceDeck';
import { GamificationHUD } from './components/GamificationHUD';
import { TrainerModal } from './components/Modals/TrainerModal';
import { RouteVideoModal } from './components/Modals/RouteVideoModal';
import { WorkoutModal } from './components/Modals/WorkoutModal';
import { SettingsSummaryModal } from './components/Modals/SettingsSummaryModal';

const HISTORY_KEY = 'velovista.history.v1';
const SETTINGS_KEY = 'velovista.settings.v1';
const SEGMENT_BESTS_KEY = 'velovista.bests.v1';
const VOLUME_KEY = 'velovista.volume.v1';

const DEFAULT_SETTINGS: RiderSettings = {
  ftpWatts: 220,
  riderWeightKg: 75,
  bikeWeightKg: 9,
  trainerDifficultyPct: 50,
  baseVideoWatts: 190,
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function fmtClock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export default function App() {
  // Persistent settings & records
  const [settings, setSettings] = useState<RiderSettings>(() =>
    loadJson(SETTINGS_KEY, DEFAULT_SETTINGS),
  );
  const [history, setHistory] = useState<RideSummary[]>(() => loadJson(HISTORY_KEY, []));
  const [segmentBests, setSegmentBests] = useState<SegmentBestRecord>(() =>
    loadJson(SEGMENT_BESTS_KEY, {}),
  );

  // Routes & Video
  const [routes, setRoutes] = useState<RouteDefinition[]>(BUILT_IN_ROUTES);
  const [activeRoute, setActiveRoute] = useState<RouteDefinition>(BUILT_IN_ROUTES[0]);
  const [videoSource, setVideoSource] = useState<VideoSourceConfig>({
    kind: 'procedural',
    theme: 'alpine',
  });

  // Control mode & Resistance (Zero-Shifting)
  const [controlMode, setControlMode] = useState<ControlMode>('SIM');
  const [virtualGear, setVirtualGear] = useState<number>(12); // 1..24, 12 neutral
  const [ergTargetWatts, setErgTargetWatts] = useState<number>(165);
  const [activeWorkout, setActiveWorkout] = useState<WorkoutDefinition | null>(null);
  const [workoutElapsedSec, setWorkoutElapsedSec] = useState<number>(0);
  const [workoutBiasPct, setWorkoutBiasPct] = useState<number>(100);

  // Ride state & HUD display
  const [rideStarted, setRideStarted] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(true);
  const [cinemaHud, setCinemaHud] = useState<boolean>(false);
  const [showShortcuts, setShowShortcuts] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(() => loadJson(VOLUME_KEY, 80));
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [cameraMode, setCameraMode] = useState<CameraViewMode>('chase');
  const [ghostStyle, setGhostStyle] = useState<GhostVisualStyle>('holoreplay');
  const [customModel, setCustomModel] = useState<{ url: string; fileName: string } | null>(null);
  const [installPrompt, setInstallPrompt] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  } | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(
        e as unknown as {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
        },
      );
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  // Desk Simulator controls
  const [simPowerW, setSimPowerW] = useState<number>(165);
  const [simCadenceRpm, setSimCadenceRpm] = useState<number>(88);
  const [sprintBoostUntilMs, setSprintBoostUntilMs] = useState<number>(0);

  // Telemetry state
  const [telemetry, setTelemetry] = useState<TrainerTelemetry>({
    powerW: 0,
    cadenceRpm: 0,
    trainerSpeedKmh: 0,
    heartRateBpm: null,
    connected: false,
    deviceName: null,
    hrConnected: false,
    hrDeviceName: null,
    simModeActive: true,
    controlPointReady: false,
    lastError: null,
    protocol: null,
  });
  const [btConnecting, setBtConnecting] = useState(false);

  // Ghost pacer
  const [ghostEnabled, setGhostEnabled] = useState(true);
  const [ghostWatts, setGhostWatts] = useState(175);

  // Live simulation display snapshot
  const [hud, setHud] = useState({
    elapsedSec: 0,
    distanceM: 0,
    elevationM: BUILT_IN_ROUTES[0].points[0].elevationM,
    gradePct: 0,
    speedKmh: 0,
    playbackRate: 0,
    ghostDistanceM: 12,
    ghostSpeedKmh: 0,
    isDrafting: false,
    flowCharge: 0,
    flowMultiplier: 1,
    rideXp: 0,
    activeSegment: null as RouteSegment | null,
    activeSegmentRemainingM: 0,
    activeSegmentElapsedSec: 0,
  });

  const [toast, setToast] = useState<{
    title: string;
    subtitle: string;
    type: 'segment' | 'pb' | 'info';
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Modals
  const [trainerModalOpen, setTrainerModalOpen] = useState(false);
  const [routeModalOpen, setRouteModalOpen] = useState(false);
  const [workoutModalOpen, setWorkoutModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'settings' | 'history' | 'summary'>('settings');
  const [latestSummary, setLatestSummary] = useState<RideSummary | null>(null);

  const showToast = useCallback(
    (title: string, subtitle: string, type: 'segment' | 'pb' | 'info' = 'info') => {
      setToast({ title, subtitle, type });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setToast(null), 4200);
    },
    [],
  );

  // Mutable refs for 10Hz physics loop without stale closures
  const physRef = useRef({
    speedMps: 0,
    ghostSpeedMps: 0,
    distanceM: 0,
    ghostDistanceM: 12,
    elapsedSec: 0,
    workoutElapsedSec: 0,
    flowCharge: 0,
    flowMultiplier: 1,
    rideXp: 0,
    lastSampleAtSec: -1,
    startedAtIso: new Date().toISOString(),
    samples: [] as RideSample[],
    maxPowerW: 0,
    elevGainM: 0,
    lastEleM: BUILT_IN_ROUTES[0].points[0].elevationM,
    segmentsCompleted: 0,
    activeSegId: null as string | null,
    activeSegStartSec: 0,
    lastPlaybackPaused: true,
    accumPower: 0,
    accumSpeed: 0,
    accumCad: 0,
    accumHr: 0,
    hrCount: 0,
    sampleTicks: 0,
    kj: 0,
  });

  const liveInputsRef = useRef({
    isPaused,
    controlMode,
    virtualGear,
    ergTargetWatts,
    activeWorkout,
    workoutBiasPct,
    settings,
    activeRoute,
    telemetry,
    simPowerW,
    simCadenceRpm,
    sprintBoostUntilMs,
    ghostEnabled,
    ghostWatts,
    segmentBests,
  });

  liveInputsRef.current = {
    isPaused,
    controlMode,
    virtualGear,
    ergTargetWatts,
    activeWorkout,
    workoutBiasPct,
    settings,
    activeRoute,
    telemetry,
    simPowerW,
    simCadenceRpm,
    sprintBoostUntilMs,
    ghostEnabled,
    ghostWatts,
    segmentBests,
  };

  // Persist settings, history, bests
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 30)));
    } catch {
      // ignore
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(SEGMENT_BESTS_KEY, JSON.stringify(segmentBests));
    } catch {
      // ignore
    }
  }, [segmentBests]);

  useEffect(() => {
    try {
      localStorage.setItem(VOLUME_KEY, JSON.stringify(volume));
    } catch {
      // ignore
    }
  }, [volume]);

  useEffect(() => {
    const syncFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      if (document.fullscreenElement || doc.webkitFullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else await doc.webkitExitFullscreen?.();
      } else {
        if (root.requestFullscreen) await root.requestFullscreen();
        else await root.webkitRequestFullscreen?.();
      }
    } catch {
      // ignore user-cancelled or unsupported fullscreen errors
    }
  }, []);

  // Web Bluetooth Manager instance
  const btManagerRef = useRef<TrainerBluetoothManager | null>(null);

  useEffect(() => {
    const mgr = new TrainerBluetoothManager({
      onTelemetry: (data) => {
        setTelemetry((prev) => ({
          ...prev,
          powerW: data.powerW !== undefined ? Math.max(0, data.powerW) : prev.powerW,
          cadenceRpm: data.cadenceRpm !== undefined ? Math.max(0, data.cadenceRpm) : prev.cadenceRpm,
          trainerSpeedKmh:
            data.trainerSpeedKmh !== undefined ? Math.max(0, data.trainerSpeedKmh) : prev.trainerSpeedKmh,
          heartRateBpm: data.heartRateBpm !== undefined ? data.heartRateBpm : prev.heartRateBpm,
        }));
      },
      onTrainerStatus: (st) => {
        setTelemetry((prev) => ({
          ...prev,
          connected: st.connected,
          deviceName: st.deviceName,
          controlPointReady: st.controlPointReady,
          protocol: st.protocol,
          simModeActive: st.connected ? false : prev.simModeActive,
          lastError: st.error ?? null,
        }));
        if (st.connected) {
          showToast('Smart Trainer Paired', `${st.deviceName} (${st.protocol}) ready`, 'info');
        }
      },
      onHrStatus: (st) => {
        setTelemetry((prev) => ({
          ...prev,
          hrConnected: st.connected,
          hrDeviceName: st.deviceName,
          lastError: st.error ?? prev.lastError,
        }));
      },
    });
    btManagerRef.current = mgr;
    return () => {
      mgr.disconnect();
    };
  }, [showToast]);

  const effectiveGradePct = useMemo(
    () =>
      computeEffectiveTrainerGrade(
        hud.gradePct,
        virtualGear,
        settings.trainerDifficultyPct,
      ),
    [hud.gradePct, virtualGear, settings.trainerDifficultyPct],
  );

  // Sync trainer resistance when mode/ERG/gear changes
  useEffect(() => {
    const mgr = btManagerRef.current;
    if (!mgr || !telemetry.connected || !telemetry.controlPointReady) return;
    if (controlMode === 'ERG') {
      mgr.sendErgTargetPower(ergTargetWatts, true);
    } else {
      mgr.sendSimulationGrade(effectiveGradePct, true);
    }
  }, [controlMode, ergTargetWatts, virtualGear, telemetry.connected, telemetry.controlPointReady]);

  // Continuous simulation grade updates on slope change
  useEffect(() => {
    const mgr = btManagerRef.current;
    if (!mgr || !telemetry.connected || !telemetry.controlPointReady || controlMode !== 'SIM') return;
    mgr.sendSimulationGrade(effectiveGradePct, false);
  }, [effectiveGradePct, controlMode, telemetry.connected, telemetry.controlPointReady]);

  // Main 10Hz ride physics & gamification loop
  useEffect(() => {
    let lastMs = performance.now();
    const timer = setInterval(() => {
      const nowMs = performance.now();
      const dt = Math.min(0.25, (nowMs - lastMs) / 1000);
      lastMs = nowMs;

      const inp = liveInputsRef.current;
      const p = physRef.current;

      const boostActive = Date.now() < inp.sprintBoostUntilMs;
      const livePowerW = inp.telemetry.simModeActive
        ? inp.controlMode === 'ERG' && !boostActive
          ? inp.ergTargetWatts
          : Math.max(0, inp.simPowerW + (boostActive ? 180 : 0))
        : inp.telemetry.powerW;
      const liveCadenceRpm = inp.telemetry.simModeActive
        ? inp.simCadenceRpm + (boostActive ? 16 : 0)
        : inp.telemetry.cadenceRpm;

      if (inp.isPaused) {
        return;
      }

      // Advance workout block if active in ERG mode
      if (inp.activeWorkout && inp.controlMode === 'ERG') {
        p.workoutElapsedSec += dt;
        let cursor = 0;
        let targetFactor: number | null = null;
        for (const blk of inp.activeWorkout.blocks) {
          if (p.workoutElapsedSec < cursor + blk.durationSec) {
            targetFactor = blk.ftpFactor;
            break;
          }
          cursor += blk.durationSec;
        }
        if (targetFactor !== null) {
          const nextTarget = Math.round(
            inp.settings.ftpWatts * targetFactor * (inp.workoutBiasPct / 100),
          );
          if (Math.abs(nextTarget - inp.ergTargetWatts) >= 1) {
            setErgTargetWatts(nextTarget);
          }
          setWorkoutElapsedSec(p.workoutElapsedSec);
        } else {
          setActiveWorkout(null);
          showToast('Workout Complete!', inp.activeWorkout.name, 'pb');
        }
      }

      // Sample route at current distance
      const routeLen = Math.max(1, inp.activeRoute.distanceM);
      const here = sampleRouteAtDistance(inp.activeRoute, p.distanceM);

      // Compute ghost gap for drafting slipstream
      const wrappedRider = ((p.distanceM % routeLen) + routeLen) % routeLen;
      const wrappedGhost = ((p.ghostDistanceM % routeLen) + routeLen) % routeLen;
      let ghostGapM = wrappedGhost - wrappedRider;
      if (ghostGapM < -routeLen / 2) ghostGapM += routeLen;
      if (ghostGapM > routeLen / 2) ghostGapM -= routeLen;
      const isDrafting = inp.ghostEnabled && ghostGapM > 1.5 && ghostGapM < 9 && p.speedMps > 3;

      // Advance rider physics
      const nextRider = stepBikePhysics(
        { speedMps: p.speedMps },
        {
          powerW: livePowerW,
          cadenceRpm: liveCadenceRpm,
          gradePct: here.gradePct,
          riderWeightKg: inp.settings.riderWeightKg,
          bikeWeightKg: inp.settings.bikeWeightKg,
          draftingBonus: isDrafting,
        },
        dt,
      );
      p.speedMps = nextRider.speedMps;
      p.distanceM += p.speedMps * dt;
      p.elapsedSec += dt;

      // Advance ghost pacer physics
      const ghostHere = sampleRouteAtDistance(inp.activeRoute, p.ghostDistanceM);
      const nextGhost = stepBikePhysics(
        { speedMps: p.ghostSpeedMps },
        {
          powerW: inp.ghostWatts,
          cadenceRpm: 88,
          gradePct: ghostHere.gradePct,
          riderWeightKg: inp.settings.riderWeightKg,
          bikeWeightKg: inp.settings.bikeWeightKg,
        },
        dt,
      );
      p.ghostSpeedMps = nextGhost.speedMps;
      p.ghostDistanceM += p.ghostSpeedMps * dt;

      // Track elevation gain & ride stats
      if (here.elevationM > p.lastEleM) {
        p.elevGainM += here.elevationM - p.lastEleM;
      }
      p.lastEleM = here.elevationM;
      p.kj += (livePowerW * dt) / 1000;
      if (livePowerW > p.maxPowerW) p.maxPowerW = livePowerW;
      p.accumPower += livePowerW;
      p.accumSpeed += nextRider.speedKmh;
      p.accumCad += liveCadenceRpm;
      if (inp.telemetry.heartRateBpm) {
        p.accumHr += inp.telemetry.heartRateBpm;
        p.hrCount += 1;
      }
      p.sampleTicks += 1;

      // Flow Streak XP calculation
      const inErgWindow =
        inp.controlMode === 'ERG' &&
        Math.abs(livePowerW - inp.ergTargetWatts) <= Math.max(8, inp.ergTargetWatts * 0.08);
      const inSmoothCadence = liveCadenceRpm >= 80 && liveCadenceRpm <= 100 && livePowerW >= 40;
      if (inErgWindow || inSmoothCadence) {
        p.flowCharge = Math.min(1, p.flowCharge + dt * 0.11);
        if (p.flowCharge >= 1 && p.flowMultiplier < 5) {
          p.flowMultiplier += 1;
          p.flowCharge = 0.25;
        }
      } else {
        p.flowCharge = Math.max(0, p.flowCharge - dt * 0.08);
        if (p.flowCharge === 0 && p.flowMultiplier > 1) {
          p.flowMultiplier -= 1;
          p.flowCharge = 0.5;
        }
      }
      p.rideXp += (livePowerW * 0.015 + (isDrafting ? 0.5 : 0)) * p.flowMultiplier * dt;

      // Active Sprint / KOM Segment tracking
      const newWrapped = ((p.distanceM % routeLen) + routeLen) % routeLen;
      const inSeg =
        inp.activeRoute.segments.find((s) => newWrapped >= s.startM && newWrapped <= s.endM) ?? null;

      if (inSeg && p.activeSegId !== inSeg.id) {
        p.activeSegId = inSeg.id;
        p.activeSegStartSec = p.elapsedSec;
      } else if (!inSeg && p.activeSegId !== null) {
        const finished = inp.activeRoute.segments.find((s) => s.id === p.activeSegId);
        if (finished && newWrapped > finished.endM && newWrapped - finished.endM < 250) {
          const segTime = p.elapsedSec - p.activeSegStartSec;
          p.segmentsCompleted += 1;
          p.rideXp += 150;
          const prevBest = inp.segmentBests[finished.id];
          if (!prevBest || segTime < prevBest) {
            setSegmentBests((prev) => ({ ...prev, [finished.id]: segTime }));
            showToast(
              `NEW PR — ${finished.name}!`,
              `${segTime.toFixed(1)}s (+150 XP)`,
              'pb',
            );
          } else {
            showToast(
              `Finished ${finished.name}`,
              `${segTime.toFixed(1)}s · PB ${prevBest.toFixed(1)}s`,
              'segment',
            );
          }
        }
        p.activeSegId = null;
      }

      // Video playbackRate sync with pause hysteresis
      const refSpeedKmh = computeReferenceSpeedKmh(
        here.gradePct,
        inp.settings.baseVideoWatts,
        inp.settings.riderWeightKg,
        inp.settings.bikeWeightKg,
      );
      const playbackRate = computeTargetPlaybackRate(
        nextRider.speedKmh,
        refSpeedKmh,
        p.lastPlaybackPaused,
      );
      p.lastPlaybackPaused = playbackRate === 0;

      // Record 1Hz sample for .TCX export
      if (p.elapsedSec - p.lastSampleAtSec >= 1) {
        p.lastSampleAtSec = p.elapsedSec;
        p.samples.push({
          timestampMs: Date.now(),
          elapsedSec: p.elapsedSec,
          distanceM: p.distanceM,
          elevationM: here.elevationM,
          speedKmh: nextRider.speedKmh,
          powerW: livePowerW,
          cadenceRpm: liveCadenceRpm,
          heartRateBpm: inp.telemetry.heartRateBpm,
        });
        if (p.samples.length > 7200) p.samples.shift();
      }

      setHud({
        elapsedSec: p.elapsedSec,
        distanceM: p.distanceM,
        elevationM: here.elevationM,
        gradePct: here.gradePct,
        speedKmh: nextRider.speedKmh,
        playbackRate,
        ghostDistanceM: p.ghostDistanceM,
        ghostSpeedKmh: nextGhost.speedKmh,
        isDrafting,
        flowCharge: p.flowCharge,
        flowMultiplier: p.flowMultiplier,
        rideXp: p.rideXp,
        activeSegment: inSeg,
        activeSegmentRemainingM: inSeg ? inSeg.endM - newWrapped : 0,
        activeSegmentElapsedSec: inSeg ? p.elapsedSec - p.activeSegStartSec : 0,
      });
    }, 100);

    return () => clearInterval(timer);
  }, [showToast]);

  // Actions
  const handleStartOrTogglePause = useCallback(() => {
    if (!rideStarted) {
      physRef.current.startedAtIso = new Date().toISOString();
      setRideStarted(true);
      setIsPaused(false);
    } else {
      setIsPaused((prev) => !prev);
    }
  }, [rideStarted]);

  const handleShiftGear = useCallback((delta: number) => {
    setVirtualGear((g) => clamp(g + delta, 1, 24));
  }, []);

  const handleAdjustErg = useCallback((deltaW: number) => {
    setErgTargetWatts((w) => clamp(Math.round(w + deltaW), 50, 800));
  }, []);

  const handleSelectZone = useCallback(
    (ftpFactor: number) => {
      setControlMode('ERG');
      setErgTargetWatts(Math.round(settings.ftpWatts * ftpFactor));
    },
    [settings.ftpWatts],
  );

  const handleTriggerSprintBoost = useCallback(() => {
    setSprintBoostUntilMs(Date.now() + 5000);
    showToast('SPRINT BOOST!', '+180W for 5 seconds', 'segment');
  }, [showToast]);

  const handleSelectRoute = useCallback((route: RouteDefinition) => {
    setActiveRoute(route);
    setVideoSource((prev) =>
      prev.kind === 'procedural' ? { kind: 'procedural', theme: route.theme } : prev,
    );
    physRef.current.distanceM = 0;
    physRef.current.ghostDistanceM = 12;
    physRef.current.lastEleM = route.points[0]?.elevationM ?? 0;
    physRef.current.activeSegId = null;
    setHud((prev) => ({
      ...prev,
      distanceM: 0,
      ghostDistanceM: 12,
      ghostSpeedKmh: 0,
      elevationM: route.points[0]?.elevationM ?? 0,
      gradePct: route.points[0]?.gradePct ?? 0,
      activeSegment: null,
    }));
  }, []);

  const handleFinishRide = useCallback(() => {
    setIsPaused(true);
    const p = physRef.current;
    const ticks = Math.max(1, p.sampleTicks);
    const summary: RideSummary = {
      id: `ride-${Date.now()}`,
      routeId: activeRoute.id,
      routeName: activeRoute.name,
      startedAtIso: p.startedAtIso,
      endedAtIso: new Date().toISOString(),
      durationSec: p.elapsedSec,
      distanceM: p.distanceM,
      elevationGainM: Math.round(p.elevGainM),
      avgPowerW: Math.round(p.accumPower / ticks),
      maxPowerW: Math.round(p.maxPowerW),
      avgSpeedKmh: Math.round((p.accumSpeed / ticks) * 10) / 10,
      avgCadenceRpm: Math.round(p.accumCad / ticks),
      avgHeartRateBpm: p.hrCount > 0 ? Math.round(p.accumHr / p.hrCount) : null,
      kilojoules: Math.round(p.kj * 10) / 10,
      xpEarned: Math.round(p.rideXp),
      segmentsCompleted: p.segmentsCompleted,
      samples: [...p.samples],
    };
    setLatestSummary(summary);
    setHistory((prev) => [summary, ...prev]);
    setSettingsTab('summary');
    setSettingsModalOpen(true);
  }, [activeRoute]);

  const handleResetRide = useCallback(() => {
    physRef.current = {
      speedMps: 0,
      ghostSpeedMps: 0,
      distanceM: 0,
      ghostDistanceM: 12,
      elapsedSec: 0,
      workoutElapsedSec: 0,
      flowCharge: 0,
      flowMultiplier: 1,
      rideXp: 0,
      lastSampleAtSec: -1,
      startedAtIso: new Date().toISOString(),
      samples: [],
      maxPowerW: 0,
      elevGainM: 0,
      lastEleM: activeRoute.points[0]?.elevationM ?? 0,
      segmentsCompleted: 0,
      activeSegId: null,
      activeSegStartSec: 0,
      lastPlaybackPaused: true,
      accumPower: 0,
      accumSpeed: 0,
      accumCad: 0,
      accumHr: 0,
      hrCount: 0,
      sampleTicks: 0,
      kj: 0,
    };
    setWorkoutElapsedSec(0);
    setHud((prev) => ({
      ...prev,
      elapsedSec: 0,
      distanceM: 0,
      ghostDistanceM: 12,
      ghostSpeedKmh: 0,
      speedKmh: 0,
      playbackRate: 0,
      flowCharge: 0,
      flowMultiplier: 1,
      rideXp: 0,
      activeSegment: null,
    }));
    setRideStarted(true);
    setIsPaused(false);
  }, [activeRoute]);

  const handleConnectTrainer = async () => {
    setBtConnecting(true);
    try {
      await btManagerRef.current?.connectTrainer();
    } catch (err) {
      setTelemetry((prev) => ({
        ...prev,
        lastError: err instanceof Error ? err.message : 'Bluetooth pairing cancelled.',
      }));
    } finally {
      setBtConnecting(false);
    }
  };

  const handleConnectHr = async () => {
    try {
      await btManagerRef.current?.connectHeartRateStrap();
    } catch (err) {
      setTelemetry((prev) => ({
        ...prev,
        lastError: err instanceof Error ? err.message : 'HR pairing cancelled.',
      }));
    }
  };

  const handleCycleCamera = useCallback(() => {
    const order: CameraViewMode[] = ['chase', 'pov', 'side', 'drone'];
    const labels: Record<CameraViewMode, string> = {
      chase: '3rd-Person Chase Cam',
      pov: '1st-Person POV Cam',
      side: 'Side Moto Tracking Cam',
      drone: 'Aerial Drone Cam',
    };
    setCameraMode((prev) => {
      const next = order[(order.indexOf(prev) + 1) % order.length];
      showToast('Camera View', labels[next], 'info');
      return next;
    });
  }, [showToast]);

  // Global keyboard shortcuts (laptop-in-front ergonomics)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const key = e.key.toLowerCase();
      if (key === 'm') {
        e.preventDefault();
        setControlMode((m) => (m === 'SIM' ? 'ERG' : 'SIM'));
      } else if (e.key === 'ArrowUp' || key === 'w' || e.key === '=') {
        e.preventDefault();
        if (controlMode === 'SIM') handleShiftGear(1);
        else handleAdjustErg(e.shiftKey ? 25 : 5);
      } else if (e.key === 'ArrowDown' || key === 's' || e.key === '-') {
        e.preventDefault();
        if (controlMode === 'SIM') handleShiftGear(-1);
        else handleAdjustErg(e.shiftKey ? -25 : -5);
      } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
        const preset = ZONE_PRESETS[Number(e.key) - 1];
        if (preset) handleSelectZone(preset.ftpFactor);
      } else if (e.code === 'Space') {
        e.preventDefault();
        handleStartOrTogglePause();
      } else if (key === 'b' && telemetry.simModeActive) {
        e.preventDefault();
        handleTriggerSprintBoost();
      } else if (key === 'h') {
        e.preventDefault();
        setCinemaHud((c) => !c);
      } else if (key === 'f') {
        e.preventDefault();
        void handleToggleFullscreen();
      } else if (key === 'u') {
        e.preventDefault();
        setIsMuted((m) => !m);
      } else if (key === 'c') {
        e.preventDefault();
        handleCycleCamera();
      } else if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts((s) => !s);
      } else if (e.key === 'Escape') {
        setTrainerModalOpen(false);
        setRouteModalOpen(false);
        setWorkoutModalOpen(false);
        setSettingsModalOpen(false);
        setShowShortcuts(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    controlMode,
    handleAdjustErg,
    handleSelectZone,
    handleShiftGear,
    handleCycleCamera,
    handleStartOrTogglePause,
    handleToggleFullscreen,
    handleTriggerSprintBoost,
    telemetry.simModeActive,
  ]);

  // Displayed live values
  const boostActive = Date.now() < sprintBoostUntilMs;
  const displayedPowerW = telemetry.simModeActive
    ? isPaused
      ? controlMode === 'ERG'
        ? ergTargetWatts
        : simPowerW
      : controlMode === 'ERG' && !boostActive
        ? ergTargetWatts
        : simPowerW + (boostActive ? 180 : 0)
    : telemetry.powerW;
  const displayedCadence = telemetry.simModeActive
    ? isPaused
      ? 0
      : simCadenceRpm + (boostActive ? 16 : 0)
    : telemetry.cadenceRpm;

  const powerZone = getPowerZone(displayedPowerW, settings.ftpWatts);
  const routeLen = Math.max(1, activeRoute.distanceM);
  const wrappedRider = ((hud.distanceM % routeLen) + routeLen) % routeLen;
  const wrappedGhost = ((hud.ghostDistanceM % routeLen) + routeLen) % routeLen;
  let ghostGapM = wrappedGhost - wrappedRider;
  if (ghostGapM < -routeLen / 2) ghostGapM += routeLen;
  if (ghostGapM > routeLen / 2) ghostGapM -= routeLen;
  const ghostGapSec = ghostGapM / Math.max(4, hud.speedKmh / 3.6);

  return (
    <div className={`app-shell ${cinemaHud ? 'cinema-mode' : ''}`}>
      {/* Full-viewport POV Video / 3D Scenic Road */}
      <VideoStage
        source={videoSource}
        route={activeRoute}
        distanceM={hud.distanceM}
        speedKmh={hud.speedKmh}
        powerW={displayedPowerW}
        cadenceRpm={displayedCadence}
        ftpWatts={settings.ftpWatts}
        playbackRate={hud.playbackRate}
        ghostDistanceM={hud.ghostDistanceM}
        ghostSpeedKmh={hud.ghostSpeedKmh}
        ghostWatts={ghostWatts}
        ghostEnabled={ghostEnabled}
        ghostStyle={ghostStyle}
        isDrafting={hud.isDrafting}
        cameraMode={cameraMode}
        customModelUrl={customModel?.url ?? null}
        isPaused={isPaused}
        isMuted={isMuted}
        volume={volume}
        onFallbackToProcedural={() =>
          setVideoSource({ kind: 'procedural', theme: activeRoute.theme })
        }
      />

      {/* Top Glass Header Bar */}
      <header className="top-bar glass-card">
        <div className="brand-cluster">
          <div className="brand-mark">V</div>
          <div>
            <div className="brand-name">VeloVista</div>
            <div className="route-crumb">{activeRoute.name}</div>
          </div>
        </div>

        <div className="top-actions">
          <button
            className={`pill-btn ${telemetry.connected ? 'connected' : ''}`}
            onClick={() => setTrainerModalOpen(true)}
          >
            <Bluetooth size={15} />
            <span>
              {telemetry.connected
                ? telemetry.deviceName
                : telemetry.simModeActive
                  ? 'Desk Sim · Pair Trainer'
                  : 'Pair Trainer'}
            </span>
          </button>

          <button className="pill-btn" onClick={() => setRouteModalOpen(true)}>
            <Film size={15} />
            <span>Route / Video</span>
          </button>

          <button
            className={`pill-btn ${activeWorkout ? 'accent-amber' : ''}`}
            onClick={() => setWorkoutModalOpen(true)}
          >
            <Activity size={15} />
            <span>{activeWorkout ? activeWorkout.name : 'Workouts'}</span>
          </button>

          {videoSource.kind === 'procedural' && (
            <button
              className="pill-btn"
              onClick={handleCycleCamera}
              title="Cycle 3D Camera View [C]"
            >
              <Camera size={15} />
              <span>
                {cameraMode === 'chase'
                  ? 'Chase'
                  : cameraMode === 'pov'
                    ? 'POV'
                    : cameraMode === 'side'
                      ? 'Side'
                      : 'Drone'}
              </span>
            </button>
          )}

          <div className="audio-ctrl-group">
            <button
              className="audio-mute-btn"
              onClick={() => setIsMuted((m) => !m)}
              title="Mute / Unmute Video Audio [U]"
              aria-label={isMuted ? 'Unmute video' : 'Mute video'}
            >
              {isMuted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            {videoSource.kind !== 'procedural' && (
              <input
                type="range"
                className="volume-slider"
                min={0}
                max={100}
                step={5}
                value={isMuted ? 0 : volume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  if (v > 0 && isMuted) setIsMuted(false);
                }}
                aria-label="Video volume"
              />
            )}
          </div>

          <button
            className="icon-btn"
            onClick={() => void handleToggleFullscreen()}
            title="Toggle Fullscreen [F]"
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
          </button>

          {installPrompt && (
            <button
              className="pill-btn"
              onClick={() => {
                void installPrompt.prompt().then(() =>
                  installPrompt.userChoice.then((choice) => {
                    if (choice.outcome === 'accepted') setInstallPrompt(null);
                  }),
                );
              }}
              title="Install VeloVista as a Desktop App"
            >
              <Download size={15} />
              <span>Install App</span>
            </button>
          )}

          <button
            className="icon-btn"
            onClick={() => setCinemaHud((c) => !c)}
            title="Toggle Cinema HUD [H]"
          >
            {cinemaHud ? <Eye size={18} /> : <EyeOff size={18} />}
          </button>

          <button
            className="icon-btn"
            onClick={() => setShowShortcuts((s) => !s)}
            title="Keyboard Shortcuts [?]"
          >
            <HelpCircle size={18} />
          </button>

          <button
            className="icon-btn"
            onClick={() => {
              setSettingsTab('settings');
              setSettingsModalOpen(true);
            }}
            title="Rider Settings & History"
          >
            <Settings size={18} />
          </button>
        </div>
      </header>

      {/* Primary Hero Start/Resume Overlay (initial arrival) */}
      {!rideStarted && (
        <div className="welcome-hero">
          <div className="hero-card glass-card">
            <div className="hero-eyebrow">SMART TRAINER · ZERO-SHIFTING COCKPIT</div>
            <h1>{activeRoute.name}</h1>
            <p>
              Speed-synced POV cruising with automatic <strong>ERG target watts</strong> and{' '}
              <strong>24-speed keyboard virtual shifting</strong>. Leave your bike in one quiet gear.
            </p>
            <div className="hero-actions">
              <button className="btn btn-primary btn-lg" onClick={handleStartOrTogglePause}>
                <Play size={18} /> Start Ride {telemetry.simModeActive ? '(Desk Sim)' : ''}
              </button>
              <button className="btn btn-outline btn-lg" onClick={() => setTrainerModalOpen(true)}>
                <Bluetooth size={18} /> Pair Smart Trainer
              </button>
              <button className="btn btn-outline btn-lg" onClick={() => setRouteModalOpen(true)}>
                <Film size={18} /> Choose Video / Route
              </button>
            </div>
            <div className="hero-hints">
              <span>[Space] Start / Pause</span>
              <span>[M] SIM ↔ ERG</span>
              <span>[↑/↓] Shift</span>
              <span>[1–5] Power Zones</span>
              <span>[B] Sprint Boost</span>
              <span>[C] Camera View</span>
              <span>[F] Fullscreen</span>
            </div>
          </div>
        </div>
      )}

      {/* Telemetry HUD + Gamification Cards */}
      {rideStarted && !cinemaHud && (
        <GamificationHUD
          ghostEnabled={ghostEnabled}
          onToggleGhost={() => setGhostEnabled((g) => !g)}
          ghostWatts={ghostWatts}
          onAdjustGhostWatts={(d) => setGhostWatts((w) => clamp(w + d, 80, 420))}
          ghostGapMeters={ghostGapM}
          ghostGapSeconds={ghostGapSec}
          isDrafting={hud.isDrafting}
          activeSegment={hud.activeSegment}
          activeSegmentRemainingM={hud.activeSegmentRemainingM}
          activeSegmentElapsedSec={hud.activeSegmentElapsedSec}
          segmentBestSec={hud.activeSegment ? segmentBests[hud.activeSegment.id] : undefined}
          flowCharge={hud.flowCharge}
          flowMultiplier={hud.flowMultiplier}
          rideXp={hud.rideXp}
          toast={toast}
        />
      )}

      {/* Inline Desk Simulator Mini-Strip (when simulating & riding) */}
      {rideStarted && telemetry.simModeActive && !cinemaHud && (
        <div className="sim-inline-strip glass-card">
          <span className="sim-badge">SIM</span>
          <input
            type="range"
            min={0}
            max={450}
            step={5}
            value={simPowerW}
            onChange={(e) => setSimPowerW(Number(e.target.value))}
            aria-label="Desk simulator watts"
          />
          <span className="mono">{simPowerW}W</span>
          <button
            className={`sim-boost-btn ${boostActive ? 'active' : ''}`}
            onClick={handleTriggerSprintBoost}
            title="5-second sprint burst [B]"
          >
            <Zap size={13} /> Boost [B]
          </button>
        </div>
      )}

      {/* Bottom Cockpit Row */}
      <footer className="bottom-cockpit">
        {/* Left: Core Live Telemetry Metrics */}
        <div className="metrics-pod glass-card">
          <div className="hero-metric">
            <span className="metric-num mono" style={{ color: powerZone.color }}>
              {Math.round(displayedPowerW)}
            </span>
            <span className="metric-label">WATTS · {powerZone.label.split(' ')[0]}</span>
          </div>

          <div className="sub-metrics-grid">
            <div className="sub-metric">
              <strong className="mono">{Math.round(displayedCadence)}</strong>
              <span>RPM</span>
            </div>
            <div className="sub-metric">
              <strong className="mono">{hud.speedKmh.toFixed(1)}</strong>
              <span>KM/H</span>
            </div>
            <div className="sub-metric">
              <strong className="mono">
                {hud.gradePct >= 0 ? `+${hud.gradePct.toFixed(1)}` : hud.gradePct.toFixed(1)}%
              </strong>
              <span>GRADE</span>
            </div>
            <div className="sub-metric">
              <strong className="mono flex-val">
                {telemetry.heartRateBpm ?? '--'}
                <HeartPulse size={12} className="text-rose" />
              </strong>
              <span>BPM</span>
            </div>
          </div>

          <div className="video-sync-chip mono">
            <span>Video {hud.playbackRate.toFixed(2)}x</span>
            <span>•</span>
            <span>{fmtClock(hud.elapsedSec)}</span>
            <span>•</span>
            <span>{(hud.distanceM / 1000).toFixed(2)} km</span>
          </div>
        </div>

        {/* Center: Zero-Shifting Resistance Deck */}
        <ResistanceDeck
          mode={controlMode}
          onModeChange={setControlMode}
          virtualGear={virtualGear}
          onShiftGear={handleShiftGear}
          routeGradePct={hud.gradePct}
          effectiveGradePct={effectiveGradePct}
          ergTargetWatts={ergTargetWatts}
          onAdjustErg={handleAdjustErg}
          onSelectZone={handleSelectZone}
          ftpWatts={settings.ftpWatts}
          activeWorkout={activeWorkout}
          workoutElapsedSec={workoutElapsedSec}
          workoutBiasPct={workoutBiasPct}
          onAdjustWorkoutBias={(d) => setWorkoutBiasPct((b) => clamp(b + d, 50, 150))}
          onStopWorkout={() => setActiveWorkout(null)}
          trainerControlReady={telemetry.controlPointReady}
        />

        {/* Right: Elevation Profile + Ride Controls */}
        <div className="route-pod glass-card">
          <ElevationStrip
            route={activeRoute}
            distanceM={hud.distanceM}
            ghostDistanceM={hud.ghostDistanceM}
            ghostEnabled={ghostEnabled}
          />
          <div className="ride-controls-row">
            <div className="ele-stat mono">
              <span>{Math.round(hud.elevationM)} m</span>
              <span>•</span>
              <span>{(wrappedRider / 1000).toFixed(1)}/{(routeLen / 1000).toFixed(1)} km</span>
            </div>
            <div className="ctrl-btns">
              <button className="btn btn-primary btn-sm" onClick={handleStartOrTogglePause}>
                {isPaused ? <Play size={14} /> : <Pause size={14} />}
                {isPaused ? 'Ride' : 'Pause'}
              </button>
              {rideStarted && (
                <button className="btn btn-outline btn-sm" onClick={handleFinishRide}>
                  <Flag size={14} /> Finish
                </button>
              )}
            </div>
          </div>
        </div>
      </footer>

      {/* Shortcut Cheat Sheet Overlay */}
      {showShortcuts && (
        <div className="modal-backdrop" onClick={() => setShowShortcuts(false)}>
          <div className="modal-panel glass-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="flex-val">
                <Keyboard size={20} /> Laptop Keyboard Shortcuts
              </h2>
              <button className="icon-btn" onClick={() => setShowShortcuts(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="shortcuts-grid">
              <div><kbd>M</kbd><span>Toggle SIM (Virtual Shifting) ↔ ERG Mode</span></div>
              <div><kbd>↑</kbd> / <kbd>W</kbd><span>Gear +1 (SIM) or +5W (ERG; Shift = +25W)</span></div>
              <div><kbd>↓</kbd> / <kbd>S</kbd><span>Gear -1 (SIM) or -5W (ERG; Shift = -25W)</span></div>
              <div><kbd>1</kbd>–<kbd>5</kbd><span>Jump ERG Target to Power Zones Z1–Z5</span></div>
              <div><kbd>Space</kbd><span>Start / Pause / Resume Ride</span></div>
              <div><kbd>B</kbd><span>5-second Sprint Boost (Desk Simulator)</span></div>
              <div><kbd>H</kbd><span>Toggle Minimal Cinema HUD</span></div>
              <div><kbd>C</kbd><span>Cycle 3D Camera (Chase / POV / Side / Drone)</span></div>
              <div><kbd>F</kbd><span>Toggle Fullscreen Mode</span></div>
              <div><kbd>U</kbd><span>Mute / Unmute Video Audio</span></div>
              <div><kbd>?</kbd><span>Show / Hide This Cheat Sheet</span></div>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <TrainerModal
        open={trainerModalOpen}
        onClose={() => setTrainerModalOpen(false)}
        telemetry={telemetry}
        connecting={btConnecting}
        onConnectTrainer={handleConnectTrainer}
        onConnectHr={handleConnectHr}
        onDisconnect={() => btManagerRef.current?.disconnect()}
        onToggleSim={(enabled) => setTelemetry((p) => ({ ...p, simModeActive: enabled }))}
        simPowerW={simPowerW}
        onChangeSimPower={setSimPowerW}
        simCadenceRpm={simCadenceRpm}
        onChangeSimCadence={setSimCadenceRpm}
        onTriggerSprintBoost={handleTriggerSprintBoost}
        sprintBoostActive={boostActive}
      />

      <RouteVideoModal
        open={routeModalOpen}
        onClose={() => setRouteModalOpen(false)}
        routes={routes}
        selectedRouteId={activeRoute.id}
        onSelectRoute={handleSelectRoute}
        onImportGpxRoute={(newRoute) => {
          setRoutes((prev) => [newRoute, ...prev]);
          handleSelectRoute(newRoute);
          showToast('GPX Route Imported', `${newRoute.name} (${(newRoute.distanceM / 1000).toFixed(1)} km)`, 'info');
        }}
        videoSource={videoSource}
        onSelectVideoSource={setVideoSource}
        baseVideoWatts={settings.baseVideoWatts}
        onChangeBaseVideoWatts={(w) => setSettings((s) => ({ ...s, baseVideoWatts: w }))}
        ghostStyle={ghostStyle}
        onChangeGhostStyle={setGhostStyle}
        customModelName={customModel?.fileName ?? null}
        onImportCustomModel={(url, fileName) => {
          setCustomModel({ url, fileName });
          showToast('3D Model Loaded', fileName, 'info');
        }}
        onClearCustomModel={() => {
          if (customModel?.url) URL.revokeObjectURL(customModel.url);
          setCustomModel(null);
        }}
      />

      <WorkoutModal
        open={workoutModalOpen}
        onClose={() => setWorkoutModalOpen(false)}
        ftpWatts={settings.ftpWatts}
        activeWorkoutId={activeWorkout?.id ?? null}
        onStartWorkout={(wo) => {
          setActiveWorkout(wo);
          setWorkoutElapsedSec(0);
          physRef.current.workoutElapsedSec = 0;
          setControlMode('ERG');
          const firstTarget = Math.round(
            settings.ftpWatts * wo.blocks[0].ftpFactor * (workoutBiasPct / 100),
          );
          setErgTargetWatts(firstTarget);
          if (!rideStarted) {
            physRef.current.startedAtIso = new Date().toISOString();
            setRideStarted(true);
            setIsPaused(false);
          }
          showToast('ERG Workout Started', wo.name, 'info');
        }}
        onClearWorkout={() => setActiveWorkout(null)}
      />

      <SettingsSummaryModal
        open={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        tab={settingsTab}
        onTabChange={setSettingsTab}
        settings={settings}
        onUpdateSettings={setSettings}
        history={history}
        latestSummary={latestSummary}
        onClearHistory={() => setHistory([])}
        onStartNewRide={handleResetRide}
      />
    </div>
  );
}
