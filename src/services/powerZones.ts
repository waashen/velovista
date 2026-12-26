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
