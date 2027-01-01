import { Award, Trophy } from 'lucide-react';
import type { RouteSegment, UnitSystem } from '../types/ride';
import type { RideToast } from '../types/ui';
import { formatClimbCategoryLabel } from '../services/routeEngine';
import { formatSegmentClock } from '../utils/format';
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
  return (
    <>
      {activeSegment && (
        <div className={`segment-banner ${activeSegment.type === 'kom' ? 'kom' : 'sprint'}`}>
          <div className="segment-icon">
            {activeSegment.type === 'kom' ? <Trophy size={22} /> : <Award size={22} />}
          </div>
          <div className="segment-info">
            <div className="segment-title">
              {activeSegment.type === 'kom'
                ? activeSegment.climbCategory
                  ? `${formatClimbCategoryLabel(activeSegment.climbCategory)} KOM`
                  : 'KOM CLIMB'
                : 'SPRINT ZONE'}{' '}
              · {activeSegment.name}
            </div>
            <div className="segment-stats">
              <span className="segment-distance">
                <span className="mono">{formatShortDistance(activeSegmentRemainingM, unitSystem)}</span>{' '}
                <span className="segment-unit">to go</span>
              </span>
              <span className="segment-sep" aria-hidden="true">•</span>
              <span className="segment-timer mono">{formatSegmentClock(activeSegmentElapsedSec)}</span>
              <span className="segment-sep" aria-hidden="true">•</span>
              <span className={`pb-tag${segmentBestSec === undefined ? ' empty' : ''}`}>
                <span className="segment-pr-label">PR</span>{' '}
                <span className="mono">
                  {segmentBestSec !== undefined ? formatSegmentClock(segmentBestSec) : '--:--'}
                </span>
              </span>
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
