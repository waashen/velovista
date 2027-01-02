import { useCallback, useEffect, useRef, useState } from 'react';
import {
  QUICK_TOUR_STEPS,
  clampTourStepIndex,
  clearQuickTourDismissed,
  persistQuickTourDismissed,
  shouldAutoStartQuickTour,
  type QuickTourStep,
} from '../services/quickTour';

export interface UseQuickTourOptions {
  rideStarted: boolean;
  hasActiveModal: boolean;
  flythroughActive: boolean;
}

export interface UseQuickTourResult {
  isOpen: boolean;
  stepIndex: number;
  totalSteps: number;
  currentStep: QuickTourStep;
  isFirstStep: boolean;
  isLastStep: boolean;
  startTour: () => void;
  nextStep: () => void;
  prevStep: () => void;
  goToStep: (index: number) => void;
  dismissTour: () => void;
}

function getSafeStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function useQuickTour({
  rideStarted,
  hasActiveModal,
  flythroughActive,
}: UseQuickTourOptions): UseQuickTourResult {
  const totalSteps = QUICK_TOUR_STEPS.length;

  const [isOpen, setIsOpen] = useState<boolean>(() =>
    shouldAutoStartQuickTour({
      storage: getSafeStorage(),
      rideStarted,
      hasActiveModal,
      flythroughActive,
    }),
  );
  const [stepIndex, setStepIndex] = useState(0);
  const prevRideStartedRef = useRef(rideStarted);

  const dismissTour = useCallback(() => {
    setIsOpen(false);
    persistQuickTourDismissed(getSafeStorage());
  }, []);

  // Auto-dismiss if the user starts riding or enables flythrough.
  // Modals temporarily hide the tour overlay (controlled by caller) so users can open Rider Profile
  // from Step 2 to set Weight & FTP and resume right where they left off.
  useEffect(() => {
    const rideJustStarted = !prevRideStartedRef.current && rideStarted;
    prevRideStartedRef.current = rideStarted;

    if (!isOpen) return;
    if (flythroughActive || rideJustStarted) {
      dismissTour();
    }
  }, [isOpen, flythroughActive, rideStarted, dismissTour]);

  const startTour = useCallback(() => {
    clearQuickTourDismissed(getSafeStorage());
    setStepIndex(0);
    setIsOpen(true);
  }, []);

  const nextStep = useCallback(() => {
    if (stepIndex >= totalSteps - 1) {
      dismissTour();
      return;
    }
    setStepIndex((idx) => clampTourStepIndex(idx + 1, totalSteps));
  }, [stepIndex, totalSteps, dismissTour]);

  const prevStep = useCallback(() => {
    setStepIndex((idx) => clampTourStepIndex(idx - 1, totalSteps));
  }, [totalSteps]);

  const goToStep = useCallback(
    (index: number) => {
      setStepIndex(clampTourStepIndex(index, totalSteps));
    },
    [totalSteps],
  );

  const currentStep = QUICK_TOUR_STEPS[clampTourStepIndex(stepIndex, totalSteps)] ?? QUICK_TOUR_STEPS[0]!;

  return {
    isOpen,
    stepIndex,
    totalSteps,
    currentStep,
    isFirstStep: stepIndex <= 0,
    isLastStep: stepIndex >= totalSteps - 1,
    startTour,
    nextStep,
    prevStep,
    goToStep,
    dismissTour,
  };
}
