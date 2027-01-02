import { useEffect, useRef } from 'react';
import type { ControlMode } from '../types/ride';
import { ZONE_PRESETS } from '../services/powerZones';
import { computeFlythroughNudgeMeters } from '../utils/devRouteFlythrough';

export interface CockpitShortcutHandlers {
  controlMode: ControlMode;
  simModeActive: boolean;
  modalOpen?: boolean;
  onToggleMode: () => void;
  onShiftGear: (delta: number) => void;
  onAdjustErg: (deltaW: number) => void;
  onSelectZone: (ftpFactor: number) => void;
  onStartOrTogglePause: () => void;
  onTriggerSprintBoost: () => void;
  onTriggerUTurn: () => void;
  onToggleCinemaHud: () => void;
  onToggleFullscreen: () => void;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onToggleGarage: () => void;
  onToggleShortcuts: () => void;
  onPrevComputerPage?: () => void;
  onNextComputerPage?: () => void;
  onFlythroughNudge?: (deltaM: number) => void;
  onEscape: () => void;
}

export function useCockpitShortcuts(handlers: CockpitShortcutHandlers) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const h = handlersRef.current;
      const el = e.target as HTMLElement | null;

      if (e.key === 'Escape') {
        el?.blur?.();
        h.onEscape();
        return;
      }

      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const key = e.key.toLowerCase();

      if (h.modalOpen) {
        if (key === 'g') {
          e.preventDefault();
          h.onToggleGarage();
        } else if (e.key === '?') {
          e.preventDefault();
          h.onToggleShortcuts();
        }
        return;
      }

      if (key === 'm') {
        e.preventDefault();
        h.onToggleMode();
      } else if (e.key === 'ArrowUp' || key === 'w' || e.key === '=') {
        e.preventDefault();
        if (h.controlMode === 'SIM') h.onShiftGear(1);
        else h.onAdjustErg(e.shiftKey ? 25 : 5);
      } else if (e.key === 'ArrowDown' || key === 's' || e.key === '-') {
        e.preventDefault();
        if (h.controlMode === 'SIM') h.onShiftGear(-1);
        else h.onAdjustErg(e.shiftKey ? -25 : -5);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (h.onFlythroughNudge) {
          h.onFlythroughNudge(-computeFlythroughNudgeMeters(e.shiftKey));
        } else {
          h.onPrevComputerPage?.();
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (h.onFlythroughNudge) {
          h.onFlythroughNudge(computeFlythroughNudgeMeters(e.shiftKey));
        } else {
          h.onNextComputerPage?.();
        }
      } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
        const preset = ZONE_PRESETS[Number(e.key) - 1];
        if (preset) h.onSelectZone(preset.ftpFactor);
      } else if (e.code === 'Space') {
        if (el?.closest?.('.quick-tour-card')) return;
        e.preventDefault();
        h.onStartOrTogglePause();
      } else if (key === 'b' && h.simModeActive) {
        e.preventDefault();
        h.onTriggerSprintBoost();
      } else if (key === 't') {
        e.preventDefault();
        h.onTriggerUTurn();
      } else if (key === 'h') {
        e.preventDefault();
        h.onToggleCinemaHud();
      } else if (key === 'f') {
        e.preventDefault();
        h.onToggleFullscreen();
      } else if (key === 'u') {
        e.preventDefault();
        h.onToggleMute();
      } else if (key === 'c') {
        e.preventDefault();
        h.onCycleCamera();
      } else if (key === 'g') {
        e.preventDefault();
        h.onToggleGarage();
      } else if (e.key === '?') {
        e.preventDefault();
        h.onToggleShortcuts();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
