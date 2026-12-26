import { Award, Bike, Flame, Minus, Plus, Trophy, Wind } from 'lucide-react';
import type { RouteSegment, UnitSystem } from '../types/ride';
import type { RideToast } from '../types/ui';
import { formatShortDistance } from '../utils/units';

interface GamificationHUDProps {
  ghostEnabled: boolean;
  onToggleGhost: () => void;
  ghostWatts: number;
  onAdjustGhostWatts: (delta: number) => void;
  ghostGapMeters: number;
  ghostGapSeconds: number;
  isDrafting: boolean;
  activeSegment: RouteSegment | null;
  activeSegmentRemainingM: number;
  activeSegmentElapsedSec: number;
  segmentBestSec?: number;
  flowCharge: number; // 0..1
  flowMultiplier: number; // 1..5
  rideXp: number;
  toast: RideToast | null;
  unitSystem?: UnitSystem;
}

export function GamificationHUD({
  ghostEnabled,
  onToggleGhost,
  ghostWatts,
  onAdjustGhostWatts,
  ghostGapMeters,
  ghostGapSeconds,
  isDrafting,
  activeSegment,
  activeSegmentRemainingM,
  activeSegmentElapsedSec,
  segmentBestSec,
  flowCharge,
  flowMultiplier,
  rideXp,
  toast,
  unitSystem = 'metric',
}: GamificationHUDProps) {
  const fmtTime = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = Math.floor(s % 60);
    const tenths = Math.floor((s % 1) * 10);
    return `${mins}:${secs.toString().padStart(2, '0')}.${tenths}`;
  };

  return (
    <>
      {/* Active Segment Banner */}
      {activeSegment && (
        <div className={`segment-banner ${activeSegment.type === 'kom' ? 'kom' : 'sprint'}`}>
          <div className="segment-icon">
            {activeSegment.type === 'kom' ? <Trophy size={18} /> : <Award size={18} />}
          </div>
          <div className="segment-info">
            <div className="segment-title">
              {activeSegment.type === 'kom' ? 'KOM CLIMB' : 'SPRINT ZONE'} · {activeSegment.name}
            </div>
            <div className="segment-stats">
              <span>{formatShortDistance(activeSegmentRemainingM, unitSystem)} to go</span>
              <span>•</span>
              <span className="mono">{fmtTime(activeSegmentElapsedSec)}</span>
              {segmentBestSec !== undefined && (
                <>
                  <span>•</span>
                  <span className="pb-tag">PB {fmtTime(segmentBestSec)}</span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Celebration Toast */}
      {toast && (
        <div className={`ride-toast ${toast.type}`}>
          <Trophy size={18} />
          <div>
            <div className="toast-title">{toast.title}</div>
            <div className="toast-sub">{toast.subtitle}</div>
          </div>
        </div>
      )}

      {/* Left Floating Card: Ghost Pacer */}
      <div className="hud-card-left glass-card">
        <div className="mini-card-header">
          <div className="mini-title">
            <Bike size={14} className="text-sky" />
            <span>GHOST PACER</span>
          </div>
          <button
            className={`tiny-toggle ${ghostEnabled ? 'on' : ''}`}
            onClick={onToggleGhost}
          >
            {ghostEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        {ghostEnabled && (
          <>
            <div className="ghost-gap-row">
              <span className={`ghost-gap ${ghostGapMeters <= 0 ? 'ahead' : 'behind'}`}>
                {ghostGapMeters <= 0
                  ? `+${Math.abs(ghostGapSeconds).toFixed(1)}s AHEAD`
                  : `-${Math.abs(ghostGapSeconds).toFixed(1)}s CHASING`}
              </span>
              <span className="ghost-dist">
                {formatShortDistance(Math.abs(ghostGapMeters), unitSystem)}
              </span>
            </div>

            {isDrafting && (
              <div className="draft-pill">
                <Wind size={12} />
                <span>DRAFTING · -28% DRAG</span>
              </div>
            )}

            <div className="ghost-watts-ctrl">
              <button onClick={() => onAdjustGhostWatts(-10)} aria-label="Decrease ghost watts">
                <Minus size={12} />
              </button>
              <span className="mono">{ghostWatts} W pace</span>
              <button onClick={() => onAdjustGhostWatts(10)} aria-label="Increase ghost watts">
                <Plus size={12} />
              </button>
            </div>
          </>
        )}
      </div>

      {/* Right Floating Card: Flow Streak & XP */}
      <div className="hud-card-right glass-card">
        <div className="mini-card-header">
          <div className="mini-title">
            <Flame size={14} className={flowMultiplier >= 2 ? 'text-amber' : 'muted'} />
            <span>FLOW STREAK</span>
          </div>
          <span className={`multiplier-badge ${flowMultiplier >= 2 ? 'lit' : ''}`}>
            x{flowMultiplier}
          </span>
        </div>

        <div className="flow-bar-track">
          <div className="flow-bar-fill" style={{ width: `${Math.round(flowCharge * 100)}%` }} />
        </div>

        <div className="xp-row">
          <span className="xp-label">Ride XP</span>
          <span className="xp-val mono">{Math.round(rideXp)}</span>
        </div>
        <div className="flow-tip">Hold 80–100 RPM or ERG ±8%</div>
      </div>
    </>
  );
}
