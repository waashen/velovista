import { useMemo, useState } from 'react';
import { Flag, Minimize2, Mountain, X, Zap } from 'lucide-react';
import type { RouteDefinition, RouteSegment, SegmentBestRecord, UnitSystem } from '../types/ride';
import type { RouteOverlayMode, RouteScaleMode } from '../types/ui';
import { formatSegmentBadgeLabel, resolveRouteDistance } from '../services/routeEngine';
import { formatSegmentClock } from '../utils/format';
import {
  buildRouteMapProjection,
  computeScaledMapTransform,
} from '../services/routeProjection';
import {
  formatDistance,
  formatDistanceValue,
  formatElevation,
  formatShortDistance,
} from '../utils/units';
import { ElevationStrip } from './ElevationStrip';

export { buildRouteMapProjection };
export type { RouteOverlayMode, RouteScaleMode };

interface RouteMapOverlayProps {
  route: RouteDefinition;
  mode: RouteOverlayMode;
  scaleMode?: RouteScaleMode;
  onChangeScaleMode?: (mode: RouteScaleMode) => void;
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
  scaleMode: controlledScaleMode,
  onChangeScaleMode,
  distanceM,
  ghostDistanceM,
  ghostEnabled,
  activeSegment,
  activeSegmentRemainingM,
  segmentBests,
  onChangeMode,
  unitSystem = 'metric',
}: RouteMapOverlayProps) {
  const [internalScaleMode, setInternalScaleMode] = useState<RouteScaleMode>('full');
  const scaleMode = controlledScaleMode ?? internalScaleMode;
  const setScaleMode = onChangeScaleMode ?? setInternalScaleMode;

  const fullProj = useMemo(() => buildRouteMapProjection(route, 460, 320, 30), [route]);

  if (mode !== 'expanded') return null;

  const routeLen = Math.max(1, route.distanceM);
  const {
    effectiveDistanceM: wrappedRiderM,
    lapNumber,
    reversing,
    isClosedLoop,
  } = resolveRouteDistance(route, distanceM);

  const rider = fullProj.projectDistance(distanceM);
  const ghost = fullProj.projectDistance(ghostDistanceM);
  const startPt = fullProj.points[0];
  const endPt = fullProj.points[fullProj.points.length - 1];
  const isScaled = scaleMode === 'scaled';
  const fullScaled = isScaled ? computeScaledMapTransform(fullProj, rider, 460, 320) : null;

  const fullRoutePaths = (
    <>
      {fullProj.waterPolygons.map((w) => (
        <path
          key={w.id}
          d={w.pathD}
          fill={w.color}
          fillOpacity={0.58}
          stroke={w.strokeColor}
          strokeWidth={1.1}
          strokeOpacity={0.88}
          strokeLinejoin="round"
          vectorEffect={isScaled ? 'non-scaling-stroke' : undefined}
        />
      ))}

      <path
        d={fullProj.fullPathD}
        fill="none"
        stroke="rgba(2, 6, 23, 0.9)"
        strokeWidth={10}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect={isScaled ? 'non-scaling-stroke' : undefined}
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
          vectorEffect={isScaled ? 'non-scaling-stroke' : undefined}
        />
      ))}

      {fullProj.segments.map((seg) => (
        <path
          key={seg.id}
          d={seg.pathD}
          fill="none"
          stroke={seg.type === 'sprint' ? '#10b981' : '#f59e0b'}
          strokeWidth={6.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect={isScaled ? 'non-scaling-stroke' : undefined}
        />
      ))}
    </>
  );

  const fullStartScreen =
    startPt && (!fullScaled || fullScaled.isWithinRadius(startPt))
      ? fullScaled
        ? fullScaled.toScreen(startPt)
        : startPt
      : null;
  const fullEndScreen =
    !fullProj.isClosedLoop && endPt && (!fullScaled || fullScaled.isWithinRadius(endPt))
      ? fullScaled
        ? fullScaled.toScreen(endPt)
        : endPt
      : null;
  const fullGhostScreen =
    ghostEnabled && (!fullScaled || fullScaled.isWithinRadius(ghost))
      ? fullScaled
        ? fullScaled.toScreen(ghost)
        : ghost
      : null;
  const fullRiderScreen = fullScaled ? { x: fullScaled.cx, y: fullScaled.cy } : rider;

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
            <div className="route-scale-segmented" role="group" aria-label="Route scale mode">
              <button
                type="button"
                className={scaleMode === 'full' ? 'active' : undefined}
                aria-pressed={scaleMode === 'full'}
                onClick={() => setScaleMode('full')}
              >
                Full
              </button>
              <button
                type="button"
                className={scaleMode === 'scaled' ? 'active' : undefined}
                aria-pressed={scaleMode === 'scaled'}
                onClick={() => setScaleMode('scaled')}
              >
                Focused
              </button>
            </div>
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
                scaleMode={scaleMode}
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
              {fullScaled && (
                <>
                  <defs>
                    <clipPath id="route-scaled-clip-expanded">
                      <circle cx={fullScaled.cx} cy={fullScaled.cy} r={fullScaled.ringRadiusPx} />
                    </clipPath>
                  </defs>
                  <circle
                    cx={fullScaled.cx}
                    cy={fullScaled.cy}
                    r={fullScaled.ringRadiusPx}
                    fill="rgba(15, 23, 42, 0.35)"
                    stroke="rgba(148, 163, 184, 0.34)"
                    strokeWidth={1.2}
                  />
                  <circle
                    cx={fullScaled.cx}
                    cy={fullScaled.cy}
                    r={fullScaled.innerRingRadiusPx}
                    fill="none"
                    stroke="rgba(148, 163, 184, 0.16)"
                    strokeWidth={1}
                    strokeDasharray="4 4"
                  />
                </>
              )}

              {fullProj.hasGps && (
                <g transform="translate(22, 26)">
                  <polygon points="0,-10 -5,3 0,0 5,3" fill="#cbd5e1" />
                  <text x="0" y="13" textAnchor="middle" fill="#cbd5e1" fontSize="9" fontWeight="700">
                    N
                  </text>
                </g>
              )}

              {fullScaled ? (
                <g clipPath="url(#route-scaled-clip-expanded)">
                  <g transform={fullScaled.svgTransform}>{fullRoutePaths}</g>
                </g>
              ) : (
                fullRoutePaths
              )}

              {fullProj.waterPolygons.map((w) => {
                if (fullScaled && !fullScaled.isWithinRadius(w.labelPoint)) return null;
                const pt = fullScaled ? fullScaled.toScreen(w.labelPoint) : w.labelPoint;
                const anchor =
                  w.id === 'raeterichsbodensee'
                    ? 'end'
                    : w.id === 'totensee'
                      ? 'start'
                      : 'middle';
                const dx =
                  w.id === 'raeterichsbodensee' ? -8 : w.id === 'totensee' ? 10 : 0;
                return (
                  <text
                    key={`${w.id}-label`}
                    x={pt.x + dx}
                    y={pt.y}
                    textAnchor={anchor}
                    dominantBaseline="middle"
                    fill="#d4f1f4"
                    fontSize={9}
                    fontWeight={600}
                    style={{
                      paintOrder: 'stroke',
                      stroke: 'rgba(2, 6, 23, 0.85)',
                      strokeWidth: 2.5,
                      pointerEvents: 'none',
                    }}
                  >
                    {w.name}
                  </text>
                );
              })}

              {fullProj.segments.map((seg) => {
                if (fullScaled && !fullScaled.isWithinRadius(seg.startPoint)) return null;
                const pt = fullScaled ? fullScaled.toScreen(seg.startPoint) : seg.startPoint;
                return (
                  <circle
                    key={seg.id}
                    cx={pt.x}
                    cy={pt.y}
                    r={5}
                    fill={seg.type === 'sprint' ? '#10b981' : '#f59e0b'}
                    stroke="#0b1220"
                    strokeWidth={1.6}
                  />
                );
              })}

              {fullStartScreen && (
                <g transform={`translate(${fullStartScreen.x}, ${fullStartScreen.y})`}>
                  <circle r={6.5} fill="#0f172a" stroke="#f8fafc" strokeWidth={2.2} />
                  <circle r={2.2} fill="#f8fafc" />
                </g>
              )}

              {fullEndScreen && (
                <g transform={`translate(${fullEndScreen.x}, ${fullEndScreen.y})`}>
                  <circle r={6.5} fill="#0f172a" stroke="#f59e0b" strokeWidth={2.2} />
                  <circle r={2.4} fill="#f59e0b" />
                </g>
              )}

              {fullGhostScreen && (
                <g transform={`translate(${fullGhostScreen.x}, ${fullGhostScreen.y})`}>
                  <circle r={5.5} fill="#22d3ee" stroke="#083344" strokeWidth={1.8} />
                </g>
              )}

              <g transform={`translate(${fullRiderScreen.x}, ${fullRiderScreen.y})`}>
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

              {fullScaled && (
                <text
                  x={448}
                  y={21}
                  textAnchor="end"
                  fill="rgba(203, 213, 225, 0.85)"
                  fontSize={11.5}
                  fontWeight={700}
                >
                  1 km rad
                </text>
              )}
            </svg>

            <div className="route-map-chip-bl mono">
              {rider.lat !== undefined && rider.lon !== undefined
                ? `${rider.lat.toFixed(4)}°, ${rider.lon.toFixed(4)}° · ${formatElevation(rider.elevationM, unitSystem)}`
                : formatElevation(rider.elevationM, unitSystem)}
            </div>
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
                    let deltaM: number;
                    if (isClosedLoop) {
                      deltaM = seg.startM - wrappedRiderM;
                      if (deltaM <= 0) deltaM += routeLen;
                    } else if (reversing) {
                      deltaM = wrappedRiderM + seg.startM;
                    } else if (seg.startM >= wrappedRiderM) {
                      deltaM = seg.startM - wrappedRiderM;
                    } else {
                      deltaM = routeLen - wrappedRiderM + routeLen + seg.startM;
                    }
                    const best = segmentBests[seg.id];

                    return (
                      <div key={seg.id} className={`route-segment-row ${isActive ? 'active' : ''}`}>
                        <div className="seg-row-left">
                          <span className={`seg-type-pill ${seg.type}`}>
                            {seg.type === 'sprint' ? <Zap size={10} /> : <Mountain size={10} />}
                            {formatSegmentBadgeLabel(seg)}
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
                          {best !== undefined ? `PR ${formatSegmentClock(best)}` : 'No PR'}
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
