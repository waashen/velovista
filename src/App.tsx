import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type { RideSummary, RouteDefinition, WorkoutDefinition } from './types/ride';
import type { ActiveModal, SettingsModalTab } from './types/ui';
import { usePersistedRideData } from './hooks/usePersistedRideData';
import { useToast } from './hooks/useToast';
import { useRouteMedia } from './hooks/useRouteMedia';
import { useResistanceWorkout } from './hooks/useResistanceWorkout';
import { useTrainerBluetooth } from './hooks/useTrainerBluetooth';
import { useViewportControls } from './hooks/useViewportControls';
import { useRideSimulation } from './hooks/useRideSimulation';
import { useCockpitShortcuts } from './hooks/useCockpitShortcuts';
import { VideoStage } from './components/VideoStage';
import { TopHeaderBar } from './components/Cockpit/TopHeaderBar';
import { WelcomeHeroOverlay } from './components/Cockpit/WelcomeHeroOverlay';
import { SimInlineStrip } from './components/Cockpit/SimInlineStrip';
import { BottomCockpit } from './components/Cockpit/BottomCockpit';
import { GamificationHUD } from './components/GamificationHUD';
import { RouteMapOverlay } from './components/RouteMapOverlay';
import { TrainerModal } from './components/Modals/TrainerModal';
import { RouteVideoModal } from './components/Modals/RouteVideoModal';
import { WorkoutModal } from './components/Modals/WorkoutModal';
import { ShortcutsModal } from './components/Modals/ShortcutsModal';

const SettingsSummaryModal = lazy(() => import('./components/Modals/SettingsSummaryModal'));
const GarageModal = lazy(() => import('./components/Modals/GarageModal'));

