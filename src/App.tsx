import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import './styles/index.css';
import type {
  RideSummary,
  RideVideoClip,
  RouteDefinition,
  VideoSourceConfig,
  WorkoutDefinition,
} from './types/ride';
import type { ActiveModal, SettingsModalTab } from './types/ui';
import { resolveLoadoutPhysics } from './data/garageCatalog';
import { YOUTUBE_POV_PRESETS } from './data/presets';
import { computeAirDensity } from './services/physicsEngine';
import { getStageControlAvailability } from './services/videoSync';
import { isWebBluetoothSupported, trackFunnelEvent } from './services/opsClient';
import { formatDistance, formatWeight } from './utils/units';
import {
  isLocalhostDevFlythroughAllowed,
  type FlythroughSpeedMultiplier,
} from './utils/devRouteFlythrough';
import { usePersistedRideData } from './hooks/usePersistedRideData';
import { useToast } from './hooks/useToast';
import { usePwaInstall } from './hooks/usePwaInstall';
import {
  getDefaultCyclistModel,
  isBuiltInCyclistModelUrl,
  useRouteMedia,
} from './hooks/useRouteMedia';
import { useResistanceWorkout } from './hooks/useResistanceWorkout';
import { useTrainerBluetooth } from './hooks/useTrainerBluetooth';
import { useViewportControls } from './hooks/useViewportControls';
import { useRideSimulation } from './hooks/useRideSimulation';
import { useCockpitShortcuts } from './hooks/useCockpitShortcuts';
import { useQuickTour } from './hooks/useQuickTour';
import { useStravaSync } from './hooks/useStravaSync';
import { useRideScreenshots } from './hooks/useRideScreenshots';
import { useRideVideoRecorder } from './hooks/useRideVideoRecorder';
import { VideoStage } from './components/VideoStage';
import { TopHeaderBar } from './components/Cockpit/TopHeaderBar';
import { WelcomeHeroOverlay } from './components/Cockpit/WelcomeHeroOverlay';
import { QuickTourOverlay } from './components/Cockpit/QuickTourOverlay';
import { BottomCockpit } from './components/Cockpit/BottomCockpit';
import { BikeComputerCard } from './components/Cockpit/BikeComputerCard';
import { GamificationHUD } from './components/GamificationHUD';
import { RouteMapOverlay } from './components/RouteMapOverlay';
import { ModalShell } from './components/Modals/ModalShell';
import { RouteVideoModal } from './components/Modals/RouteVideoModal';
import { WorkoutModal } from './components/Modals/WorkoutModal';

const SettingsSummaryModal = lazy(() => import('./components/Modals/SettingsSummaryModal'));
const GarageModal = lazy(() => import('./components/Modals/GarageModal'));
const ReportTrainerIssueModal = lazy(
  () => import('./components/Modals/ReportTrainerIssueModal'),
);
const DevFlythroughBar = import.meta.env.DEV
  ? lazy(() => import('./components/Cockpit/DevFlythroughBar'))
  : null;

export function createStravaUploadRideHandler(params: {
  flythroughActive: boolean;
  uploadRide: (
    ride: RideSummary,
    overrides?: { title?: string; description?: string },
  ) => unknown;
  showToast: (title: string, subtitle: string, kind?: 'info' | 'pb' | 'segment') => void;
}) {
  return (ride: RideSummary, overrides?: { title?: string; description?: string }) => {
    if (params.flythroughActive) {
      params.showToast(
        'Route Explorer Active',
        'Exit Route Explorer before uploading to Strava',
        'info',
      );
      return;
    }
    void params.uploadRide(ride, overrides);
  };
}

