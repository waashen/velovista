import { describe, expect, it } from 'vitest';
import { BUILT_IN_ROUTES } from '../data/presets';
import {
  DEM_LAT_OFFSETS,
  REAL_TERRAIN_TRACKS,
  type RealTerrainTrackId,
} from '../data/realTerrainData';
import {
  buildCurvedLakeWaterRibbon,
  buildMountainHorizon,
  evaluateRoadsideFloraVisibility,
  getRockPbrTextures,
  sampleTerrainLandcover,
  sampleTerrainOffsetY,
} from '../engine3d';

describe('Pre-baked real DEM corridor terrain', () => {
  const trackIds: RealTerrainTrackId[] = ['alpine', 'coastal', 'kyoto'];

  it('provides valid quantized corridors matching built-in route lengths', () => {
    const stride = DEM_LAT_OFFSETS.length * 2;
    for (const id of trackIds) {
      const corridor = REAL_TERRAIN_TRACKS[id];
      const route = BUILT_IN_ROUTES.find((r) => r.theme === id);
      expect(corridor).toBeDefined();
      expect(route).toBeDefined();
      expect(corridor.offsetsDm.length).toBe(corridor.stationCount * stride);
      expect(corridor.offsetsDm.every((v) => Number.isFinite(v))).toBe(true);
      expect(Math.abs(corridor.totalDistanceM - route!.distanceM)).toBeLessThan(150);
    }
  });

  it('welds flush under road edge and returns finite values across full corridor', () => {
    for (const id of trackIds) {
      expect(sampleTerrainOffsetY(0, 1000, 0, 'left', id, id)).toBeCloseTo(-0.04, 5);
      expect(sampleTerrainOffsetY(0, 1000, -0.35, 'right', id, id)).toBeCloseTo(-0.061, 5);

      const total = REAL_TERRAIN_TRACKS[id].totalDistanceM;
      for (const s of [0, total * 0.25, total * 0.5, total * 0.75, total]) {
        for (const lat of [0.5, 4, 12, 28, 55, 95, 150]) {
          expect(Number.isFinite(sampleTerrainOffsetY(0, s, lat, 'left', id, id))).toBe(true);
          expect(Number.isFinite(sampleTerrainOffsetY(0, s, lat, 'right', id, id))).toBe(true);
        }
      }
    }
  });

  it('reflects real Big Sur ocean-vs-inland asymmetry and alpine valley relief', () => {
    // Big Sur coastal: left (-X) drops into Pacific Ocean, right (+X) rises into Santa Lucia hills
    const coastal = REAL_TERRAIN_TRACKS.coastal;
    let coastalLeftSum = 0;
    let coastalRightSum = 0;
    let count = 0;
    for (let s = 200; s < coastal.totalDistanceM - 200; s += 200) {
      coastalLeftSum += sampleTerrainOffsetY(0, s, 95, 'left', 'coastal', 'coastal');
      coastalRightSum += sampleTerrainOffsetY(0, s, 95, 'right', 'coastal', 'coastal');
      count += 1;
    }
    expect(coastalLeftSum / count).toBeLessThan(-8);
    expect(coastalRightSum / count).toBeGreaterThan(5);

    // Grimsel Pass alpine: substantial real mountain valley relief
    const alpine = REAL_TERRAIN_TRACKS.alpine;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let s = 0; s < alpine.totalDistanceM; s += 250) {
      for (const side of ['left', 'right'] as const) {
        const y = sampleTerrainOffsetY(0, s, 95, side, 'alpine', 'alpine');
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    expect(maxY - minY).toBeGreaterThan(30);
  });

  it('preserves procedural fallback when terrainId is omitted (custom GPX)', () => {
    const fallback = sampleTerrainOffsetY(12, 400, 45, 'right', 'alpine');
    expect(Number.isFinite(fallback)).toBe(true);
    expect(fallback).toBeGreaterThan(0);
  });

  it('includes 72-azimuth real horizons, valid landcover masks, and curated water bodies', () => {
    const stride = DEM_LAT_OFFSETS.length * 2;
    for (const id of trackIds) {
      const corridor = REAL_TERRAIN_TRACKS[id];
      expect(corridor.horizonM.length).toBe(72);
      expect(corridor.horizonM.every((h) => Number.isFinite(h))).toBe(true);
      expect(corridor.landcover.length).toBe(corridor.stationCount * stride);
      expect(corridor.landcover.every((lc) => lc >= 0 && lc <= 3)).toBe(true);

      const horizonMesh = buildMountainHorizon(id, undefined, id);
      const pos = horizonMesh.geometry.getAttribute('position');
      expect(pos.count).toBeGreaterThan(0);
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getY(i))).toBe(true);
      }
    }

    expect(REAL_TERRAIN_TRACKS.alpine.waterBodies.map((w) => w.id)).toEqual([
      'raeterichsbodensee',
      'grimselsee',
      'totensee',
    ]);
    const alpineWaters = REAL_TERRAIN_TRACKS.alpine.waterBodies;
    expect(alpineWaters[0]).toMatchObject({
      startS: 5150,
      endS: 6850,
      side: 'left',
      waterElevationM: 1749,
    });
    expect(alpineWaters[1]).toMatchObject({
      startS: 8100,
      endS: 9750,
      side: 'left',
      waterElevationM: 1884,
    });
    expect(alpineWaters[2]).toMatchObject({
      startS: 11425,
      endS: 11575,
      side: 'right',
      waterElevationM: 2136,
    });

    expect(REAL_TERRAIN_TRACKS.kyoto.waterBodies.length).toBeGreaterThanOrEqual(1);
    expect(sampleTerrainLandcover(5800, 55, 'left', 'alpine')).toBe(1);
    expect(sampleTerrainLandcover(8800, 55, 'left', 'alpine')).toBe(1);
    expect(sampleTerrainLandcover(11500, 55, 'right', 'alpine')).toBe(1);
    expect(sampleTerrainLandcover(5800, 150, 'left', 'alpine')).not.toBe(1);
    expect(sampleTerrainLandcover(8800, 150, 'left', 'alpine')).not.toBe(1);
    expect(sampleTerrainLandcover(11500, 150, 'right', 'alpine')).not.toBe(1);

    // Watertight bowl enclosure assertions for all 3 Grimsel lakes
    const alpineRoute = BUILT_IN_ROUTES.find((r) => r.theme === 'alpine')!;
    const roadEleAt = (s: number) => {
      const pts = alpineRoute.points;
      let i = 1;
      while (i < pts.length - 1 && pts[i].distanceM < s) i++;
      const t = (s - pts[i - 1].distanceM) / Math.max(1e-6, pts[i].distanceM - pts[i - 1].distanceM);
      return pts[i - 1].elevationM + (pts[i].elevationM - pts[i - 1].elevationM) * t;
    };
    for (const wb of alpineWaters) {
      const waterY = wb.waterElevationM!;
      const bedStart = Math.ceil(wb.startS / 50) * 50;
      const bedEnd = Math.floor(wb.endS / 50) * 50;
      for (let s = wb.startS; s <= wb.endS; s += 50) {
        const roadY = roadEleAt(s);
        // Water strictly below road elevation across entire span
        expect(waterY).toBeLessThan(roadY);
        // Near shore embankment sits well above water
        expect(roadY + sampleTerrainOffsetY(0, s, 1.0, wb.side, 'alpine', 'alpine')).toBeGreaterThan(
          waterY + 3,
        );
        // Far mountain wall rises steeply above water
        expect(roadY + sampleTerrainOffsetY(0, s, 150, wb.side, 'alpine', 'alpine')).toBeGreaterThan(
          waterY + 15,
        );
      }
      // Lake bed deep below water across all interior 50 m DEM stations
      for (let s = bedStart; s <= bedEnd; s += 50) {
        const roadY = roadEleAt(s);
        expect(roadY + sampleTerrainOffsetY(0, s, 55, wb.side, 'alpine', 'alpine')).toBeLessThan(
          waterY - 3,
        );
      }
      // Longitudinal end walls seal both ends above water
      for (const endS of [wb.startS - 45, wb.endS + 45]) {
        const roadY = roadEleAt(endS);
        for (const lat of [28, 55, 95, 150]) {
          expect(
            roadY + sampleTerrainOffsetY(0, endS, lat, wb.side, 'alpine', 'alpine'),
          ).toBeGreaterThan(waterY + 3);
        }
      }
    }

    // Curved lake ribbon is opaque (never see-through)
    const ribbon = buildCurvedLakeWaterRibbon(78, 0xa8b9a3, 0x7b917e);
    expect(Array.isArray(ribbon.mesh.material)).toBe(false);
    const mat = ribbon.mesh.material as { transparent: boolean; depthWrite: boolean };
    expect(mat.transparent).toBe(false);
    expect(mat.depthWrite).toBe(true);
  });

  it('generates cached 256x256 rock PBR textures and enforces landcover flora suppression', () => {
    for (const theme of trackIds) {
      const a = getRockPbrTextures(theme);
      const b = getRockPbrTextures(theme);
      expect(a).toBe(b);
      expect(a.map.image.width).toBe(256);
      expect(a.normalMap.image.width).toBe(256);
      expect(a.roughnessMap.image.width).toBe(256);
      expect(a.map.userData.shared).toBe(true);
      expect(a.normalMap.userData.shared).toBe(true);
      expect(a.roughnessMap.userData.shared).toBe(true);

      // Never spawn flora in water
      expect(
        evaluateRoadsideFloraVisibility({
          theme,
          worldDistM: 1000,
          side: 'left',
          isLowFlora: false,
          species: 'norway-spruce',
          layer: 'foreground',
          elevNorm: 0.2,
          slot: 7,
          landcover: 1,
        }),
      ).toBe(false);

      // Suppress tall trees on bare rock
      expect(
        evaluateRoadsideFloraVisibility({
          theme,
          worldDistM: 1000,
          side: 'right',
          isLowFlora: false,
          species: 'norway-spruce',
          layer: 'foreground',
          elevNorm: 0.2,
          slot: 7,
          landcover: 2,
        }),
      ).toBe(false);
    }
  });
});
