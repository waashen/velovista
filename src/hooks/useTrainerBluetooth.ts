import { useCallback, useEffect, useRef, useState } from 'react';
import type { ControlMode, TrainerTelemetry } from '../types/ride';
import type { RideToast } from '../types/ui';
import { TrainerBluetoothManager } from '../services/trainerBluetooth';
import type { SimulationEnvParams } from '../core/devices/types';
import { trackFunnelEvent } from '../services/opsClient';

interface UseTrainerBluetoothOptions {
  controlMode: ControlMode;
  ergTargetWatts: number;
  ergReliefTargetWatts?: number | null;
  effectiveGradePct: number;
  virtualGear?: number;
  trainerDifficultyPct?: number;
  simulationEnv?: SimulationEnvParams;
  onNotify: (title: string, subtitle: string, type?: RideToast['type']) => void;
}

const INITIAL_TELEMETRY: TrainerTelemetry = {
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
};

export function useTrainerBluetooth({
  controlMode,
  ergTargetWatts,
  ergReliefTargetWatts = null,
  effectiveGradePct,
  virtualGear,
  trainerDifficultyPct,
  simulationEnv,
  onNotify,
}: UseTrainerBluetoothOptions) {
  const [telemetry, setTelemetry] = useState<TrainerTelemetry>(INITIAL_TELEMETRY);
  const [btConnecting, setBtConnecting] = useState(false);

  const btManagerRef = useRef<TrainerBluetoothManager | null>(null);
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const lastSyncRef = useRef<{
    controlMode: ControlMode;
    ergTargetWatts: number;
    effectiveGradePct: number;
    virtualGear?: number;
    trainerDifficultyPct?: number;
    connected: boolean;
    controlPointReady: boolean;
  } | null>(null);

  useEffect(() => {
    const mgr = new TrainerBluetoothManager({
      onTelemetry: (data) => {
        setTelemetry((prev) => ({
          ...prev,
          powerW: data.powerW !== undefined ? Math.max(0, data.powerW) : prev.powerW,
          cadenceRpm: data.cadenceRpm !== undefined ? Math.max(0, data.cadenceRpm) : prev.cadenceRpm,
          trainerSpeedKmh:
            data.trainerSpeedKmh !== undefined
              ? Math.max(0, data.trainerSpeedKmh)
              : prev.trainerSpeedKmh,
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
          supportedPowerRange: st.supportedPowerRange ?? null,
        }));
        if (st.connected) {
          trackFunnelEvent('trainer_pair_success', {
            protocol: st.protocol ?? 'unknown',
            controlReady: st.controlPointReady,
          });
          onNotifyRef.current(
            'Smart Trainer Paired',
            `${st.deviceName} (${st.protocol}) ready`,
            'info',
          );
        } else if (st.error) {
          trackFunnelEvent('trainer_pair_error', { hasError: true });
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
      btManagerRef.current = null;
    };
  }, []);

  // Consolidated resistance sync (immediate on mode/ERG/gear/difficulty/connection change,
  // throttled on continuous SIM route grade updates without double-firing).
  useEffect(() => {
    const mgr = btManagerRef.current;
    if (!mgr || !telemetry.connected || !telemetry.controlPointReady) {
      lastSyncRef.current = null;
      return;
    }

    const prev = lastSyncRef.current;
    const connectionChanged =
      !prev ||
      prev.connected !== telemetry.connected ||
      prev.controlPointReady !== telemetry.controlPointReady;
    const modeChanged = !prev || prev.controlMode !== controlMode;
    const gearChanged = prev !== null && prev.virtualGear !== virtualGear;
    const difficultyChanged =
      prev !== null && prev.trainerDifficultyPct !== trainerDifficultyPct;
    const largeGradeJump =
      prev !== null &&
      virtualGear === undefined &&
      trainerDifficultyPct === undefined &&
      Math.abs(effectiveGradePct - prev.effectiveGradePct) >= 0.6;

    const desiredErgWatts = ergReliefTargetWatts ?? ergTargetWatts;
    const forceImmediate =
      connectionChanged || modeChanged || gearChanged || difficultyChanged || largeGradeJump;

    if (controlMode === 'ERG') {
      if (connectionChanged || modeChanged || !prev || prev.ergTargetWatts !== desiredErgWatts) {
        mgr.sendErgTargetPower(desiredErgWatts, connectionChanged || modeChanged);
      }
    } else if (forceImmediate) {
      mgr.sendSimulationGrade(effectiveGradePct, true, simulationEnv);
    } else if (!prev || prev.effectiveGradePct !== effectiveGradePct) {
      mgr.sendSimulationGrade(effectiveGradePct, false, simulationEnv);
    }

    lastSyncRef.current = {
      controlMode,
      ergTargetWatts: desiredErgWatts,
      effectiveGradePct,
      virtualGear,
      trainerDifficultyPct,
      connected: telemetry.connected,
      controlPointReady: telemetry.controlPointReady,
    };
  }, [
    controlMode,
    ergTargetWatts,
    ergReliefTargetWatts,
    effectiveGradePct,
    virtualGear,
    trainerDifficultyPct,
    simulationEnv,
    telemetry.connected,
    telemetry.controlPointReady,
  ]);

  const connectTrainer = useCallback(async () => {
    setBtConnecting(true);
    try {
      await btManagerRef.current?.connectTrainer();
    } catch (err) {
      trackFunnelEvent('trainer_pair_error', { hasError: true });
      setTelemetry((prev) => ({
        ...prev,
        lastError: err instanceof Error ? err.message : 'Bluetooth pairing cancelled.',
      }));
    } finally {
      setBtConnecting(false);
    }
  }, []);

  const connectHr = useCallback(async () => {
    try {
      await btManagerRef.current?.connectHeartRateStrap();
    } catch (err) {
      setTelemetry((prev) => ({
        ...prev,
        lastError: err instanceof Error ? err.message : 'HR pairing cancelled.',
      }));
    }
  }, []);

  const disconnect = useCallback(() => {
    btManagerRef.current?.disconnect();
  }, []);

  const setSimModeActive = useCallback((enabled: boolean) => {
    setTelemetry((prev) => ({ ...prev, simModeActive: enabled }));
  }, []);

  return {
    telemetry,
    btConnecting,
    connectTrainer,
    connectHr,
    disconnect,
    setSimModeActive,
  };
}
