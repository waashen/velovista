import type { ScenicTheme } from '../../types/ride';

export interface ThemeVisuals {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  hemiSky: number;
  hemiGround: number;
  grassHex: number;
  cliffHex: number;
  waterHex?: number;
  accentHex: number;
}

export const THEME_VISUALS: Record<ScenicTheme, ThemeVisuals> = {
  alpine: {
    skyTop: '#0e2948',
    skyMid: '#3a72a0',
    skyHorizon: '#f4c79c',
    fogColor: 0xbfd0dc,
    fogDensity: 0.0042,
    sunColor: 0xfff0d4,
    hemiSky: 0xaed6f1,
    hemiGround: 0x2f533c,
    grassHex: 0x2d5a42,
    cliffHex: 0x475569,
    accentHex: 0x38bdf8,
  },
  coastal: {
    skyTop: '#162447',
    skyMid: '#7d4a71',
    skyHorizon: '#ffa26b',
    fogColor: 0xdca593,
    fogDensity: 0.0038,
    sunColor: 0xffd199,
    hemiSky: 0xffc6a8,
    hemiGround: 0x374c45,
    grassHex: 0x3d5c4c,
    cliffHex: 0x5c5158,
    waterHex: 0x1a5b82,
    accentHex: 0xfb923c,
  },
  kyoto: {
    skyTop: '#112529',
    skyMid: '#325a5b',
    skyHorizon: '#dccaa7',
    fogColor: 0xbec9bc,
    fogDensity: 0.0052,
    sunColor: 0xfff3d1,
    hemiSky: 0xc2dfd4,
    hemiGround: 0x243b2a,
    grassHex: 0x244732,
    cliffHex: 0x3c4c48,
    accentHex: 0x4ade80,
  },
};

export function roadCurveX(worldDistM: number, theme: ScenicTheme): number {
  const f1 = theme === 'alpine' ? 0.0115 : theme === 'coastal' ? 0.0085 : 0.0102;
  const f2 = theme === 'alpine' ? 0.0048 : 0.0036;
  return Math.sin(worldDistM * f1) * 14 + Math.cos(worldDistM * f2) * 8;
}
