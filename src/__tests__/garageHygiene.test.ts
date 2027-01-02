import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BIKE_FRAME_SIZE_CHART } from '../core/dynamics/bikeFitSizing';
import {
  APPAREL_CATALOG,
  BIKE_CATALOG,
  DEFAULT_LOADOUT,
  WHEELSET_CATALOG,
  normalizeLoadoutIds,
  resolveLoadout,
} from '../data/garageCatalog';
import { RIDER_STYLE_CATALOG } from '../data/riderStyles';

const TRADEMARK_RE =
  /\b(ENVE|SES\s*4\.5|SL8|Tarmac|Canyon|PPS|Colnago|Y1Rs|Pinarello|Dogma|Madone|Cerv[eé]lo|Roval|Zipp)\b/i;

describe('VT-07 Garage trademark scrub, legacy migration, and first-party-only UI', () => {
  it('migrates legacy persisted bike and wheelset IDs transparently', () => {
    expect(DEFAULT_LOADOUT.bikeId).toBe('velo-aero-rs');

    const normalized = normalizeLoadoutIds({
      bikeId: 'velo-sl8',
      wheelsetId: 'enve-ses-45',
      apparelId: 'pro-raglan-navy',
      styleId: 'power-climber',
      gender: 'female',
    });
    expect(normalized.bikeId).toBe('velo-aero-rs');
    expect(normalized.wheelsetId).toBe('aero-4556-pro');
    expect(normalized.gender).toBe('female');

    const resolved = resolveLoadout({
      bikeId: 'velo-sl8',
      wheelsetId: 'enve-ses-45',
      apparelId: 'pro-raglan-navy',
    });
    expect(resolved.bike.id).toBe('velo-aero-rs');
    expect(resolved.bike.name).toBe('VeloTorq Aero RS');
    expect(resolved.wheelset.id).toBe('aero-4556-pro');
    expect(resolved.wheelset.name).toBe('VeloTorq 50/56 Aero Pro');
    expect(resolved.wheelset.wheelStyle).toBe('staggered5056');
  });

  it('contains zero third-party bike, wheel, or fit-system trademarks in catalogs and modals', () => {
    const strings: string[] = [];
    for (const item of [...BIKE_CATALOG, ...WHEELSET_CATALOG, ...APPAREL_CATALOG, ...RIDER_STYLE_CATALOG]) {
      strings.push(item.id, item.name, item.tagline, item.badge);
    }
    for (const spec of Object.values(BIKE_FRAME_SIZE_CHART)) {
      strings.push(spec.crossRef);
    }
    for (const value of strings) {
      expect(value, `Unexpected trademark in catalog string: ${value}`).not.toMatch(TRADEMARK_RE);
    }

    for (const relPath of [
      'src/components/Modals/GarageModal.tsx',
      'src/components/Modals/RouteVideoModal.tsx',
      'src/core/dynamics/bikeFitSizing.ts',
    ]) {
      const source = fs.readFileSync(path.resolve(relPath), 'utf8');
      expect(source, `Unexpected trademark in ${relPath}`).not.toMatch(TRADEMARK_RE);
    }
  });

  it('removes user .GLB upload controls and hides RoboPacer UI from modals', () => {
    const garageSource = fs.readFileSync(path.resolve('src/components/Modals/GarageModal.tsx'), 'utf8');
    const routeModalSource = fs.readFileSync(
      path.resolve('src/components/Modals/RouteVideoModal.tsx'),
      'utf8',
    );

    expect(garageSource).not.toMatch(/accept=["'][^"']*\.glb/i);
    expect(garageSource).not.toMatch(/Upload \.GLB|Export \.GLB Rig Template|onLoadCustomGlb/i);
    expect(routeModalSource).not.toMatch(/accept=["'][^"']*\.glb/i);
    expect(routeModalSource).not.toMatch(/Import \.GLB|Replace \.GLB|Custom Rider/i);
    expect(routeModalSource).not.toMatch(/RoboPacer/i);
  });
});
