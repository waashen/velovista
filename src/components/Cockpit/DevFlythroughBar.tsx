import { useState, type FormEvent } from 'react';
import { Pause, Play, X } from 'lucide-react';
import type { RouteDefinition, UnitSystem } from '../../types/ride';
import { resolveRouteDistance } from '../../services/routeEngine';
import {
  FLYTHROUGH_SPEED_MULTIPLIERS,
  type FlythroughSpeedMultiplier,
} from '../../utils/devRouteFlythrough';
import { formatDistance, formatElevation } from '../../utils/units';

export interface DevFlythroughBarProps {
  route: RouteDefinition;
  routeDistanceM: number;
  elevationM: number;
  gradePct: number;
  isPaused: boolean;
  speedMultiplier: FlythroughSpeedMultiplier;
  unitSystem: UnitSystem;
  onTogglePause: () => void;
  onChangeSpeed: (multiplier: FlythroughSpeedMultiplier) => void;
  onJumpToDistance: (distanceM: number) => void;
  onNudgeDistance: (deltaM: number) => void;
  onClose: () => void;
}

export function DevFlythroughBar({
  route,
  routeDistanceM,
  elevationM,
  gradePct,
  isPaused,
  speedMultiplier,
  unitSystem,
  onTogglePause,
  onChangeSpeed,
  onJumpToDistance,
  onNudgeDistance,
  onClose,
}: DevFlythroughBarProps) {
  const [jumpInput, setJumpInput] = useState('');
  const maxDistM = Math.max(1, Math.round(route.distanceM));
  const resolved = resolveRouteDistance(route, routeDistanceM);
  const effectiveDistM = Math.min(maxDistM, Math.max(0, resolved.effectiveDistanceM));

  const handleJumpSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number(jumpInput);
    if (!Number.isFinite(parsed)) return;
    onJumpToDistance(parsed);
    setJumpInput('');
  };

  return (
    <div
      className="dev-flythrough-bar glass-card"
      role="region"
      aria-label="Localhost route explorer"
    >
      <div className="dev-flythrough-row">
        <div className="dev-flythrough-status">
          <span className="dev-flythrough-badge">DEV · EXPLORE</span>
          <span className="dev-flythrough-note">Recording, PBs &amp; Strava suppressed</span>
        </div>

        <div className="dev-flythrough-controls">
          <button
            type="button"
            className="mini-pill active"
            onClick={onTogglePause}
            title={isPaused ? 'Resume flythrough [Space]' : 'Pause flythrough [Space]'}
          >
            {isPaused ? <Play size={12} /> : <Pause size={12} />}
            <span>{isPaused ? 'Play' : 'Pause'}</span>
          </button>

          <div className="mini-pill-group" role="group" aria-label="Flythrough speed">
            {FLYTHROUGH_SPEED_MULTIPLIERS.map((mult) => (
              <button
                key={mult}
                type="button"
                className={`mini-pill ${speedMultiplier === mult ? 'active' : ''}`}
                onClick={() => onChangeSpeed(mult)}
              >
                {mult}×
              </button>
            ))}
          </div>

          <div className="mini-pill-group" role="group" aria-label="Distance nudge">
            <button
              type="button"
              className="mini-pill"
              onClick={() => onNudgeDistance(-500)}
              title="Back 500m [Shift+←]"
            >
              -500m
            </button>
            <button
              type="button"
              className="mini-pill"
              onClick={() => onNudgeDistance(-100)}
              title="Back 100m [←]"
            >
              -100m
            </button>
            <button
              type="button"
              className="mini-pill"
              onClick={() => onNudgeDistance(100)}
              title="Forward 100m [→]"
            >
              +100m
            </button>
            <button
              type="button"
              className="mini-pill"
              onClick={() => onNudgeDistance(500)}
              title="Forward 500m [Shift+→]"
            >
              +500m
            </button>
          </div>

          <button
            type="button"
            className="mini-pill"
            onClick={onClose}
            title="Exit route explorer"
          >
            <X size={12} />
            <span>Exit</span>
          </button>
        </div>
      </div>

      <div className="dev-flythrough-row scrubber">
        <span className="dev-flythrough-readout mono">
          {formatDistance(effectiveDistM, unitSystem, 2)} /{' '}
          {formatDistance(route.distanceM, unitSystem, 1)} ·{' '}
          {formatElevation(elevationM, unitSystem)} · {gradePct >= 0 ? '+' : ''}
          {gradePct.toFixed(1)}%
        </span>

        <input
          type="range"
          className="dev-flythrough-slider"
          min={0}
          max={maxDistM}
          step={10}
          value={Math.round(effectiveDistM)}
          onChange={(e) => onJumpToDistance(Number(e.target.value))}
          aria-label="Route distance scrubber in meters"
        />

        <form className="dev-flythrough-jump" onSubmit={handleJumpSubmit}>
          <input
            type="number"
            min={0}
            max={maxDistM}
            step={10}
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            placeholder={`${Math.round(effectiveDistM)}m`}
            aria-label="Jump to route distance in meters"
          />
          <button type="submit" className="mini-pill">
            Go
          </button>
        </form>
      </div>
    </div>
  );
}

export default DevFlythroughBar;