export default function App() {
  const { toast, showToast } = useToast();
  const persisted = usePersistedRideData();
  const media = useRouteMedia();
  const pwa = usePwaInstall();

  const [noBleBannerDismissed, setNoBleBannerDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('velotorq.no_ble_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const bleSupported = isWebBluetoothSupported();
  const showNoBleBanner = !bleSupported && !noBleBannerDismissed;

  useEffect(() => {
    trackFunnelEvent('cockpit_launch', { bleSupported }, { oncePerSessionKey: 'cockpit' });
  }, [bleSupported]);

  const handleDismissNoBleBanner = useCallback(() => {
    setNoBleBannerDismissed(true);
    try {
      sessionStorage.setItem('velotorq.no_ble_banner_dismissed', '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsModalTab>('settings');
  const [latestSummary, setLatestSummary] = useState<RideSummary | null>(null);
  const [latestRideClips, setLatestRideClips] = useState<RideVideoClip[]>([]);
  const [routeGradePct, setRouteGradePct] = useState(0);
  const [finishPromptOpen, setFinishPromptOpen] = useState(false);
  const [pendingRouteChange, setPendingRouteChange] = useState<{
    route: RouteDefinition;
    videoSource: VideoSourceConfig;
  } | null>(null);
  const devFlythroughAvailable = import.meta.env.DEV && isLocalhostDevFlythroughAllowed();
  const [flythroughActive, setFlythroughActive] = useState(false);
  const [flythroughSpeed, setFlythroughSpeed] = useState<FlythroughSpeedMultiplier>(5);
  const [originBannerDismissed, setOriginBannerDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('velotorq.origin_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const showOldOriginBanner =
    !originBannerDismissed &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'app.velovista.workers.dev' ||
      window.location.hostname === 'app.velotorq.workers.dev');

  const handleExportOriginBackup = useCallback(() => {
    const json = persisted.exportHistoryBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `velotorq-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [persisted.exportHistoryBackupJson]);

  const handleDismissOriginBanner = useCallback(() => {
    setOriginBannerDismissed(true);
    try {
      sessionStorage.setItem('velotorq.origin_banner_dismissed', '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const unitSystem = persisted.settings.unitSystem ?? 'metric';

  const resistance = useResistanceWorkout({
    ftpWatts: persisted.settings.ftpWatts,
    trainerDifficultyPct: persisted.settings.trainerDifficultyPct,
    routeGradePct,
    onNotify: showToast,
  });

  const handleWorkoutComplete = useCallback(() => {
    resistance.stopWorkout();
  }, [resistance.stopWorkout]);

  // Bridge trainer ref so simulation can read live telemetry while bluetooth hook receives ERG relief target
  const [ergReliefOverride, setErgReliefOverride] = useState<number | null>(null);
  const [simElevationM, setSimElevationM] = useState<number>(0);

  const loadoutPhysics = useMemo(
    () => resolveLoadoutPhysics(persisted.loadout),
    [persisted.loadout],
  );
  const simulationEnv = useMemo(
    () => ({
      crr: loadoutPhysics.crr,
      cw: 0.5 * computeAirDensity(simElevationM) * loadoutPhysics.baseCda,
      windMps: 0,
    }),
    [loadoutPhysics.crr, loadoutPhysics.baseCda, simElevationM],
  );

  const bt = useTrainerBluetooth({
    controlMode: resistance.controlMode,
    ergTargetWatts: resistance.ergTargetWatts,
    ergReliefTargetWatts: ergReliefOverride,
    effectiveGradePct: resistance.effectiveGradePct,
    virtualGear: resistance.virtualGear,
    trainerDifficultyPct: persisted.settings.trainerDifficultyPct,
    simulationEnv,
    onNotify: showToast,
  });

  const sim = useRideSimulation({
    activeRoute: media.activeRoute,
    settings: persisted.settings,
    loadout: persisted.loadout,
    telemetry: bt.telemetry,
    controlMode: resistance.controlMode,
    ergTargetWatts: resistance.ergTargetWatts,
    activeWorkout: resistance.activeWorkout,
    workoutBiasPct: resistance.workoutBiasPct,
    segmentBests: persisted.segmentBests,
    onRecordSegmentBest: persisted.recordSegmentBest,
    onErgTargetChange: resistance.setErgTargetWatts,
    onWorkoutElapsedChange: resistance.setWorkoutElapsedSec,
    onWorkoutComplete: handleWorkoutComplete,
    onNotify: showToast,
    flythroughActive: devFlythroughAvailable && flythroughActive,
    flythroughSpeedMultiplier: flythroughSpeed,
  });

  const stageControls = getStageControlAvailability(media.videoSource.kind);

  useEffect(() => {
    if (flythroughActive && !stageControls.canExploreRoute3D) {
      setFlythroughActive(false);
      sim.stopFlythrough();
    }
  }, [flythroughActive, stageControls.canExploreRoute3D, sim.stopFlythrough]);

  const handleToggleDevFlythrough = useCallback(() => {
    if (!devFlythroughAvailable) return;
    if (!flythroughActive) {
      if (!stageControls.canExploreRoute3D) return;
      setFlythroughActive(true);
      sim.startFlythrough();
      showToast('Route Explorer Active', 'Dev flythrough: recording, PBs & Strava suppressed', 'info');
    } else {
      setFlythroughActive(false);
      sim.stopFlythrough();
    }
  }, [
    devFlythroughAvailable,
    flythroughActive,
    stageControls.canExploreRoute3D,
    sim.startFlythrough,
    sim.stopFlythrough,
    showToast,
  ]);

  const viewport = useViewportControls({
    keepAwake: sim.rideStarted && !sim.isPaused,
    onNotify: showToast,
  });

  const hasActiveModal = activeModal !== null || finishPromptOpen || Boolean(pendingRouteChange);
  const quickTour = useQuickTour({
    rideStarted: sim.rideStarted,
    hasActiveModal,
    flythroughActive,
  });
  const tourVisible = quickTour.isOpen && !hasActiveModal && !viewport.cinemaHud;

  const handleStartQuickTour = useCallback(() => {
    viewport.setCinemaHud(false);
    setActiveModal(null);
    quickTour.startTour();
  }, [viewport.setCinemaHud, quickTour.startTour]);

  const handleToggleQuickTour = useCallback(() => {
    if (tourVisible) {
      quickTour.dismissTour();
    } else {
      handleStartQuickTour();
    }
  }, [tourVisible, quickTour.dismissTour, handleStartQuickTour]);

  useEffect(() => {
    setRouteGradePct(sim.hud.smoothedGradePct);
  }, [sim.hud.smoothedGradePct]);

  useEffect(() => {
    setSimElevationM(sim.hud.elevationM);
  }, [sim.hud.elevationM]);

  useEffect(() => {
    setErgReliefOverride(sim.ergReliefTargetWatts);
  }, [sim.ergReliefTargetWatts]);

  const closeModal = useCallback(() => setActiveModal(null), []);

  const rideShots = useRideScreenshots({
    rideStarted: sim.rideStarted,
    isPaused: sim.isPaused,
    routeName: media.activeRoute.name,
    elapsedSec: sim.hud.elapsedSec,
    distanceM: sim.hud.distanceM,
    powerW: sim.displayedPowerW,
    speedKmh: sim.hud.speedKmh,
    cadenceRpm: sim.displayedCadence,
    ftpWatts: persisted.settings.ftpWatts,
    gradePct: sim.hud.smoothedGradePct,
    segmentsCompleted: sim.physRef.current.segmentsCompleted,
    boostActive: sim.boostActive,
    unitSystem,
    onNotify: showToast,
  });

  const rideVideo = useRideVideoRecorder({
    routeName: media.activeRoute.name,
    elapsedSec: sim.hud.elapsedSec,
    distanceM: sim.hud.distanceM,
    powerW: sim.displayedPowerW,
    speedKmh: sim.hud.speedKmh,
    cadenceRpm: sim.displayedCadence,
    unitSystem,
    sourceKind: media.videoSource.kind,
    onNotify: showToast,
  });

  const handleConfirmRouteChange = useCallback(() => {
    if (!pendingRouteChange) return;
    const next = pendingRouteChange;
    setPendingRouteChange(null);
    sim.discardRide(next.route);
    rideShots.clearScreenshots();
    if (rideVideo.isRecording) {
      void rideVideo.stopRecording().then(() => rideVideo.clearClips());
    } else {
      rideVideo.clearClips();
    }
    setLatestRideClips([]);
    resistance.stopWorkout();
    media.setActiveRoute(next.route);
    media.setVideoSource(next.videoSource);
    setActiveModal(null);
    showToast('Switched Route', `Ready to ride ${next.route.name}`, 'info');
  }, [
    pendingRouteChange,
    sim.discardRide,
    rideShots.clearScreenshots,
    rideVideo.isRecording,
    rideVideo.stopRecording,
    rideVideo.clearClips,
    resistance.stopWorkout,
    media.setActiveRoute,
    media.setVideoSource,
    showToast,
  ]);

  const handleApplyRouteModal = useCallback(
    (selection: {
      route: RouteDefinition;
      importedGpxRoutes: RouteDefinition[];
      videoSource: VideoSourceConfig;
    }) => {
      const { route, importedGpxRoutes, videoSource } = selection;
      if (importedGpxRoutes.length > 0) {
        media.registerGpxRoutes(importedGpxRoutes);
      }
      const nextVideoSource: VideoSourceConfig =
        videoSource.kind === 'procedural'
          ? { kind: 'procedural', theme: route.theme }
          : videoSource;

      setActiveModal(null);

      const routeChanged = route.id !== media.activeRoute.id;
      if (routeChanged && sim.rideStarted && sim.hud.elapsedSec >= 5) {
        setPendingRouteChange({ route, videoSource: nextVideoSource });
        return;
      }

      const prevVideo = media.videoSource;
      const videoChanged =
        nextVideoSource.kind !== prevVideo.kind ||
        (nextVideoSource.kind === 'youtube' &&
          prevVideo.kind === 'youtube' &&
          nextVideoSource.videoId !== prevVideo.videoId) ||
        (nextVideoSource.kind === 'local' &&
          prevVideo.kind === 'local' &&
          nextVideoSource.objectUrl !== prevVideo.objectUrl);

      if (routeChanged) {
        media.setActiveRoute(route);
        sim.resetForRouteChange(route);
      }
      media.setVideoSource(nextVideoSource);

      if (videoChanged && nextVideoSource.kind === 'youtube') {
        showToast('Video Source Loaded', nextVideoSource.title ?? nextVideoSource.videoId, 'info');
      } else if (videoChanged && nextVideoSource.kind === 'local') {
        showToast('Local Video Loaded', nextVideoSource.fileName, 'info');
      } else if (importedGpxRoutes.some((r) => r.id === route.id)) {
        showToast(
          'GPX Route Loaded',
          `${route.name} (${formatDistance(route.distanceM, unitSystem, 1)})`,
          'info',
        );
      }
    },
    [
      media.registerGpxRoutes,
      media.activeRoute.id,
      media.videoSource,
      media.setActiveRoute,
      media.setVideoSource,
      sim.rideStarted,
      sim.hud.elapsedSec,
      sim.resetForRouteChange,
      unitSystem,
      showToast,
    ],
  );

  const handleStartWorkout = useCallback(
    (wo: WorkoutDefinition) => {
      sim.physRef.current.workoutElapsedSec = 0;
      resistance.startWorkout(wo);
      sim.ensureRideStarted();
    },
    [sim.physRef, sim.ensureRideStarted, resistance.startWorkout],
  );

  const handleRequestFinishRide = useCallback(() => {
    if (flythroughActive) {
      showToast('Route Explorer Active', 'Exit Explore mode before finishing a ride', 'info');
      return;
    }
    sim.setIsPaused(true);
    setFinishPromptOpen(true);
  }, [flythroughActive, showToast, sim.setIsPaused]);

  const handleStravaRideSynced = useCallback(
    (rideId: string, activityId: number) => {
      persisted.updateRideSummary(rideId, { stravaActivityId: activityId });
      setLatestSummary((prev) =>
        prev && prev.id === rideId ? { ...prev, stravaActivityId: activityId } : prev,
      );
    },
    [persisted.updateRideSummary],
  );

  const handleStravaConnected = useCallback(() => {
    setSettingsTab('strava');
    setActiveModal('settings');
  }, []);

  const strava = useStravaSync({
    settings: persisted.settings,
    routes: media.routes,
    onRideSynced: handleStravaRideSynced,
    onNotify: showToast,
    onOAuthConnected: handleStravaConnected,
  });

  const handleSaveFinishedRide = useCallback(async () => {
    if (flythroughActive) {
      showToast('Route Explorer Active', 'Exit Explore mode before saving a ride', 'info');
      return;
    }
    setFinishPromptOpen(false);
    let clipsForSummary = rideVideo.clips;
    if (rideVideo.isRecording) {
      const stoppedClip = await rideVideo.stopRecording();
      if (stoppedClip) {
        clipsForSummary = [...clipsForSummary.filter((c) => c.id !== stoppedClip.id), stoppedClip];
      }
    }
    let capturedShots = rideShots.screenshots;
    if (capturedShots.length === 0) {
      const finishShot = rideShots.captureSnapshot('Ride Finish', false);
      if (finishShot) {
        capturedShots = [finishShot];
      }
    }
    const baseSummary = sim.finishRide();
    const summary: RideSummary =
      capturedShots.length > 0 ? { ...baseSummary, screenshots: capturedShots } : baseSummary;
    setLatestSummary(summary);
    setLatestRideClips(clipsForSummary);
    persisted.appendRideSummary(summary);
    rideShots.clearScreenshots();
    setSettingsTab('summary');
    setActiveModal('settings');
  }, [
    sim.finishRide,
    rideVideo.clips,
    rideVideo.isRecording,
    rideVideo.stopRecording,
    rideShots.screenshots,
    rideShots.captureSnapshot,
    rideShots.clearScreenshots,
    persisted.appendRideSummary,
  ]);

  const handleDiscardRide = useCallback(() => {
    setFinishPromptOpen(false);
    sim.discardRide();
    rideShots.clearScreenshots();
    rideVideo.clearClips();
    setLatestRideClips([]);
    resistance.stopWorkout();
    showToast('Ride Discarded', 'No activity saved to history', 'info');
  }, [sim.discardRide, rideShots.clearScreenshots, rideVideo.clearClips, resistance.stopWorkout, showToast]);

  const handleResumeFromFinish = useCallback(() => {
    setFinishPromptOpen(false);
    sim.setIsPaused(false);
  }, [sim.setIsPaused]);

  const cancelPendingRouteChange = useCallback(() => {
    if (pendingRouteChange?.videoSource.kind === 'local') {
      const activeLocalUrl =
        media.videoSource.kind === 'local' ? media.videoSource.objectUrl : null;
      if (pendingRouteChange.videoSource.objectUrl !== activeLocalUrl) {
        URL.revokeObjectURL(pendingRouteChange.videoSource.objectUrl);
      }
    }
    setPendingRouteChange(null);
  }, [pendingRouteChange, media.videoSource]);

  const handleResetRide = useCallback(() => {
    sim.resetRide();
    rideShots.clearScreenshots();
    rideVideo.clearClips();
    setLatestRideClips([]);
    resistance.resetWorkoutClock();
  }, [sim.resetRide, rideShots.clearScreenshots, rideVideo.clearClips, resistance.resetWorkoutClock]);

  useCockpitShortcuts({
    controlMode: resistance.controlMode,
    simModeActive: bt.telemetry.simModeActive,
    modalOpen: hasActiveModal,
    onToggleMode: resistance.toggleControlMode,
    onShiftGear: resistance.shiftGear,
    onAdjustErg: resistance.adjustErg,
    onSelectZone: resistance.selectZone,
    onStartOrTogglePause: sim.startOrTogglePause,
    onTriggerSprintBoost: sim.triggerSprintBoost,
    onTriggerUTurn: stageControls.canUTurn ? sim.triggerUTurn : () => {},
    onToggleCinemaHud: () => viewport.setCinemaHud((c) => !c),
    onToggleFullscreen: () => void viewport.toggleFullscreen(),
    onToggleMute: () => viewport.setIsMuted((m) => !m),
    onCycleCamera: stageControls.canCycleCamera3D ? viewport.cycleCamera : () => {},
    onToggleGarage: () => {
      if (activeModal === 'garage') setActiveModal(null);
      else if (!hasActiveModal) setActiveModal('garage');
    },
    onToggleShortcuts: () => {
      if (activeModal === 'settings' && settingsTab === 'shortcuts') {
        setActiveModal(null);
      } else if (!hasActiveModal) {
        setSettingsTab('shortcuts');
        setActiveModal('settings');
      }
    },
    onPrevComputerPage: tourVisible ? quickTour.prevStep : viewport.prevBikeComputerPage,
    onNextComputerPage: tourVisible ? quickTour.nextStep : viewport.nextBikeComputerPage,
    onFlythroughNudge:
      devFlythroughAvailable && flythroughActive ? sim.nudgeRouteDistance : undefined,
    onEscape: () => {
      if (tourVisible) {
        quickTour.dismissTour();
        return;
      }
      if (finishPromptOpen) {
        handleResumeFromFinish();
        return;
      }
      if (pendingRouteChange) {
        cancelPendingRouteChange();
        return;
      }
      if (activeModal !== null) {
        setActiveModal(null);
        return;
      }
      viewport.setRouteOverlayMode((m) => (m === 'expanded' ? 'mini' : m));
    },
  });

  const activeModelUrl = useMemo(() => {
    const raw = media.customModel?.url ?? null;
    if (!raw) return null;
    if (isBuiltInCyclistModelUrl(raw)) {
      return getDefaultCyclistModel(persisted.loadout.gender ?? 'male')?.url ?? null;
    }
    return raw;
  }, [media.customModel?.url, persisted.loadout.gender]);

  return (
    <div
      className={`app-shell ${viewport.cinemaHud ? 'cinema-mode' : ''} ${
        media.videoSource.kind === 'youtube' ? 'youtube-mode' : ''
      }`}
    >
      <VideoStage
        source={media.videoSource}
        route={media.activeRoute}
        distanceM={sim.hud.routeDistanceM}
        uTurnCount={sim.hud.uTurnCount}
        speedKmh={sim.hud.speedKmh}
        powerW={sim.displayedPowerW}
        cadenceRpm={sim.displayedCadence}
        ftpWatts={persisted.settings.ftpWatts}
        ghostDistanceM={sim.hud.ghostDistanceM}
        ghostSpeedKmh={sim.hud.ghostSpeedKmh}
        ghostWatts={sim.ghostWatts}
        ghostEnabled={sim.ghostEnabled}
        isDrafting={sim.hud.isDrafting}
        cameraMode={viewport.cameraMode}
        graphicsQuality={persisted.settings.graphicsQuality ?? 'balanced'}
        lodAggressiveness={persisted.settings.lodAggressiveness ?? 'average'}
        shadowSoftness={persisted.settings.shadowSoftness ?? 'soft'}
        customModelUrl={activeModelUrl}
        loadout={persisted.loadout}
        isPaused={sim.isPaused}
        isMuted={viewport.isMuted}
        volume={persisted.volume}
        suspended={activeModal === 'garage'}
        onFallbackToProcedural={media.fallbackToProcedural}
        onOpenRouteModal={() => setActiveModal('route')}
        onFallbackToYouTube={() => {
          const preset = YOUTUBE_POV_PRESETS[0];
          if (preset) {
            media.setVideoSource({
              kind: 'youtube',
              videoId: preset.videoId,
              title: preset.title,
            });
          }
        }}
        onRegisterCapture={rideShots.registerCaptureProvider}
        onStageFrame={rideVideo.onStageFrame}
        isRecordingVideo={rideVideo.isRecording}
      />

      <TopHeaderBar
        routeName={media.activeRoute.name}
        telemetry={bt.telemetry}
        activeWorkout={resistance.activeWorkout}
        videoSource={media.videoSource}
        cameraMode={viewport.cameraMode}
        isMuted={viewport.isMuted}
        volume={persisted.volume}
        isFullscreen={viewport.isFullscreen}
        routeOverlayMode={viewport.routeOverlayMode}
        cinemaHud={viewport.cinemaHud}
        ghostEnabled={sim.ghostEnabled}
        onToggleGhost={sim.toggleGhost}
        rideStarted={sim.rideStarted}
        screenshotCount={rideShots.screenshots.length}
        onCaptureScreenshot={() => void rideShots.captureSnapshot('Ride Snapshot', true)}
        isRecordingClip={rideVideo.isRecording}
        recordingClipSec={rideVideo.recordingSec}
        clipCount={rideVideo.clips.length}
        onToggleRecordClip={rideVideo.toggleRecording}
        onOpenTrainerModal={() => {
          setSettingsTab('trainer');
          setActiveModal('settings');
        }}
        onOpenRouteModal={() => setActiveModal('route')}
        onOpenGarageModal={() => setActiveModal('garage')}
        onOpenWorkoutModal={() => setActiveModal('workout')}
        onCycleCamera={viewport.cycleCamera}
        onToggleMute={() => viewport.setIsMuted((m) => !m)}
        onChangeVolume={(v) => {
          persisted.setVolume(v);
          if (v > 0 && viewport.isMuted) viewport.setIsMuted(false);
        }}
        onToggleFullscreen={() => void viewport.toggleFullscreen()}
        onToggleRouteOverlay={viewport.toggleRouteOverlayButton}
        onToggleCinemaHud={() => viewport.setCinemaHud((c) => !c)}
        onToggleShortcuts={() => {
          if (activeModal === 'settings' && settingsTab === 'shortcuts') {
            setActiveModal(null);
          } else {
            setSettingsTab('shortcuts');
            setActiveModal('settings');
          }
        }}
        onStartQuickTour={handleStartQuickTour}
        onToggleQuickTour={handleToggleQuickTour}
        tourActive={tourVisible}
        onOpenSettingsModal={() => {
          setSettingsTab('settings');
          setActiveModal('settings');
        }}
        onOpenReportIssue={() => setActiveModal('report-issue')}
        canInstallApp={pwa.canInstall}
        onInstallApp={() => void pwa.promptInstall()}
        devFlythroughAvailable={devFlythroughAvailable}
        devFlythroughActive={flythroughActive}
        onToggleDevFlythrough={handleToggleDevFlythrough}
      />

      {showNoBleBanner && (
        <div
          className="glass-card"
          role="status"
          style={{
            position: 'fixed',
            top: 76,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 47,
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            justifyContent: 'center',
            maxWidth: 'calc(100vw - 32px)',
            borderColor: 'rgba(245, 158, 11, 0.45)',
          }}
        >
          <span style={{ fontSize: 13 }}>
            Desk Simulator works in this browser. To pair a Bluetooth FTMS smart trainer, open{' '}
            <strong>velotorq.com/app</strong> in desktop <strong>Chrome, Edge, or Brave</strong>.
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={handleDismissNoBleBanner}
          >
            Dismiss
          </button>
        </div>
      )}

      {showOldOriginBanner && (
        <div
          className="glass-card"
          role="status"
          style={{
            position: 'fixed',
            top: 76,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 46,
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          <span style={{ fontSize: 13 }}>
            VeloVista has moved to <strong>VeloTorq</strong> (velotorq.com). Export a backup before
            switching origins.
          </span>
          <button className="btn btn-primary btn-sm" onClick={handleExportOriginBackup}>
            Export Backup (.json)
          </button>
          <button className="btn btn-outline btn-sm" onClick={handleDismissOriginBanner}>
            Dismiss
          </button>
        </div>
      )}

      {!sim.rideStarted && sim.recoverableDraft && (
        <div
          className="glass-card"
          style={{
            position: 'fixed',
            top: 76,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 45,
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <span style={{ fontSize: 13 }}>
            Unfinished ride found ({Math.round(sim.recoverableDraft.phys.elapsedSec / 60)} min ·{' '}
            {formatDistance(sim.recoverableDraft.phys.distanceM, unitSystem, 1)})
          </span>
          <button className="btn btn-primary btn-sm" onClick={sim.resumeRecoveredDraft}>
            Resume Unfinished Ride
          </button>
          <button className="btn btn-outline btn-sm" onClick={sim.dismissRecoveredDraft}>
            Discard Draft
          </button>
        </div>
      )}

      {!sim.rideStarted && !flythroughActive && (
        <WelcomeHeroOverlay
          routeName={media.activeRoute.name}
          simModeActive={bt.telemetry.simModeActive}
          onStartRide={sim.startOrTogglePause}
          onOpenTrainerModal={() => {
            setSettingsTab('trainer');
            setActiveModal('settings');
          }}
          onOpenRouteModal={() => setActiveModal('route')}
          onStartQuickTour={handleStartQuickTour}
          onToggleQuickTour={handleToggleQuickTour}
          tourActive={tourVisible}
        />
      )}

      {sim.rideStarted && !viewport.cinemaHud && (
        <GamificationHUD
          activeSegment={sim.hud.activeSegment}
          activeSegmentRemainingM={sim.hud.activeSegmentRemainingM}
          activeSegmentElapsedSec={sim.hud.activeSegmentElapsedSec}
          segmentBestSec={
            sim.hud.activeSegment ? persisted.segmentBests[sim.hud.activeSegment.id] : undefined
          }
          toast={toast}
          unitSystem={unitSystem}
        />
      )}

      {!viewport.cinemaHud && (
        <RouteMapOverlay
          route={media.activeRoute}
          mode={viewport.routeOverlayMode}
          scaleMode={viewport.routeScaleMode}
          onChangeScaleMode={viewport.setRouteScaleMode}
          distanceM={sim.hud.routeDistanceM}
          ghostDistanceM={sim.hud.ghostDistanceM}
          ghostEnabled={sim.ghostEnabled}
          activeSegment={sim.hud.activeSegment}
          activeSegmentRemainingM={sim.hud.activeSegmentRemainingM}
          segmentBests={persisted.segmentBests}
          onChangeMode={viewport.setRouteOverlayMode}
          unitSystem={unitSystem}
        />
      )}

      {!viewport.cinemaHud && (
        <>
          <BottomCockpit
            controlMode={resistance.controlMode}
            onModeChange={resistance.setControlMode}
            virtualGear={resistance.virtualGear}
            onShiftGear={resistance.shiftGear}
            ergTargetWatts={resistance.ergTargetWatts}
            onAdjustErg={resistance.adjustErg}
            onSelectZone={resistance.selectZone}
            ftpWatts={persisted.settings.ftpWatts}
            activeWorkout={resistance.activeWorkout}
            workoutElapsedSec={resistance.workoutElapsedSec}
            workoutBiasPct={resistance.workoutBiasPct}
            onAdjustWorkoutBias={resistance.adjustWorkoutBias}
            onStopWorkout={resistance.stopWorkout}
            trainerControlReady={bt.telemetry.controlPointReady}
            simModeActive={bt.telemetry.simModeActive}
            simPowerW={sim.simPowerW}
            boostActive={sim.boostActive}
            onChangeSimPower={sim.setSimPowerW}
            onTriggerSprintBoost={sim.triggerSprintBoost}
            rideStarted={sim.rideStarted}
            isPaused={sim.isPaused}
            onStartOrTogglePause={sim.startOrTogglePause}
            onTriggerUTurn={sim.triggerUTurn}
            uTurnDisabled={!stageControls.canUTurn}
            onFinishRide={handleRequestFinishRide}
            hideFinish={flythroughActive}
          />

          <BikeComputerCard
            page={viewport.bikeComputerPage}
            onChangePage={viewport.setBikeComputerPage}
            onPrevPage={viewport.prevBikeComputerPage}
            onNextPage={viewport.nextBikeComputerPage}
            hud={sim.hud}
            displayedPowerW={sim.displayedPowerW}
            displayedCadence={sim.displayedCadence}
            heartRateBpm={bt.telemetry.heartRateBpm}
            ftpWatts={persisted.settings.ftpWatts}
            maxHrBpm={persisted.settings.maxHrBpm ?? 190}
            unitSystem={unitSystem}
            route={media.activeRoute}
            scaleMode={viewport.routeScaleMode}
            onChangeScaleMode={viewport.setRouteScaleMode}
            onExpandRoute={() => viewport.setRouteOverlayMode('expanded')}
            segmentBests={persisted.segmentBests}
            ghostEnabled={sim.ghostEnabled}
            onToggleGhost={sim.toggleGhost}
            ghostWatts={sim.ghostWatts}
            onAdjustGhostWatts={sim.adjustGhostWatts}
            ghostGapMeters={sim.ghostGapM}
            ghostGapSeconds={sim.ghostGapSec}
            isDrafting={sim.hud.isDrafting}
            activeSegment={sim.hud.activeSegment}
            activeSegmentRemainingM={sim.hud.activeSegmentRemainingM}
            activeSegmentElapsedSec={sim.hud.activeSegmentElapsedSec}
          />
        </>
      )}

      <RouteVideoModal
        open={activeModal === 'route'}
        onClose={closeModal}
        routes={media.routes}
        selectedRouteId={media.activeRoute.id}
        videoSource={media.videoSource}
        onApply={handleApplyRouteModal}
        unitSystem={unitSystem}
      />

      <WorkoutModal
        open={activeModal === 'workout'}
        onClose={closeModal}
        ftpWatts={persisted.settings.ftpWatts}
        activeWorkoutId={resistance.activeWorkout?.id ?? null}
        onStartWorkout={handleStartWorkout}
        onClearWorkout={resistance.stopWorkout}
      />

      <Suspense fallback={null}>
        {activeModal === 'settings' && (
          <SettingsSummaryModal
            open
            onClose={closeModal}
            tab={settingsTab}
            onTabChange={setSettingsTab}
            settings={persisted.settings}
            onUpdateSettings={persisted.setSettings}
            history={persisted.history}
            routes={media.routes}
            latestSummary={latestSummary}
            videoClips={latestRideClips}
            onClearHistory={persisted.clearHistory}
            onDeleteRide={persisted.deleteRideSummary}
            onExportBackup={persisted.exportHistoryBackupJson}
            onImportBackup={persisted.importHistoryBackupJson}
            onStartNewRide={handleResetRide}
            strava={{
              configured: strava.isConfigured,
              clientId: strava.config.clientId,
              proxyUrl: strava.config.proxyUrl,
              session: strava.session,
              connecting: strava.connecting,
              proxyHealth: strava.proxyHealth,
              testingProxy: strava.testingProxy,
              authError: strava.authError,
              uploadStateByRideId: strava.uploadStateByRideId,
              onConnect: strava.connect,
              onDisconnect: () => void strava.disconnect(),
              onTestProxy: () => void strava.testProxy(),
              onUploadRide: createStravaUploadRideHandler({
                flythroughActive,
                uploadRide: strava.uploadRide,
                showToast,
              }),
              onManualUpload: (ride) => {
                if (flythroughActive) {
                  showToast('Route Explorer Active', 'Exit Route Explorer before exporting to Strava', 'info');
                  return;
                }
                strava.manualUpload(ride);
              },
            }}
            trainer={{
              telemetry: bt.telemetry,
              connecting: bt.btConnecting,
              onConnectTrainer: bt.connectTrainer,
              onConnectHr: bt.connectHr,
              onDisconnect: bt.disconnect,
              onToggleSim: bt.setSimModeActive,
              simPowerW: sim.simPowerW,
              onChangeSimPower: sim.setSimPowerW,
              simCadenceRpm: sim.simCadenceRpm,
              onChangeSimCadence: sim.setSimCadenceRpm,
              onTriggerSprintBoost: sim.triggerSprintBoost,
              sprintBoostActive: sim.boostActive,
            }}
            audio={{
              volume: persisted.volume,
              isMuted: viewport.isMuted,
              onChangeVolume: (v) => {
                persisted.setVolume(v);
                if (v > 0 && viewport.isMuted) viewport.setIsMuted(false);
              },
              onToggleMute: () => viewport.setIsMuted((m) => !m),
            }}
            onOpenReportIssue={() => setActiveModal('report-issue')}
          />
        )}

        {activeModal === 'report-issue' && (
          <ReportTrainerIssueModal
            open
            onClose={closeModal}
            telemetry={bt.telemetry}
            controlMode={resistance.controlMode}
            onNotify={showToast}
          />
        )}

        {activeModal === 'garage' && (
          <GarageModal
            open
            onClose={closeModal}
            loadout={persisted.loadout}
            onChangeLoadout={persisted.setLoadout}
            hasCustomGlb={Boolean(media.customModel)}
            customModelUrl={activeModelUrl}
            onClearCustomGlb={media.clearCustomModel}
            onResetDefaultGlb={media.resetToDefaultModel}
            unitSystem={unitSystem}
          />
        )}
      </Suspense>

      {import.meta.env.DEV && DevFlythroughBar && devFlythroughAvailable && flythroughActive && (
        <Suspense fallback={null}>
          <DevFlythroughBar
            route={media.activeRoute}
            routeDistanceM={sim.hud.routeDistanceM}
            elevationM={sim.hud.elevationM}
            gradePct={sim.hud.smoothedGradePct}
            isPaused={sim.isPaused}
            speedMultiplier={flythroughSpeed}
            unitSystem={unitSystem}
            onTogglePause={sim.startOrTogglePause}
            onChangeSpeed={setFlythroughSpeed}
            onJumpToDistance={sim.jumpToRouteDistance}
            onNudgeDistance={sim.nudgeRouteDistance}
            onClose={handleToggleDevFlythrough}
          />
        </Suspense>
      )}

      <ModalShell
        open={finishPromptOpen}
        onClose={handleResumeFromFinish}
        title="Finish Ride?"
        elevated
      >
        <div className="modal-section">
          <p className="muted-tip">
            Save this ride to your history ({formatDistance(sim.hud.distanceM, unitSystem, 2)}),
            discard it, or resume riding.
          </p>
          <div className="inline-row compact-top" style={{ flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={handleSaveFinishedRide}>
              Save Ride
            </button>
            <button className="btn btn-outline" onClick={handleDiscardRide}>
              Discard Ride
            </button>
            <button className="btn btn-outline" onClick={handleResumeFromFinish}>
              Resume
            </button>
          </div>
        </div>
      </ModalShell>

      <ModalShell
        open={Boolean(pendingRouteChange)}
        onClose={cancelPendingRouteChange}
        title="Switch Route Mid-Ride?"
        elevated
      >
        <div className="modal-section">
          <p className="muted-tip">
            Switching to <strong>{pendingRouteChange?.route.name}</strong> resets your current
            unsaved ride so GPS tracks stay clean.
          </p>
          <div className="inline-row compact-top" style={{ flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={handleConfirmRouteChange}>
              Switch &amp; Reset Ride
            </button>
            <button className="btn btn-outline" onClick={cancelPendingRouteChange}>
              Keep Current Ride
            </button>
          </div>
        </div>
      </ModalShell>

      <QuickTourOverlay
        open={tourVisible}
        step={quickTour.currentStep}
        stepIndex={quickTour.stepIndex}
        totalSteps={quickTour.totalSteps}
        onNext={quickTour.nextStep}
        onPrev={quickTour.prevStep}
        onGoToStep={quickTour.goToStep}
        onDismiss={quickTour.dismissTour}
        riderProfileSummary={`${formatWeight(persisted.settings.riderWeightKg, unitSystem, 0)} · ${persisted.settings.ftpWatts} W FTP`}
        onOpenRiderProfile={() => {
          setSettingsTab('settings');
          setActiveModal('settings');
        }}
      />
    </div>
  );
}
