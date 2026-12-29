import { useMemo } from 'react';
import { Compass, Flag, Maximize2, Minimize2, Mountain, X, Zap } from 'lucide-react';
import type { RouteDefinition, RouteSegment, SegmentBestRecord, UnitSystem } from '../types/ride';
import type { RouteOverlayMode } from '../types/ui';
import { getGradeStyle } from '../services/powerZones';
import { resolveRouteDistance } from '../services/routeEngine';
import { buildRouteMapProjection } from '../services/routeProjection';
import {
  formatDistance,
  formatDistanceValue,
  formatElevation,
  formatShortDistance,
} from '../utils/units';
import { ElevationStrip } from './ElevationStrip';

export { buildRouteMapProjection };
export type { RouteOverlayMode };

interface RouteMapOverlayProps {
  route: RouteDefinition;
  mode: RouteOverlayMode;
  rideStarted: boolean;
  distanceM: number;
  ghostDistanceM: number;
  ghostEnabled: boolean;
  activeSegment: RouteSegment | null;
  activeSegmentRemainingM: number;
  segmentBests: SegmentBestRecord;
  onChangeMode: (mode: RouteOverlayMode) => void;
  unitSystem?: UnitSystem;
}

export function RouteMapOverlay({
  route,
  mode,
  rideStarted,
  distanceM,
  ghostDistanceM,
  ghostEnabled,
  activeSegment,
  activeSegmentRemainingM,
  segmentBests,
  onChangeMode,
  unitSystem = 'metric',
}: RouteMapOverlayProps) {
  const miniProj = useMemo(() => buildRouteMapProjection(route, 200, 124, 14), [route]);
  const fullProj = useMemo(() => buildRouteMapProjection(route, 460, 320, 30), [route]);

  if (mode === 'hidden') return null;

  const routeLen = Math.max(1, route.distanceM);
  const {
    effectiveDistanceM: wrappedRiderM,
    lapNumber,
    reversing,
    isClosedLoop,
  } = resolveRouteDistance(route, distanceM);
  const distToTurnaroundM = reversing ? wrappedRiderM : Math.max(0, routeLen - wrappedRiderM);

  // Determine nearest upcoming segment along the current leg/direction
  let nextSegment: RouteSegment | null = null;
  let distToNextM = Infinity;
  if (!activeSegment && route.segments.length > 0) {
    for (const seg of route.segments) {
      if (isClosedLoop) {
        let delta = seg.startM - wrappedRiderM;
        if (delta <= 0) delta += routeLen;
        if (delta < distToNextM) {
          distToNextM = delta;
          nextSegment = seg;
        }
      } else if (reversing) {
        if (seg.endM < wrappedRiderM) {
          const delta = wrappedRiderM - seg.endM;
          if (delta < distToNextM) {
            distToNextM = delta;
            nextSegment = seg;
          }
        }
      } else if (seg.startM > wrappedRiderM) {
        const delta = seg.startM - wrappedRiderM;
        if (delta < distToNextM) {
          distToNextM = delta;
          nextSegment = seg;
        }
      }
    }
  }

  if (mode === 'mini') {
    const rider = miniProj.projectDistance(distanceM);
    const ghost = miniProj.projectDistance(ghostDistanceM);
    const startPt = miniProj.points[0];
    const endPt = miniProj.points[miniProj.points.length - 1];

    return (
      <aside className={`route-map-card glass-card ${rideStarted ? 'with-hud' : 'pre-ride'}`}>
        <div className="mini-card-header route-map-header">
          <span className="mini-title">
            <Compass size={13} className="text-sky" /> ROUTE
          </span>
          <div className="mini-icon-actions">
            <span className="lap-pill mono">
              {isClosedLoop ? `LAP ${lapNumber}` : `${reversing ? 'RET' : 'OUT'} · L${lapNumber}`}
            </span>
            <button
              className="mini-icon-btn"
              onClick={() => onChangeMode('expanded')}
              title="Expand Route Map"
              aria-label="Expand route map"
            >
              <Maximize2 size={12} />
            </button>
            <button
              className="mini-icon-btn"
              onClick={() => onChangeMode('hidden')}
              title="Hide Route Map"
              aria-label="Hide route map"
            >
              <X size={12} />
            </button>
          </div>
        </div>

        <div
          className="route-profile-upper"
          onClick={() => onChangeMode('expanded')}
          title="Click to expand route & profile"
        >
          <ElevationStrip
            route={route}
            distanceM={distanceM}
            ghostDistanceM={ghostDistanceM}
            ghostEnabled={ghostEnabled}
            width={220}
            height={54}
          />
        </div>

        <div
          className="route-map-svg-wrap"
          onClick={() => onChangeMode('expanded')}
          title="Click to expand map"
        >
          <svg
            viewBox="0 0 200 124"
            className="route-map-svg"
            aria-label={`Route map for ${route.name}`}
          >
            {miniProj.hasGps && (
              <g transform="translate(12, 16)" className="map-north-tag">
                <polygon points="0,-7 -3.5,2 0,0 3.5,2" fill="#94a3b8" />
                <text x="0" y="10" textAnchor="middle" fill="#94a3b8" fontSize="7" fontWeight="700">
                  N
                </text>
              </g>
            )}

            <path
              d={miniProj.fullPathD}
              fill="none"
              stroke="rgba(2, 6, 23, 0.85)"
              strokeWidth={6.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {miniProj.gradeBuckets.map((b) => (
              <path
                key={b.color}
                d={b.pathD}
                fill="none"
                stroke={b.color}
                strokeWidth={3.2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}

            {miniProj.segments.map((seg) => (
              <path
                key={seg.id}
                d={seg.pathD}
                fill="none"
                stroke={seg.type === 'sprint' ? '#10b981' : '#f59e0b'}
                strokeWidth={4.4}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={activeSegment?.id === seg.id ? 1 : 0.85}
              />
            ))}

            {startPt && (
              <g transform={`translate(${startPt.x}, ${startPt.y})`}>
                <circle r={4.2} fill="#0f172a" stroke="#f8fafc" strokeWidth={1.8} />
                <circle r={1.4} fill="#f8fafc" />
              </g>
            )}

            {!miniProj.isClosedLoop && endPt && (
              <g transform={`translate(${endPt.x}, ${endPt.y})`}>
                <circle r={4.2} fill="#0f172a" stroke="#f59e0b" strokeWidth={1.8} />
                <circle r={1.5} fill="#f59e0b" />
              </g>
            )}

            {ghostEnabled && (
              <circle
                cx={ghost.x}
                cy={ghost.y}
                r={3.8}
                fill="#22d3ee"
                stroke="#083344"
                strokeWidth={1.4}
              />
            )}

            <g transform={`translate(${rider.x}, ${rider.y})`}>
              <circle className="rider-map-pulse" r={8.5} fill="rgba(56, 189, 248, 0.35)" />
              <g transform={`rotate(${rider.headingDeg})`}>
                <polygon
                  points="7,0 -5,-4.5 -2.5,0 -5,4.5"
                  fill="#38bdf8"
                  stroke="#ffffff"
                  strokeWidth={1.1}
                  strokeLinejoin="round"
                />
              </g>
            </g>
          </svg>
        </div>

        <div className="route-map-footer">
          <div className="route-map-progress mono">
            <span>
              {formatDistanceValue(wrappedRiderM, unitSystem, 1)} /{' '}
              {formatDistance(routeLen, unitSystem, 1)}
            </span>
            <span>{formatElevation(rider.elevationM, unitSystem)}</span>
            {(() => {
              const gs = getGradeStyle(rider.gradePct);
              return (
                <span
                  className={gs.isExtreme ? 'grade-extreme-pill' : undefined}
                  style={{ color: gs.color, padding: gs.isExtreme ? '0 4px' : undefined }}
                >
                  {rider.gradePct >= 0 ? `+${rider.gradePct.toFixed(1)}` : rider.gradePct.toFixed(1)}%
                </span>
              );
            })()}
          </div>

          <div className="route-next-seg">
            {activeSegment ? (
              <span className={`seg-status-inline ${activeSegment.type}`}>
                {activeSegment.type === 'sprint' ? <Zap size={10} /> : <Mountain size={10} />}
                {activeSegment.name} · {formatShortDistance(activeSegmentRemainingM, unitSystem)}{' '}
                left
              </span>
            ) : nextSegment ? (
              <span>
                Next: <strong>{nextSegment.name}</strong> ·{' '}
                {formatDistance(distToNextM, unitSystem, 1)}
              </span>
            ) : !isClosedLoop ? (
              <span>
                Turnaround · {formatDistance(distToTurnaroundM, unitSystem, 1)}
              </span>
            ) : (
              <span>
                {miniProj.isClosedLoop ? 'Closed GPS Loop' : 'Out & Back GPS'} · +
                {formatElevation(route.elevationGainM, unitSystem)}
              </span>
            )}
          </div>
        </div>
      </aside>
    );
  }

  const rider = fullProj.projectDistance(distanceM);
  const ghost = fullProj.projectDistance(ghostDistanceM);
  const startPt = fullProj.points[0];
  const endPt = fullProj.points[fullProj.points.length - 1];

  return (
    <div className="route-overlay-backdrop" onClick={() => onChangeMode('mini')}>
      <div
        className="route-overlay-expanded glass-card"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="route-expanded-header">
          <div>
            <div className="route-expanded-title-row">
              <h2>{route.name}</h2>
              <span className="lap-pill mono">
                {isClosedLoop
                  ? `LAP ${lapNumber}`
                  : `${reversing ? 'RETURN LEG' : 'OUTBOUND'} · L${lapNumber}`}
              </span>
              <span className="route-loop-badge">
                {fullProj.isClosedLoop ? 'Closed GPS Loop' : 'Out & Back'}
              </span>
            </div>
            <p className="route-expanded-sub">{route.subtitle}</p>
          </div>
          <div className="mini-icon-actions">
            <button
              className="icon-btn"
              onClick={() => onChangeMode('mini')}
              title="Minimize to Corner Map"
              aria-label="Minimize route map"
            >
              <Minimize2 size={16} />
            </button>
            <button
              className="icon-btn"
              onClick={() => onChangeMode('hidden')}
              title="Hide Route Map"
              aria-label="Hide route map"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="route-expanded-grid">
          <div className="route-expanded-visuals">
            <div className="route-expanded-profile">
              <ElevationStrip
                route={route}
                distanceM={distanceM}
                ghostDistanceM={ghostDistanceM}
                ghostEnabled={ghostEnabled}
                width={460}
                height={78}
              />
            </div>
            <div className="route-expanded-map-wrap">
            <svg
              viewBox="0 0 460 320"
              className="route-map-svg"
              aria-label={`Expanded map for ${route.name}`}
            >
              {fullProj.hasGps && (
                <g transform="translate(22, 26)">
                  <polygon points="0,-10 -5,3 0,0 5,3" fill="#cbd5e1" />
                  <text x="0" y="13" textAnchor="middle" fill="#cbd5e1" fontSize="9" fontWeight="700">
                    N
                  </text>
                </g>
              )}

              <path
                d={fullProj.fullPathD}
                fill="none"
                stroke="rgba(2, 6, 23, 0.9)"
                strokeWidth={10}
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {fullProj.gradeBuckets.map((b) => (
                <path
                  key={b.color}
                  d={b.pathD}
                  fill="none"
                  stroke={b.color}
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}

              {fullProj.segments.map((seg) => (
                <g key={seg.id}>
                  <path
                    d={seg.pathD}
                    fill="none"
                    stroke={seg.type === 'sprint' ? '#10b981' : '#f59e0b'}
                    strokeWidth={6.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx={seg.startPoint.x}
                    cy={seg.startPoint.y}
                    r={5}
                    fill={seg.type === 'sprint' ? '#10b981' : '#f59e0b'}
                    stroke="#0b1220"
                    strokeWidth={1.6}
                  />
                </g>
              ))}

              {startPt && (
                <g transform={`translate(${startPt.x}, ${startPt.y})`}>
                  <circle r={6.5} fill="#0f172a" stroke="#f8fafc" strokeWidth={2.2} />
                  <circle r={2.2} fill="#f8fafc" />
                </g>
              )}

              {!fullProj.isClosedLoop && endPt && (
                <g transform={`translate(${endPt.x}, ${endPt.y})`}>
                  <circle r={6.5} fill="#0f172a" stroke="#f59e0b" strokeWidth={2.2} />
                  <circle r={2.4} fill="#f59e0b" />
                </g>
              )}

              {ghostEnabled && (
                <g transform={`translate(${ghost.x}, ${ghost.y})`}>
                  <circle r={5.5} fill="#22d3ee" stroke="#083344" strokeWidth={1.8} />
                </g>
              )}

              <g transform={`translate(${rider.x}, ${rider.y})`}>
                <circle className="rider-map-pulse" r={12} fill="rgba(56, 189, 248, 0.35)" />
                <g transform={`rotate(${rider.headingDeg})`}>
                  <polygon
                    points="10,0 -7,-6.2 -3.5,0 -7,6.2"
                    fill="#38bdf8"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                  />
                </g>
              </g>
            </svg>

            <div className="route-map-chip-bl mono">
              {rider.lat !== undefined && rider.lon !== undefined
                ? `${rider.lat.toFixed(4)}°, ${rider.lon.toFixed(4)}° · ${formatElevation(rider.elevationM, unitSystem)}`
                : formatElevation(rider.elevationM, unitSystem)}
            </div>

            <div className="route-slope-legend">
              <span>
                <i style={{ background: '#38bdf8' }} />
                &lt;0%
              </span>
              <span>
                <i style={{ background: '#22c55e' }} />
                0–3%
              </span>
              <span>
                <i style={{ background: '#facc15' }} />
                3–7%
              </span>
              <span>
                <i style={{ background: '#fb923c' }} />
                7–10%
              </span>
              <span>
                <i style={{ background: '#ef4444' }} />
                10–15%
              </span>
              <span>
                <i style={{ background: '#090d14', border: '1px solid #ef4444' }} />
                15%+
              </span>
            </div>
          </div>
          </div>

          <div className="route-expanded-side">
            <div className="route-stats-grid">
              <div className="route-stat-tile">
                <span>Lap Progress</span>
                <strong className="mono">
                  {formatDistanceValue(wrappedRiderM, unitSystem, 2)} /{' '}
                  {formatDistance(routeLen, unitSystem, 1)}
                </strong>
              </div>
              <div className="route-stat-tile">
                <span>Total Climb</span>
                <strong className="mono">+{formatElevation(route.elevationGainM, unitSystem)}</strong>
              </div>
              <div className="route-stat-tile">
                <span>Max Grade</span>
                <strong className="mono">{route.maxGradePct.toFixed(1)}%</strong>
              </div>
              <div className="route-stat-tile">
                <span>Altitude</span>
                <strong className="mono">{formatElevation(rider.elevationM, unitSystem)}</strong>
              </div>
            </div>

            <div className="route-segments-section">
              <div className="route-segments-heading">
                <Flag size={13} className="text-sky" /> COURSE SEGMENTS
              </div>
              {route.segments.length === 0 ? (
                <div className="route-segments-empty">
                  No timed Sprint or KOM segments defined on this imported GPX route.
                </div>
              ) : (
                <div className="route-segments-list">
                  {route.segments.map((seg) => {
                    const isActive = activeSegment?.id === seg.id;
                    let deltaM = seg.startM - wrappedRiderM;
                    if (deltaM <= 0) deltaM += routeLen;
                    const best = segmentBests[seg.id];

                    return (
                      <div key={seg.id} className={`route-segment-row ${isActive ? 'active' : ''}`}>
                        <div className="seg-row-left">
                          <span className={`seg-type-pill ${seg.type}`}>
                            {seg.type === 'sprint' ? <Zap size={10} /> : <Mountain size={10} />}
                            {seg.type.toUpperCase()}
                          </span>
                          <div>
                            <div className="seg-row-name">{seg.name}</div>
                            <div className="seg-row-range mono">
                              {formatDistanceValue(seg.startM, unitSystem, 1)}–
                              {formatDistance(seg.endM, unitSystem, 1)} ·{' '}
                              {isActive
                                ? `ACTIVE · ${formatShortDistance(activeSegmentRemainingM, unitSystem)} left`
                                : `in ${formatDistance(deltaM, unitSystem, 1)}`}
                            </div>
                          </div>
                        </div>
                        <div className="seg-row-pr mono">
                          {best ? `${best.toFixed(1)}s` : 'No PR'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="route-legend-markers">
              <span>
                <i className="marker-dot rider" /> You
              </span>
              {ghostEnabled && (
                <span>
                  <i className="marker-dot ghost" /> Ghost Pacer
                </span>
              )}
              <span>
                <i className="marker-dot start" /> Start / Finish
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
