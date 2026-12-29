import type { RouteDefinition } from '../types/ride';
import { getGradeStyle } from '../services/powerZones';
import { resolveRouteDistance } from '../services/routeEngine';

interface ElevationStripProps {
  route: RouteDefinition;
  distanceM: number;
  ghostDistanceM: number;
  ghostEnabled: boolean;
  width?: number;
  height?: number;
}

export function ElevationStrip({
  route,
  distanceM,
  ghostDistanceM,
  ghostEnabled,
  width = 460,
  height = 64,
}: ElevationStripProps) {
  const padX = 8;
  const padTop = 10;
  const padBottom = 8;

  const points = route.points;
  if (points.length < 2) return null;

  const minEle = Math.min(...points.map((p) => p.elevationM));
  const maxEle = Math.max(...points.map((p) => p.elevationM));
  const eleSpan = Math.max(12, maxEle - minEle);
  const totalD = Math.max(1, route.distanceM);

  const toX = (d: number) => padX + (Math.max(0, Math.min(totalD, d)) / totalD) * (width - padX * 2);
  const toY = (e: number) =>
    padTop + (1 - (e - minEle) / eleSpan) * (height - padTop - padBottom);

  const {
    effectiveDistanceM: wrappedRider,
    reversing,
    isClosedLoop,
  } = resolveRouteDistance(route, distanceM);
  const { effectiveDistanceM: wrappedGhost } = resolveRouteDistance(route, ghostDistanceM);

  const getEleAt = (d: number) => {
    for (let i = 1; i < points.length; i++) {
      if (d <= points[i].distanceM) {
        const a = points[i - 1];
        const b = points[i];
        const t = (d - a.distanceM) / Math.max(1, b.distanceM - a.distanceM);
        return a.elevationM + (b.elevationM - a.elevationM) * t;
      }
    }
    return points[points.length - 1].elevationM;
  };

  const riderX = toX(wrappedRider);
  const riderY = toY(getEleAt(wrappedRider));
  const ghostX = toX(wrappedGhost);
  const ghostY = toY(getEleAt(wrappedGhost));

  return (
    <div className="elevation-strip">
      <svg viewBox={`0 0 ${width} ${height}`} className="elevation-svg" aria-label="Elevation profile">
        {/* Highlighted segment bands */}
        {route.segments.map((seg) => {
          const sx = toX(seg.startM);
          const sw = Math.max(4, toX(seg.endM) - sx);
          return (
            <rect
              key={seg.id}
              x={sx}
              y={0}
              width={sw}
              height={height}
              fill={seg.type === 'kom' ? 'rgba(245, 158, 11, 0.16)' : 'rgba(34, 197, 94, 0.16)'}
            />
          );
        })}

        {/* Color-coded slope polygons */}
        {points.slice(1).map((curr, i) => {
          const prev = points[i];
          const x1 = toX(prev.distanceM);
          const y1 = toY(prev.elevationM);
          const x2 = toX(curr.distanceM);
          const y2 = toY(curr.elevationM);
          const style = getGradeStyle(curr.gradePct);
          const fill = style.isExtreme ? '#090d14' : style.strokeColor;
          const stroke = style.isExtreme ? '#f8fafc' : style.strokeColor;
          return (
            <g key={i}>
              <polygon
                points={`${x1},${height} ${x1},${y1} ${x2},${y2} ${x2},${height}`}
                fill={fill}
                fillOpacity={style.isExtreme ? 0.85 : 0.26}
              />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={2.2} />
            </g>
          );
        })}

        {/* Ghost marker */}
        {ghostEnabled && (
          <circle
            cx={ghostX}
            cy={ghostY}
            r={4.2}
            fill="#22d3ee"
            stroke="#0f172a"
            strokeWidth={1.5}
          />
        )}

        {/* Rider marker */}
        <line
          x1={riderX}
          y1={0}
          x2={riderX}
          y2={height}
          stroke="rgba(255,255,255,0.28)"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        <circle cx={riderX} cy={riderY} r={5.5} fill="#38bdf8" stroke="#ffffff" strokeWidth={2} />
        {!isClosedLoop && (
          <polygon
            points={
              reversing
                ? `${riderX - 2.6},${riderY} ${riderX + 1.8},${riderY - 2.8} ${riderX + 1.8},${riderY + 2.8}`
                : `${riderX + 2.6},${riderY} ${riderX - 1.8},${riderY - 2.8} ${riderX - 1.8},${riderY + 2.8}`
            }
            fill="#0f172a"
          />
        )}
      </svg>
    </div>
  );
}
