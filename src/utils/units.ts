import type { UnitSystem } from '../types/ride';

export const KM_TO_MI = 0.6213711922;
export const M_TO_FT = 3.280839895;
export const KG_TO_LB = 2.2046226218;

export function convertSpeedKmh(speedKmh: number, unitSystem: UnitSystem = 'metric'): number {
  return unitSystem === 'imperial' ? speedKmh * KM_TO_MI : speedKmh;
}

export function speedUnitLabel(unitSystem: UnitSystem = 'metric'): 'KM/H' | 'MPH' {
  return unitSystem === 'imperial' ? 'MPH' : 'KM/H';
}

export function distanceUnitLabel(unitSystem: UnitSystem = 'metric'): 'km' | 'mi' {
  return unitSystem === 'imperial' ? 'mi' : 'km';
}

export function elevationUnitLabel(unitSystem: UnitSystem = 'metric'): 'm' | 'ft' {
  return unitSystem === 'imperial' ? 'ft' : 'm';
}

export function weightUnitLabel(unitSystem: UnitSystem = 'metric'): 'kg' | 'lb' {
  return unitSystem === 'imperial' ? 'lb' : 'kg';
}

export function formatSpeedValue(
  speedKmh: number,
  unitSystem: UnitSystem = 'metric',
  decimals: number = 1,
): string {
  return convertSpeedKmh(speedKmh, unitSystem).toFixed(decimals);
}

export function formatDistanceValue(
  distanceM: number,
  unitSystem: UnitSystem = 'metric',
  decimals: number = 1,
): string {
  const km = distanceM / 1000;
  const val = unitSystem === 'imperial' ? km * KM_TO_MI : km;
  return val.toFixed(decimals);
}

export function formatDistance(
  distanceM: number,
  unitSystem: UnitSystem = 'metric',
  decimals: number = 2,
): string {
  return `${formatDistanceValue(distanceM, unitSystem, decimals)} ${distanceUnitLabel(unitSystem)}`;
}

export function formatShortDistance(
  distanceM: number,
  unitSystem: UnitSystem = 'metric',
): string {
  const safe = Math.max(0, distanceM);
  if (unitSystem === 'imperial') {
    if (safe >= 1609) {
      return `${((safe / 1000) * KM_TO_MI).toFixed(2)} mi`;
    }
    return `${Math.round(safe * M_TO_FT)} ft`;
  }
  return `${Math.round(safe)} m`;
}

export function formatElevation(
  elevationM: number,
  unitSystem: UnitSystem = 'metric',
): string {
  const val = unitSystem === 'imperial' ? elevationM * M_TO_FT : elevationM;
  return `${Math.round(val)} ${elevationUnitLabel(unitSystem)}`;
}

export function formatWeight(
  weightKg: number,
  unitSystem: UnitSystem = 'metric',
  decimals: number = 0,
): string {
  const val = unitSystem === 'imperial' ? weightKg * KG_TO_LB : weightKg;
  return `${val.toFixed(decimals)} ${weightUnitLabel(unitSystem)}`;
}
