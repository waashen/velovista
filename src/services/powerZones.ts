export const ZONE_PRESETS = [
  { key: '1', label: 'Z1', name: 'Recovery', ftpFactor: 0.55, color: '#94a3b8' },
  { key: '2', label: 'Z2', name: 'Endurance', ftpFactor: 0.7, color: '#3b82f6' },
  { key: '3', label: 'Z3', name: 'Tempo', ftpFactor: 0.85, color: '#10b981' },
  { key: '4', label: 'Z4', name: 'Threshold', ftpFactor: 1.0, color: '#f59e0b' },
  { key: '5', label: 'Z5', name: 'VO2 Max', ftpFactor: 1.15, color: '#f97316' },
];

export function getPowerZone(powerW: number, ftpW: number): {
  zone: number;
  label: string;
  color: string;
} {
  const ratio = ftpW > 0 ? powerW / ftpW : 0;
  if (ratio < 0.56) return { zone: 1, label: 'Z1 Recovery', color: '#94a3b8' };
  if (ratio < 0.76) return { zone: 2, label: 'Z2 Endurance', color: '#3b82f6' };
  if (ratio < 0.91) return { zone: 3, label: 'Z3 Tempo', color: '#10b981' };
  if (ratio < 1.06) return { zone: 4, label: 'Z4 Threshold', color: '#f59e0b' };
  if (ratio < 1.21) return { zone: 5, label: 'Z5 VO2 Max', color: '#f97316' };
  return { zone: 6, label: 'Z6 Anaerobic', color: '#ef4444' };
}

export function getHeartRateZone(
  hrBpm: number | null,
  maxHrBpm: number,
): {
  zone: number;
  label: string;
  color: string;
} | null {
  if (hrBpm === null || !Number.isFinite(hrBpm) || hrBpm <= 0) return null;
  const safeMax = Math.max(
    120,
    Math.min(230, Number.isFinite(maxHrBpm) && maxHrBpm > 0 ? maxHrBpm : 190),
  );
  const ratio = hrBpm / safeMax;
  if (ratio < 0.6) return { zone: 1, label: 'Z1 Recovery', color: '#94a3b8' };
  if (ratio < 0.7) return { zone: 2, label: 'Z2 Aerobic', color: '#3b82f6' };
  if (ratio < 0.8) return { zone: 3, label: 'Z3 Tempo', color: '#10b981' };
  if (ratio < 0.9) return { zone: 4, label: 'Z4 Threshold', color: '#f59e0b' };
  return { zone: 5, label: 'Z5 Max', color: '#ef4444' };
}

export interface GradeStyle {
  band: 'descent' | 'flat' | 'moderate' | 'steep' | 'very-steep' | 'extreme';
  /** Readable text color on dark glass HUD cards. */
  color: string;
  /** Stroke/path color for elevation profiles and route map lines. */
  strokeColor: string;
  /** True for >= 15% extreme walls rendered as a black pill badge on dark UI. */
  isExtreme: boolean;
}

export const GRADE_COLOR_BUCKETS = [
  { max: -0.5, color: '#38bdf8' }, // Descent
  { max: 3, color: '#22c55e' }, // Flat / Gentle
  { max: 7, color: '#facc15' }, // Yellow
  { max: 10, color: '#fb923c' }, // Orange
  { max: 15, color: '#ef4444' }, // Red
  { max: Number.POSITIVE_INFINITY, color: '#111827' }, // Black / Extreme
] as const;

export function getGradeStyle(gradePct: number): GradeStyle {
  if (gradePct < -0.5) {
    return { band: 'descent', color: '#38bdf8', strokeColor: '#38bdf8', isExtreme: false };
  }
  if (gradePct < 3) {
    return { band: 'flat', color: '#22c55e', strokeColor: '#22c55e', isExtreme: false };
  }
  if (gradePct < 7) {
    return { band: 'moderate', color: '#facc15', strokeColor: '#facc15', isExtreme: false };
  }
  if (gradePct < 10) {
    return { band: 'steep', color: '#fb923c', strokeColor: '#fb923c', isExtreme: false };
  }
  if (gradePct < 15) {
    return { band: 'very-steep', color: '#ef4444', strokeColor: '#ef4444', isExtreme: false };
  }
  return { band: 'extreme', color: '#f8fafc', strokeColor: '#111827', isExtreme: true };
}
