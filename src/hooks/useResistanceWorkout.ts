import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ControlMode, WorkoutDefinition } from '../types/ride';
import type { RideToast } from '../types/ui';
import { clamp } from '../utils/math';
import {
  computeEffectiveTrainerGrade,
  MAX_VIRTUAL_GEAR,
  MIN_VIRTUAL_GEAR,
  NEUTRAL_VIRTUAL_GEAR,
} from '../services/virtualDrivetrain';
import { computeWorkoutTargetWatts, getWorkoutStepAt } from '../services/workoutEngine';

export interface UseResistanceWorkoutOptions {
  ftpWatts: number;
  trainerDifficultyPct: number;
  routeGradePct: number;
  onNotify?: (title: string, subtitle: string, type?: RideToast['type']) => void;
}

export function useResistanceWorkout({
  ftpWatts,
  trainerDifficultyPct,
  routeGradePct,
  onNotify,
}: UseResistanceWorkoutOptions) {
  const [controlMode, setControlMode] = useState<ControlMode>('SIM');
  const [virtualGear, setVirtualGear] = useState<number>(NEUTRAL_VIRTUAL_GEAR);
  const [ergTargetWatts, setErgTargetWatts] = useState<number>(165);
  const [activeWorkout, setActiveWorkout] = useState<WorkoutDefinition | null>(null);
  const [workoutElapsedSec, setWorkoutElapsedSec] = useState<number>(0);
  const [workoutBiasPct, setWorkoutBiasPct] = useState<number>(100);

  const workoutElapsedRef = useRef(workoutElapsedSec);
  workoutElapsedRef.current = workoutElapsedSec;

  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  // Immediately update ERG target watts when workout bias or FTP changes during an active workout (even if paused).
  useEffect(() => {
    if (!activeWorkout) return;
    const step = getWorkoutStepAt(activeWorkout, workoutElapsedRef.current);
    if (!step.isComplete) {
      const nextTarget = computeWorkoutTargetWatts(
        ftpWatts,
        step.block.ftpFactor,
        workoutBiasPct,
      );
      setErgTargetWatts((prev) => (prev === nextTarget ? prev : nextTarget));
    }
  }, [activeWorkout, workoutBiasPct, ftpWatts]);

  const effectiveGradePct = useMemo(
    () => computeEffectiveTrainerGrade(routeGradePct, virtualGear, trainerDifficultyPct),
    [routeGradePct, virtualGear, trainerDifficultyPct],
  );

  const toggleControlMode = useCallback(() => {
    setControlMode((m) => (m === 'SIM' ? 'ERG' : 'SIM'));
  }, []);

  const shiftGear = useCallback((delta: number) => {
    setVirtualGear((g) => clamp(g + delta, MIN_VIRTUAL_GEAR, MAX_VIRTUAL_GEAR));
  }, []);

  const adjustErg = useCallback((deltaW: number) => {
    setErgTargetWatts((w) => clamp(Math.round(w + deltaW), 50, 800));
  }, []);

  const selectZone = useCallback(
    (ftpFactor: number) => {
      setControlMode('ERG');
      setErgTargetWatts(clamp(Math.round(ftpWatts * ftpFactor), 50, 800));
    },
    [ftpWatts],
  );

  const adjustWorkoutBias = useCallback((delta: number) => {
    setWorkoutBiasPct((b) => clamp(b + delta, 50, 150));
  }, []);

  const resetWorkoutClock = useCallback(() => {
    workoutElapsedRef.current = 0;
    setWorkoutElapsedSec(0);
  }, []);

  const startWorkout = useCallback(
    (wo: WorkoutDefinition) => {
      setActiveWorkout(wo);
      workoutElapsedRef.current = 0;
      setWorkoutElapsedSec(0);
      setControlMode('ERG');
      if (wo.blocks.length > 0) {
        const firstTarget = computeWorkoutTargetWatts(
          ftpWatts,
          wo.blocks[0].ftpFactor,
          workoutBiasPct,
        );
        setErgTargetWatts(firstTarget);
      }
      onNotifyRef.current?.('ERG Workout Started', wo.name, 'info');
    },
    [ftpWatts, workoutBiasPct],
  );

  const stopWorkout = useCallback(() => {
    setActiveWorkout(null);
  }, []);

  return {
    controlMode,
    setControlMode,
    toggleControlMode,
    virtualGear,
    setVirtualGear,
    ergTargetWatts,
    setErgTargetWatts,
    activeWorkout,
    setActiveWorkout,
    workoutElapsedSec,
    setWorkoutElapsedSec,
    workoutBiasPct,
    setWorkoutBiasPct,
    effectiveGradePct,
    shiftGear,
    adjustErg,
    selectZone,
    adjustWorkoutBias,
    startWorkout,
    stopWorkout,
    resetWorkoutClock,
  };
}
