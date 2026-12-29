import { Award, Trophy } from 'lucide-react';
import type { RouteSegment, UnitSystem } from '../types/ride';
import type { RideToast } from '../types/ui';
import { formatShortDistance } from '../utils/units';

interface GamificationHUDProps {
  activeSegment: RouteSegment | null;
  activeSegmentRemainingM: number;
  activeSegmentElapsedSec: number;
  segmentBestSec?: number;
  toast: RideToast | null;
  unitSystem?: UnitSystem;
}

/**
 * Renders only transient top-center banners (active segment clock & celebration toasts).
 * Persistent Ghost Pacer & upcoming segment details live on Page 3 of BikeComputerCard.
 */
export function GamificationHUD({
  activeSegment,
  activeSegmentRemainingM,
  activeSegmentElapsedSec,
  segmentBestSec,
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

      {toast && (
        <div className={`ride-toast ${toast.type}`}>
          <Trophy size={18} />
          <div>
            <div className="toast-title">{toast.title}</div>
            <div className="toast-sub">{toast.subtitle}</div>
          </div>
        </div>
      )}
    </>
  );
}