export default function App() {
  const { toast, showToast } = useToast();
  const persisted = usePersistedRideData();
  const media = useRouteMedia();
  const viewport = useViewportControls({ onNotify: showToast });

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsModalTab>('settings');
  const [latestSummary, setLatestSummary] = useState<RideSummary | null>(null);
  const [routeGradePct, setRouteGradePct] = useState(0);

  const resistance = useResistanceWorkout({
    ftpWatts: persisted.settings.ftpWatts,
    trainerDifficultyPct: persisted.settings.trainerDifficultyPct,
    routeGradePct,
    onNotify: showToast,
  });

  const bt = useTrainerBluetooth({
    controlMode: resistance.controlMode,
    ergTargetWatts: resistance.ergTargetWatts,
    effectiveGradePct: resistance.effectiveGradePct,
    virtualGear: resistance.virtualGear,
    trainerDifficultyPct: persisted.settings.trainerDifficultyPct,
    onNotify: showToast,
  });

  const handleWorkoutComplete = useCallback(() => {
    resistance.stopWorkout();
  }, [resistance.stopWorkout]);

  const sim = useRideSimulation({
    activeRoute: media.activeRoute,
    settings: persisted.settings,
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
  });

  useEffect(() => {
    setRouteGradePct(sim.hud.gradePct);
  }, [sim.hud.gradePct]);

  const closeModal = useCallback(() => setActiveModal(null), []);

  const handleSelectRoute = useCallback(
    (route: RouteDefinition) => {
      media.setActiveRoute(route);
      sim.resetForRouteChange(route);
      if (media.videoSource.kind === 'procedural') {
        media.setVideoSource({ kind: 'procedural', theme: route.theme });
      }
    },
    [media.setActiveRoute, media.videoSource.kind, media.setVideoSource, sim.resetForRouteChange],
  );

  const handleImportGpxRoute = useCallback(
    (newRoute: RouteDefinition) => {
      media.addGpxRoute(newRoute);
      sim.resetForRouteChange(newRoute);
      if (media.videoSource.kind === 'procedural') {
        media.setVideoSource({ kind: 'procedural', theme: newRoute.theme });
      }
      showToast(
        'GPX Route Imported',
        `${newRoute.name} (${(newRoute.distanceM / 1000).toFixed(1)} km)`,
        'info',
      );
    },
    [
      media.addGpxRoute,
      media.videoSource.kind,
      media.setVideoSource,
      sim.resetForRouteChange,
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

  const handleFinishRide = useCallback(() => {
    const summary = sim.finishRide();
    setLatestSummary(summary);
    persisted.appendRideSummary(summary);
    setSettingsTab('summary');
    setActiveModal('settings');
  }, [sim.finishRide, persisted.appendRideSummary]);

  const handleResetRide = useCallback(() => {
    sim.resetRide();
    resistance.resetWorkoutClock();
  }, [sim.resetRide, resistance.resetWorkoutClock]);

  useCockpitShortcuts({
    controlMode: resistance.controlMode,
    simModeActive: bt.telemetry.simModeActive,
    onToggleMode: resistance.toggleControlMode,
    onShiftGear: resistance.shiftGear,
    onAdjustErg: resistance.adjustErg,
    onSelectZone: resistance.selectZone,
    onStartOrTogglePause: sim.startOrTogglePause,
    onTriggerSprintBoost: sim.triggerSprintBoost,
    onToggleCinemaHud: () => viewport.setCinemaHud((c) => !c),
    onToggleFullscreen: () => void viewport.toggleFullscreen(),
    onToggleMute: () => viewport.setIsMuted((m) => !m),
    onCycleCamera: viewport.cycleCamera,
    onToggleGarage: () => setActiveModal((m) => (m === 'garage' ? null : 'garage')),
    onCycleRouteOverlay: viewport.cycleRouteOverlay,
    onToggleShortcuts: () => setActiveModal((m) => (m === 'shortcuts' ? null : 'shortcuts')),
    onEscape: () => {
      setActiveModal(null);
      viewport.setRouteOverlayMode((m) => (m === 'expanded' ? 'mini' : m));
    },
  });

  const isVideoMode = media.videoSource.kind !== 'procedural';
  const unlinkVideoSpeed = Boolean(persisted.settings.unlinkVideoSpeedFromPower);
  const effectivePlaybackRate = unlinkVideoSpeed
    ? sim.isPaused
      ? 0
      : 1
    : sim.hud.playbackRate;

  const handleChangeUnlinkVideoSpeed = useCallback(
    (unlinked: boolean) => {
      persisted.setSettings((s) => ({ ...s, unlinkVideoSpeedFromPower: unlinked }));
    },
    [persisted.setSettings],
  );

  return (
    <div className={`app-shell ${viewport.cinemaHud ? 'cinema-mode' : ''}`}>
      <VideoStage
        source={media.videoSource}
        route={media.activeRoute}
        distanceM={sim.hud.distanceM}
        speedKmh={sim.hud.speedKmh}
        powerW={sim.displayedPowerW}
        cadenceRpm={sim.displayedCadence}
        ftpWatts={persisted.settings.ftpWatts}
        playbackRate={effectivePlaybackRate}
        ghostDistanceM={sim.hud.ghostDistanceM}
        ghostSpeedKmh={sim.hud.ghostSpeedKmh}
        ghostWatts={sim.ghostWatts}
        ghostEnabled={sim.ghostEnabled}
        ghostStyle={viewport.ghostStyle}
        isDrafting={sim.hud.isDrafting}
        cameraMode={viewport.cameraMode}
        customModelUrl={media.customModel?.url ?? null}
        loadout={persisted.loadout}
        isPaused={sim.isPaused}
        isMuted={viewport.isMuted}
        volume={persisted.volume}
        suspended={activeModal === 'garage'}
        onFallbackToProcedural={media.fallbackToProcedural}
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
        hasInstallPrompt={Boolean(viewport.installPrompt)}
        routeOverlayMode={viewport.routeOverlayMode}
        cinemaHud={viewport.cinemaHud}
        onOpenTrainerModal={() => setActiveModal('trainer')}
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
        onPromptInstall={viewport.promptInstall}
        onToggleRouteOverlay={viewport.toggleRouteOverlayButton}
        onToggleCinemaHud={() => viewport.setCinemaHud((c) => !c)}
        onToggleShortcuts={() => setActiveModal((m) => (m === 'shortcuts' ? null : 'shortcuts'))}
        onOpenSettingsModal={() => {
          setSettingsTab('settings');
          setActiveModal('settings');
        }}
      />

      {!sim.rideStarted && (
        <WelcomeHeroOverlay
          routeName={media.activeRoute.name}
          simModeActive={bt.telemetry.simModeActive}
          onStartRide={sim.startOrTogglePause}
          onOpenTrainerModal={() => setActiveModal('trainer')}
          onOpenRouteModal={() => setActiveModal('route')}
        />
      )}

      {sim.rideStarted && !viewport.cinemaHud && (
        <GamificationHUD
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
          segmentBestSec={
            sim.hud.activeSegment ? persisted.segmentBests[sim.hud.activeSegment.id] : undefined
          }
          flowCharge={sim.hud.flowCharge}
          flowMultiplier={sim.hud.flowMultiplier}
          rideXp={sim.hud.rideXp}
          toast={toast}
        />
      )}

      {!viewport.cinemaHud && (
        <RouteMapOverlay
          route={media.activeRoute}
          mode={viewport.routeOverlayMode}
          rideStarted={sim.rideStarted}
          distanceM={sim.hud.distanceM}
          ghostDistanceM={sim.hud.ghostDistanceM}
          ghostEnabled={sim.ghostEnabled}
          activeSegment={sim.hud.activeSegment}
          activeSegmentRemainingM={sim.hud.activeSegmentRemainingM}
          segmentBests={persisted.segmentBests}
          onChangeMode={viewport.setRouteOverlayMode}
        />
      )}

      {sim.rideStarted && bt.telemetry.simModeActive && !viewport.cinemaHud && (
        <SimInlineStrip
          simPowerW={sim.simPowerW}
          boostActive={sim.boostActive}
          onChangeSimPower={sim.setSimPowerW}
          onTriggerSprintBoost={sim.triggerSprintBoost}
        />
      )}

      <BottomCockpit
        route={media.activeRoute}
        hud={sim.hud}
        displayedPowerW={sim.displayedPowerW}
        displayedCadence={sim.displayedCadence}
        heartRateBpm={bt.telemetry.heartRateBpm}
        ftpWatts={persisted.settings.ftpWatts}
        controlMode={resistance.controlMode}
        onModeChange={resistance.setControlMode}
        virtualGear={resistance.virtualGear}
        onShiftGear={resistance.shiftGear}
        effectiveGradePct={resistance.effectiveGradePct}
        ergTargetWatts={resistance.ergTargetWatts}
        onAdjustErg={resistance.adjustErg}
        onSelectZone={resistance.selectZone}
        activeWorkout={resistance.activeWorkout}
        workoutElapsedSec={resistance.workoutElapsedSec}
        workoutBiasPct={resistance.workoutBiasPct}
        onAdjustWorkoutBias={resistance.adjustWorkoutBias}
        onStopWorkout={resistance.stopWorkout}
        trainerControlReady={bt.telemetry.controlPointReady}
        ghostEnabled={sim.ghostEnabled}
        rideStarted={sim.rideStarted}
        isPaused={sim.isPaused}
        isVideoMode={isVideoMode}
        effectivePlaybackRate={effectivePlaybackRate}
        unlinkVideoSpeedFromPower={unlinkVideoSpeed}
        onChangeUnlinkVideoSpeed={handleChangeUnlinkVideoSpeed}
        onStartOrTogglePause={sim.startOrTogglePause}
        onFinishRide={handleFinishRide}
      />

      <ShortcutsModal open={activeModal === 'shortcuts'} onClose={closeModal} />

      <TrainerModal
        open={activeModal === 'trainer'}
        onClose={closeModal}
        telemetry={bt.telemetry}
        connecting={bt.btConnecting}
        onConnectTrainer={bt.connectTrainer}
        onConnectHr={bt.connectHr}
        onDisconnect={bt.disconnect}
        onToggleSim={bt.setSimModeActive}
        simPowerW={sim.simPowerW}
        onChangeSimPower={sim.setSimPowerW}
        simCadenceRpm={sim.simCadenceRpm}
        onChangeSimCadence={sim.setSimCadenceRpm}
        onTriggerSprintBoost={sim.triggerSprintBoost}
        sprintBoostActive={sim.boostActive}
      />

      <RouteVideoModal
        open={activeModal === 'route'}
        onClose={closeModal}
        routes={media.routes}
        selectedRouteId={media.activeRoute.id}
        onSelectRoute={handleSelectRoute}
        onImportGpxRoute={handleImportGpxRoute}
        videoSource={media.videoSource}
        onSelectVideoSource={(next) => {
          media.setVideoSource(next);
          if (next.kind === 'youtube') {
            showToast('Video Source Loaded', next.title ?? next.videoId, 'info');
          } else if (next.kind === 'local') {
            showToast('Local Video Loaded', next.fileName, 'info');
          }
        }}
        baseVideoWatts={persisted.settings.baseVideoWatts}
        onChangeBaseVideoWatts={(w) =>
          persisted.setSettings((s) => ({ ...s, baseVideoWatts: w }))
        }
        unlinkVideoSpeedFromPower={unlinkVideoSpeed}
        onChangeUnlinkVideoSpeed={handleChangeUnlinkVideoSpeed}
        ghostStyle={viewport.ghostStyle}
        onChangeGhostStyle={viewport.setGhostStyle}
        customModelName={media.customModel?.fileName ?? null}
        onImportCustomModel={(url, fileName) => {
          media.importCustomModel(url, fileName);
          showToast('3D Model Loaded', fileName, 'info');
        }}
        onClearCustomModel={media.clearCustomModel}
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
            onClearHistory={persisted.clearHistory}
            onStartNewRide={handleResetRide}
          />
        )}

        {activeModal === 'garage' && (
          <GarageModal
            open
            onClose={closeModal}
            loadout={persisted.loadout}
            onChangeLoadout={persisted.setLoadout}
            hasCustomGlb={Boolean(media.customModel)}
          />
        )}
      </Suspense>
    </div>
  );
}
