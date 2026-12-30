import { useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import {
  Bike,
  ChevronLeft,
  ChevronRight,
  Flag,
  HeartPulse,
  Maximize2,
  Minus,
  Mountain,
  Plus,
  Wind,
  Zap,
} from 'lucide-react';
import type {
  RouteDefinition,
  RouteSegment,
  SegmentBestRecord,
  UnitSystem,
} from '../../types/ride';
import type { BikeComputerPage, RouteScaleMode } from '../../types/ui';
import type { RideHudSnapshot } from '../../hooks/useRideSimulation';
import { getGradeStyle, getHeartRateZone, getPowerZone } from '../../services/powerZones';
import { resolveRouteDistance } from '../../services/routeEngine';
import {
  buildRouteMapProjection,
  computeScaledMapTransform,
} from '../../services/routeProjection';
import { formatClock } from '../../utils/format';
import {
  formatDistance,
  formatDistanceValue,
  formatElevation,
  formatShortDistance,
  formatSpeedValue,
  speedUnitLabel,
} from '../../utils/units';
import { ElevationStrip } from '../ElevationStrip';

const PAGES: BikeComputerPage[] = ['data', 'map', 'pacer'];
const PAGE_TITLES: Record<BikeComputerPage, string> = {
  data: 'DATA',
  map: 'MAP',
  pacer: 'PACER',
};
const MAP_W = 320;
const MAP_H = 120;

export interface BikeComputerCardProps {
  page: BikeComputerPage;
  onChangePage: (page: BikeComputerPage) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  hud: RideHudSnapshot;
  displayedPowerW: number;
  displayedCadence: number;
  heartRateBpm: number | null;
  ftpWatts: number;
  maxHrBpm?: number;
  unitSystem?: UnitSystem;
  isVideoMode: boolean;
  effectivePlaybackRate: number;
  unlinkVideoSpeedFromPower: boolean;
  onChangeUnlinkVideoSpeed: (unlinked: boolean) => void;
  route: RouteDefinition;
  scaleMode: RouteScaleMode;
  onChangeScaleMode: (mode: RouteScaleMode) => void;
  onExpandRoute: () => void;
  segmentBests: SegmentBestRecord;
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
}

function fmtSegTime(s: number): string {
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const tenths = Math.floor((s % 1) * 10);
  return `${mins}:${secs.toString().padStart(2, '0')}.${tenths}`;
}

export function BikeComputerCard({
  page,
  onChangePage,
  onPrevPage,
  onNextPage,
  hud,
  displayedPowerW,
  displayedCadence,
  heartRateBpm,
  ftpWatts,
  maxHrBpm = 190,
  unitSystem = 'metric',
  isVideoMode,
  effectivePlaybackRate,
  unlinkVideoSpeedFromPower,
  onChangeUnlinkVideoSpeed,
  route,
  scaleMode,
  onChangeScaleMode,
  onExpandRoute,
  segmentBests,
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
}: BikeComputerCardProps) {
  const pageIdx = Math.max(0, PAGES.indexOf(page));
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lockedHorizontal: boolean;
  } | null>(null);
  const wheelCooldownRef = useRef(0);

  const mapProj = useMemo(() => buildRouteMapProjection(route, MAP_W, MAP_H, 14), [route]);

  const powerZone = getPowerZone(displayedPowerW, ftpWatts);
  const hrZone = getHeartRateZone(heartRateBpm, maxHrBpm);
  const gradeStyle = getGradeStyle(hud.gradePct);

  const routeLen = Math.max(1, route.distanceM);
  const {
    effectiveDistanceM: wrappedRiderM,
    lapNumber,
    reversing,
    isClosedLoop,
  } = resolveRouteDistance(route, hud.routeDistanceM);
  const distToTurnaroundM = reversing ? wrappedRiderM : Math.max(0, routeLen - wrappedRiderM);

  // Upcoming segments ordered by distance ahead along current leg/direction
  const upcomingSegments = useMemo(() => {
    const items: Array<{ seg: RouteSegment; distM: number }> = [];
    for (const seg of route.segments) {
      if (activeSegment && seg.id === activeSegment.id) continue;
      if (isClosedLoop) {
        let delta = seg.startM - wrappedRiderM;
        if (delta <= 0) delta += routeLen;
        items.push({ seg, distM: delta });
      } else if (reversing) {
        if (seg.endM < wrappedRiderM) {
          items.push({ seg, distM: wrappedRiderM - seg.endM });
        }
      } else if (seg.startM > wrappedRiderM) {
        items.push({ seg, distM: seg.startM - wrappedRiderM });
      }
    }
    items.sort((a, b) => a.distM - b.distM);
    return items;
  }, [activeSegment, isClosedLoop, reversing, route.segments, routeLen, wrappedRiderM]);

  const nextSegmentItem = upcomingSegments[0] ?? null;

  // Map projection values
  const rider = mapProj.projectDistance(hud.routeDistanceM);
  const ghost = mapProj.projectDistance(hud.ghostDistanceM);
  const startPt = mapProj.points[0];
  const endPt = mapProj.points[mapProj.points.length - 1];
  const isScaled = scaleMode === 'scaled';
  const scaled = isScaled ? computeScaledMapTransform(mapProj, rider, MAP_W, MAP_H) : null;

  const mapRoutePaths = (
    <>
      {mapProj.waterPolygons.map((w) => (
        <path
          key={w.id}
          d={w.pathD}
          fill={w.color}
          fillOpacity={0.55}
          stroke={w.strokeColor}
          strokeWidth={0.9}
          strokeOpacity={0.82}
          strokeLinejoin="round"
          vectorEffect={isScaled ? 'non-scaling-stroke' : undefined}
        />
      ))}

      <path
        d={mapProj.fullPathD}
        fill="none"
        stroke="rgba(2, 6, 23, 0.85)"
        strokeWidth={6.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect={isScaled ? 'non-scaling-stroke' : undefined}
      />

      {mapProj.gradeBuckets.map((b) => (
        <path
          key={b.color}
          d={b.pathD}
          fill="none"
          stroke={b.color}
          strokeWidth={3.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect={isScaled ? 'non-scaling-stroke' : undefined}
        />
      ))}

      {mapProj.segments.map((seg) => (
        <path
          key={seg.id}
          d={seg.pathD}
          fill="none"
          stroke={seg.type === 'sprint' ? '#10b981' : '#f59e0b'}
          strokeWidth={4.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={activeSegment?.id === seg.id ? 1 : 0.85}
          vectorEffect={isScaled ? 'non-scaling-stroke' : undefined}
        />
      ))}
    </>
  );

  const startScreen =
    startPt && (!scaled || scaled.isWithinRadius(startPt))
      ? scaled
        ? scaled.toScreen(startPt)
        : startPt
      : null;
  const endScreen =
    !mapProj.isClosedLoop && endPt && (!scaled || scaled.isWithinRadius(endPt))
      ? scaled
        ? scaled.toScreen(endPt)
        : endPt
      : null;
  const ghostScreen =
    ghostEnabled && (!scaled || scaled.isWithinRadius(ghost))
      ? scaled
        ? scaled.toScreen(ghost)
        : ghost
      : null;
  const riderScreen = scaled ? { x: scaled.cx, y: scaled.cy } : rider;

  // Pointer drag swipe handlers (ignore interactive controls)
  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, label, a')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lockedHorizontal: false,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.lockedHorizontal) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        st.lockedHorizontal = true;
        setIsDragging(true);
        e.currentTarget.setPointerCapture(e.pointerId);
      } else {
        return;
      }
    }
    const clamped = Math.max(-120, Math.min(120, dx));
    setDragOffsetPx(clamped);
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    if (st.lockedHorizontal) {
      const dx = e.clientX - st.startX;
      if (Math.abs(dx) >= 44) {
        if (dx < 0) onNextPage();
        else onPrevPage();
      }
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
    dragStateRef.current = null;
    setIsDragging(false);
    setDragOffsetPx(0);
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 28) return;
    const now = performance.now();
    if (now - wheelCooldownRef.current < 380) return;
    wheelCooldownRef.current = now;
    if (e.deltaX > 0) onNextPage();
    else onPrevPage();
  };

  return (
    <section
      className="bike-computer glass-card"
      aria-label="Bike computer"
    >
      {/* Head-unit header with prev / title / next */}
      <header className="bc-header">
        <button
          type="button"
          className="bc-nav-btn"
          onClick={onPrevPage}
          aria-label="Previous bike computer page"
          title="Previous page [←]"
        >
          <ChevronLeft size={16} />
        </button>

        <span className="bc-title">{PAGE_TITLES[page]}</span>

        <button
          type="button"
          className="bc-nav-btn"
          onClick={onNextPage}
          aria-label="Next bike computer page"
          title="Next page [→]"
        >
          <ChevronRight size={16} />
        </button>
      </header>

      {/* Swipeable 3-page viewport */}
      <div
        className={`bc-viewport ${isDragging ? 'dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onWheel={handleWheel}
      >
        <div
          className={`bc-track ${isDragging ? 'dragging' : ''}`}
          style={{
            transform: `translateX(calc(-${pageIdx * 100}% + ${dragOffsetPx}px))`,
          }}
        >
          {/* Page 1: DATA */}
          <div className="bc-page bc-page-data" aria-hidden={page !== 'data'}>
            <div className="bc-hero-row">
              <div className="hero-metric">
                <span className="bc-hero-num mono" style={{ color: powerZone.color }}>
                  {Math.round(displayedPowerW)}
                </span>
                <span className="metric-label" style={{ color: powerZone.color }}>
                  WATTS · {powerZone.label.split(' ')[0]}
                </span>
              </div>

              <div className="hero-metric">
                <span
                  className="bc-hero-num mono"
                  style={{ color: hrZone ? hrZone.color : undefined }}
                >
                  {heartRateBpm !== null ? Math.round(heartRateBpm) : '--'}
                </span>
                <span
                  className="metric-label flex-val"
                  style={{ color: hrZone ? hrZone.color : undefined }}
                >
                  <HeartPulse size={12} />
                  <span>BPM{hrZone ? ` · ${hrZone.label.split(' ')[0]}` : ''}</span>
                </span>
              </div>
            </div>

            <div className="bc-sec-row">
              <div className="sec-metric">
                <strong className="bc-sec-num mono">{Math.round(displayedCadence)}</strong>
                <span>RPM</span>
              </div>
              <div className="sec-metric">
                <strong className="bc-sec-num mono">
                  {formatSpeedValue(hud.speedKmh, unitSystem, 1)}
                </strong>
                <span>{speedUnitLabel(unitSystem).toUpperCase()}</span>
              </div>
              <div className="sec-metric">
                <strong
                  className={`bc-sec-num mono ${gradeStyle.isExtreme ? 'grade-extreme-pill' : ''}`}
                  style={{ color: gradeStyle.color }}
                >
                  {hud.gradePct >= 0 ? `+${hud.gradePct.toFixed(1)}` : hud.gradePct.toFixed(1)}%
                </strong>
                <span style={{ color: gradeStyle.isExtreme ? '#ef4444' : gradeStyle.color }}>
                  GRADE
                </span>
              </div>
            </div>

            <div className={`bc-meta-row mono ${isVideoMode ? 'video-active' : ''}`}>
              <div className="meta-pill">
                <span className="meta-label">TIME</span>
                <strong>{formatClock(hud.elapsedSec)}</strong>
              </div>
              <div className="meta-pill">
                <span className="meta-label">DIST</span>
                <strong>{formatDistance(hud.distanceM, unitSystem, 2)}</strong>
              </div>
              {isVideoMode && (
                <div className="meta-pill">
                  <span className="meta-label">VID</span>
                  <strong>{effectivePlaybackRate.toFixed(2)}x</strong>
                  <label className="meta-lock-toggle" title="Lock video playback at 1.0x speed">
                    <input
                      type="checkbox"
                      checked={unlinkVideoSpeedFromPower}
                      onChange={(e) => onChangeUnlinkVideoSpeed(e.target.checked)}
                    />
                    <span>1x</span>
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Page 2: MAP & PROFILE */}
          <div className="bc-page bc-page-map" aria-hidden={page !== 'map'}>
            <div className="bc-map-toolbar">
              <div className="bc-map-toolbar-left">
                <button
                  type="button"
                  className={`route-scale-btn mono ${isScaled ? 'active' : ''}`}
                  onClick={() => onChangeScaleMode(isScaled ? 'full' : 'scaled')}
                  title={
                    isScaled
                      ? 'Focused view (1 km map · 1 mi profile) — click for Full route'
                      : 'Full route view — click for Focused view (1 km map · 1 mi profile)'
                  }
                  aria-label="Toggle focused route view"
                  aria-pressed={isScaled}
                >
                  {isScaled ? 'Focused' : 'Full'}
                </button>
                <span className="lap-pill mono">
                  {isClosedLoop
                    ? `LAP ${lapNumber}`
                    : `${reversing ? 'RET' : 'OUT'} · L${lapNumber}`}
                </span>
              </div>

              <button
                type="button"
                className="mini-icon-btn"
                onClick={onExpandRoute}
                title="Expand Route Map"
                aria-label="Expand route map"
              >
                <Maximize2 size={12} />
              </button>
            </div>

            <div className="bc-profile-wrap">
              <ElevationStrip
                route={route}
                distanceM={hud.routeDistanceM}
                ghostDistanceM={hud.ghostDistanceM}
                ghostEnabled={ghostEnabled}
                scaleMode={scaleMode}
                width={MAP_W}
                height={58}
              />
            </div>

            <div className="bc-map-svg-wrap" onClick={onExpandRoute} title="Click to expand map">
              <svg
                viewBox={`0 0 ${MAP_W} ${MAP_H}`}
                className="route-map-svg"
                aria-label={`Route map for ${route.name}`}
              >
                {scaled && (
                  <>
                    <defs>
                      <clipPath id="route-scaled-clip-bc">
                        <circle cx={scaled.cx} cy={scaled.cy} r={scaled.ringRadiusPx} />
                      </clipPath>
                    </defs>
                    <circle
                      cx={scaled.cx}
                      cy={scaled.cy}
                      r={scaled.ringRadiusPx}
                      fill="rgba(15, 23, 42, 0.35)"
                      stroke="rgba(148, 163, 184, 0.34)"
                      strokeWidth={1}
                    />
                    <circle
                      cx={scaled.cx}
                      cy={scaled.cy}
                      r={scaled.innerRingRadiusPx}
                      fill="none"
                      stroke="rgba(148, 163, 184, 0.16)"
                      strokeWidth={0.9}
                      strokeDasharray="3 3"
                    />
                  </>
                )}

                {mapProj.hasGps && (
                  <g transform="translate(14, 16)" className="map-north-tag">
                    <polygon points="0,-7 -3.5,2 0,0 3.5,2" fill="#94a3b8" />
                    <text
                      x="0"
                      y="10"
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="7.5"
                      fontWeight="700"
                    >
                      N
                    </text>
                  </g>
                )}

                {scaled ? (
                  <g clipPath="url(#route-scaled-clip-bc)">
                    <g transform={scaled.svgTransform}>{mapRoutePaths}</g>
                  </g>
                ) : (
                  mapRoutePaths
                )}

                {startScreen && (
                  <g transform={`translate(${startScreen.x}, ${startScreen.y})`}>
                    <circle r={4.2} fill="#0f172a" stroke="#f8fafc" strokeWidth={1.8} />
                    <circle r={1.4} fill="#f8fafc" />
                  </g>
                )}

                {endScreen && (
                  <g transform={`translate(${endScreen.x}, ${endScreen.y})`}>
                    <circle r={4.2} fill="#0f172a" stroke="#f59e0b" strokeWidth={1.8} />
                    <circle r={1.5} fill="#f59e0b" />
                  </g>
                )}

                {ghostScreen && (
                  <circle
                    cx={ghostScreen.x}
                    cy={ghostScreen.y}
                    r={3.8}
                    fill="#22d3ee"
                    stroke="#083344"
                    strokeWidth={1.4}
                  />
                )}

                <g transform={`translate(${riderScreen.x}, ${riderScreen.y})`}>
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

                {scaled && (
                  <text
                    x={MAP_W - 8}
                    y={13}
                    textAnchor="end"
                    fill="rgba(203, 213, 225, 0.85)"
                    fontSize={10}
                    fontWeight={700}
                  >
                    1 km rad
                  </text>
                )}
              </svg>
            </div>

            <div className="bc-map-footer">
              <div className="route-map-progress mono">
                <span>
                  {formatDistanceValue(wrappedRiderM, unitSystem, 1)} /{' '}
                  {formatDistance(routeLen, unitSystem, 1)}
                </span>
                <span>{formatElevation(rider.elevationM, unitSystem)}</span>
              </div>
              <div className="route-next-seg">
                {activeSegment ? (
                  <span className={`seg-status-inline ${activeSegment.type}`}>
                    {activeSegment.type === 'sprint' ? <Zap size={11} /> : <Mountain size={11} />}
                    {activeSegment.name} · {formatShortDistance(activeSegmentRemainingM, unitSystem)}{' '}
                    left
                  </span>
                ) : nextSegmentItem ? (
                  <span>
                    Next: <strong>{nextSegmentItem.seg.name}</strong> ·{' '}
                    {formatDistance(nextSegmentItem.distM, unitSystem, 1)}
                  </span>
                ) : !isClosedLoop ? (
                  <span>Turnaround · {formatDistance(distToTurnaroundM, unitSystem, 1)}</span>
                ) : (
                  <span>
                    Closed GPS Loop · +{formatElevation(route.elevationGainM, unitSystem)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Page 3: GHOST PACER & SEGMENTS */}
          <div className="bc-page bc-page-pacer" aria-hidden={page !== 'pacer'}>
            <div className="bc-pacer-box">
              <div className="mini-card-header">
                <div className="mini-title">
                  <Bike size={15} className="text-sky" />
                  <span>GHOST PACER</span>
                  {ghostEnabled && isDrafting && (
                    <span className="bc-draft-inline" title="Drafting: -28% aero drag">
                      <Wind size={11} /> DRAFT
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className={`tiny-toggle ${ghostEnabled ? 'on' : ''}`}
                  onClick={onToggleGhost}
                  aria-pressed={ghostEnabled}
                >
                  {ghostEnabled ? 'ON' : 'OFF'}
                </button>
              </div>

              {ghostEnabled ? (
                <>
                  <div className="bc-ghost-gap-row">
                    <span className={`bc-ghost-gap ${ghostGapMeters <= 0 ? 'ahead' : 'behind'}`}>
                      {ghostGapMeters <= 0
                        ? `+${Math.abs(ghostGapSeconds).toFixed(1)}s AHEAD`
                        : `-${Math.abs(ghostGapSeconds).toFixed(1)}s CHASING`}
                    </span>
                    <span className="bc-ghost-dist mono">
                      {formatShortDistance(Math.abs(ghostGapMeters), unitSystem)}
                    </span>
                  </div>

                  <div className="bc-ghost-watts-ctrl">
                    <button
                      type="button"
                      onClick={() => onAdjustGhostWatts(-10)}
                      aria-label="Decrease ghost watts"
                    >
                      <Minus size={16} />
                    </button>
                    <span className="mono">{ghostWatts} W pace</span>
                    <button
                      type="button"
                      onClick={() => onAdjustGhostWatts(10)}
                      aria-label="Increase ghost watts"
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                </>
              ) : (
                <div className="bc-pacer-off">
                  <span>Ghost pacer is off.</span>
                  <button type="button" className="btn btn-outline btn-sm" onClick={onToggleGhost}>
                    Enable Ghost Pacer
                  </button>
                </div>
              )}
            </div>

            <div className="bc-segments-box">
              <div className="route-segments-heading">
                <Flag size={12} className="text-sky" />{' '}
                {activeSegment ? 'ACTIVE SEGMENT' : 'UPCOMING SEGMENTS'}
              </div>

              {activeSegment ? (
                <div className={`bc-seg-item active ${activeSegment.type}`}>
                  <div className="bc-seg-top">
                    <span className={`seg-type-pill ${activeSegment.type}`}>
                      {activeSegment.type === 'sprint' ? <Zap size={10} /> : <Mountain size={10} />}
                      {activeSegment.type.toUpperCase()}
                    </span>
                    <span className="bc-seg-time mono">{fmtSegTime(activeSegmentElapsedSec)}</span>
                  </div>
                  <div className="bc-seg-name">{activeSegment.name}</div>
                  <div className="bc-seg-meta mono">
                    <span>{formatShortDistance(activeSegmentRemainingM, unitSystem)} left</span>
                    <span>
                      {segmentBests[activeSegment.id] !== undefined
                        ? `PB ${fmtSegTime(segmentBests[activeSegment.id])}`
                        : 'No PR'}
                    </span>
                  </div>
                </div>
              ) : upcomingSegments.length > 0 ? (
                <div className="bc-seg-list">
                  {upcomingSegments.slice(0, 2).map(({ seg, distM }) => {
                    const best = segmentBests[seg.id];
                    return (
                      <div key={seg.id} className="bc-seg-item">
                        <div className="bc-seg-top">
                          <span className={`seg-type-pill ${seg.type}`}>
                            {seg.type === 'sprint' ? <Zap size={10} /> : <Mountain size={10} />}
                            {seg.type.toUpperCase()}
                          </span>
                          <span className="bc-seg-dist mono">
                            in {formatDistance(distM, unitSystem, 1)}
                          </span>
                        </div>
                        <div className="bc-seg-name-row">
                          <span className="bc-seg-name">{seg.name}</span>
                          <span className="seg-row-pr mono">
                            {best !== undefined ? `${best.toFixed(1)}s` : 'No PR'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : !isClosedLoop ? (
                <div className="bc-seg-empty mono">
                  Turnaround in {formatDistance(distToTurnaroundM, unitSystem, 1)}
                </div>
              ) : (
                <div className="bc-seg-empty">No segments ahead on this route.</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Clickable page tab dots */}
      <footer className="bc-footer" role="tablist" aria-label="Bike computer pages">
        {PAGES.map((p) => {
          const active = page === p;
          return (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={active}
              className={`bc-tab-btn ${active ? 'active' : ''}`}
              onClick={() => onChangePage(p)}
            >
              <span className="bc-dot" />
              <span>{p === 'data' ? 'Data' : p === 'map' ? 'Map' : 'Pacer'}</span>
            </button>
          );
        })}
      </footer>
    </section>
  );
}
