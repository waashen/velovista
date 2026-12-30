import { describe, expect, it } from 'vitest';
import { BUILT_IN_ROUTES } from '../data/presets';
import { parseGpxToRoute, sampleRouteAtDistance } from '../services/routeEngine';
import {
  buildRouteMapProjection,
  buildScaledElevationWindow,
  computeScaledMapTransform,
  SCALED_MAP_RADIUS_M,
  SCALED_PROFILE_RIDER_FRAC,
  SCALED_PROFILE_SPAN_M,
} from '../services/routeProjection';
import { haversineMeters } from '../utils/geo';

describe('Route Map Overlay 2D projection', () => {
  it('projects every built-in route within viewport bounds with segments and grade buckets', () => {
    const width = 200;
    const height = 136;
    const padding = 14;

    for (const route of BUILT_IN_ROUTES) {
      const proj = buildRouteMapProjection(route, width, height, padding);
      expect(proj.hasGps).toBe(true);
      expect(proj.isClosedLoop).toBe(false);
      expect(proj.fullPathD.startsWith('M ')).toBe(true);
      expect(proj.gradeBuckets.length).toBeGreaterThan(0);
      expect(proj.segments.length).toBe(route.segments.length);

      // Heading flips ~180 degrees along the exact same road segment on the return leg
      const lookStep = Math.max(15, route.distanceM * 0.004);
      const midS = route.distanceM * 0.5;
      const outbound = proj.projectDistance(midS);
      const inbound = proj.projectDistance(route.distanceM * 2 - (midS + lookStep));
      let diff = Math.abs(inbound.headingDeg - outbound.headingDeg);
      if (diff > 180) diff = 360 - diff;
      expect(diff).toBeGreaterThan(175);

      for (const seg of proj.segments) {
        expect(seg.pathD.startsWith('M ')).toBe(true);
        expect(seg.startPoint.x).toBeGreaterThanOrEqual(padding - 0.5);
        expect(seg.startPoint.x).toBeLessThanOrEqual(width - padding + 0.5);
        expect(seg.startPoint.y).toBeGreaterThanOrEqual(padding - 0.5);
        expect(seg.startPoint.y).toBeLessThanOrEqual(height - padding + 0.5);
      }

      for (const pt of proj.points) {
        expect(pt.x).toBeGreaterThanOrEqual(padding - 0.5);
        expect(pt.x).toBeLessThanOrEqual(width - padding + 0.5);
        expect(pt.y).toBeGreaterThanOrEqual(padding - 0.5);
        expect(pt.y).toBeLessThanOrEqual(height - padding + 0.5);
      }

      for (const d of [0, route.distanceM * 0.5, route.distanceM + 250]) {
        const marker = proj.projectDistance(d);
        expect(Number.isFinite(marker.x)).toBe(true);
        expect(Number.isFinite(marker.y)).toBe(true);
        expect(Number.isFinite(marker.headingDeg)).toBe(true);
        expect(marker.x).toBeGreaterThanOrEqual(padding - 0.5);
        expect(marker.x).toBeLessThanOrEqual(width - padding + 0.5);
        expect(marker.y).toBeGreaterThanOrEqual(padding - 0.5);
        expect(marker.y).toBeLessThanOrEqual(height - padding + 0.5);
      }
    }
  });

  it('flips heading ~180 degrees after turnaround on an open out-and-back GPX route', () => {
    const gpx = `<?xml version="1.0"?>
      <gpx><trk><trkseg>
        <trkpt lat="46.5000" lon="8.3000"><ele>1000</ele></trkpt>
        <trkpt lat="46.5020" lon="8.3000"><ele>1015</ele></trkpt>
        <trkpt lat="46.5040" lon="8.3000"><ele>1035</ele></trkpt>
        <trkpt lat="46.5060" lon="8.3000"><ele>1050</ele></trkpt>
        <trkpt lat="46.5080" lon="8.3000"><ele>1065</ele></trkpt>
      </trkseg></trk></gpx>`;
    const route = parseGpxToRoute(gpx, 'open_out_and_back.gpx');
    const proj = buildRouteMapProjection(route, 200, 136, 14);
    expect(proj.hasGps).toBe(true);
    expect(proj.isClosedLoop).toBe(false);

    const outbound = proj.projectDistance(route.distanceM - 50);
    const inbound = proj.projectDistance(route.distanceM + 50);
    let diff = Math.abs(inbound.headingDeg - outbound.headingDeg);
    if (diff > 180) diff = 360 - diff;
    expect(diff).toBeGreaterThan(170);
  });

  it('computes accurate pxPerMeter and 1 km scaled map transforms', () => {
    expect(SCALED_MAP_RADIUS_M).toBe(1000);
    const width = 460;
    const height = 320;
    for (const route of BUILT_IN_ROUTES) {
      const proj = buildRouteMapProjection(route, width, height, 30);
      expect(Number.isFinite(proj.pxPerMeter)).toBe(true);
      expect(proj.pxPerMeter).toBeGreaterThan(0);

      // Compare straight-line SVG distance against real Haversine distance
      const p0 = route.points[0];
      const p1 = route.points[Math.min(route.points.length - 1, Math.floor(route.points.length / 2))];
      const geoDistM = haversineMeters(p0.lat!, p0.lon!, p1.lat!, p1.lon!);
      if (geoDistM > 500) {
        const s0 = proj.points[0];
        const s1 = proj.points[Math.min(route.points.length - 1, Math.floor(route.points.length / 2))];
        const svgDistPx = Math.hypot(s1.x - s0.x, s1.y - s0.y);
        const estimatedM = svgDistPx / proj.pxPerMeter;
        expect(Math.abs(estimatedM - geoDistM) / geoDistM).toBeLessThan(0.03);
      }

      const riderPt = proj.projectDistance(route.distanceM * 0.4);
      const scaled = computeScaledMapTransform(proj, riderPt, width, height);
      const riderScreen = scaled.toScreen(riderPt);
      expect(riderScreen.x).toBeCloseTo(width / 2, 4);
      expect(riderScreen.y).toBeCloseTo(height / 2, 4);

      const oneKmBasePx = SCALED_MAP_RADIUS_M * proj.pxPerMeter;
      const edgePt = { x: riderPt.x + oneKmBasePx, y: riderPt.y };
      const edgeScreen = scaled.toScreen(edgePt);
      expect(Math.hypot(edgeScreen.x - scaled.cx, edgeScreen.y - scaled.cy)).toBeCloseTo(
        scaled.ringRadiusPx,
        3,
      );
      expect(scaled.isWithinRadius({ x: riderPt.x + oneKmBasePx * 0.9, y: riderPt.y })).toBe(
        true,
      );
      expect(scaled.isWithinRadius({ x: riderPt.x + oneKmBasePx * 1.1, y: riderPt.y })).toBe(
        false,
      );
    }
  });

  it('builds a 1-mile direction-aware elevation window with rider at 1/3 position', () => {
    const route = BUILT_IN_ROUTES[0];

    // Mid-route outbound
    const mid = buildScaledElevationWindow(route, 3000, 3400);
    expect(mid.spanM).toBeCloseTo(SCALED_PROFILE_SPAN_M, 3);
    expect(mid.riderFrac).toBeCloseTo(SCALED_PROFILE_RIDER_FRAC, 5);
    expect(mid.samples[0].frac).toBeCloseTo(0, 4);
    expect(mid.samples[mid.samples.length - 1].frac).toBeCloseTo(1, 4);
    expect(mid.riderElevationM).toBeCloseTo(sampleRouteAtDistance(route, 3000).elevationM, 4);
    expect(mid.ghost).not.toBeNull();
    expect(mid.ghost!.frac).toBeGreaterThan(mid.riderFrac);
    expect(mid.ghost!.frac).toBeLessThanOrEqual(1);

    // Ghost far outside window -> null
    const farGhost = buildScaledElevationWindow(route, 3000, 9000);
    expect(farGhost.ghost).toBeNull();

    // At route start on open route: omit pre-start d < 0 region
    const atStart = buildScaledElevationWindow(route, 0, 200);
    expect(atStart.samples[0].frac).toBeCloseTo(SCALED_PROFILE_RIDER_FRAC, 4);
    expect(atStart.samples[atStart.samples.length - 1].frac).toBeCloseTo(1, 4);

    // Return leg after turnaround: ahead (right of 1/3) moves back toward 0
    const returnDist = route.distanceM + 2000;
    const ret = buildScaledElevationWindow(route, returnDist, returnDist + 100);
    const behindSample = ret.samples.find((s) => s.offsetM < -200)!;
    const aheadSample = ret.samples.find((s) => s.offsetM > 200)!;
    expect(aheadSample.effectiveDistanceM).toBeLessThan(behindSample.effectiveDistanceM);

    // Flat synthetic route enforces >= 20m vertical display span
    const flatGpx = `<?xml version="1.0"?>
      <gpx><trk><trkseg>
        <trkpt lat="46.5000" lon="8.3000"><ele>500</ele></trkpt>
        <trkpt lat="46.5100" lon="8.3000"><ele>500</ele></trkpt>
        <trkpt lat="46.5200" lon="8.3000"><ele>500</ele></trkpt>
        <trkpt lat="46.5300" lon="8.3000"><ele>500</ele></trkpt>
      </trkseg></trk></gpx>`;
    const flatRoute = parseGpxToRoute(flatGpx, 'flat.gpx');
    const flatWin = buildScaledElevationWindow(flatRoute, 1000, 1000);
    expect(flatWin.maxEle - flatWin.minEle).toBeGreaterThanOrEqual(20);
  });

  it('projects Grimsel Pass real alpine lake polygons without affecting non-Grimsel routes', () => {
    const grimsel = BUILT_IN_ROUTES.find((r) => r.theme === 'alpine')!;
    const proj = buildRouteMapProjection(grimsel, 460, 320, 30);
    expect(proj.waterPolygons.map((w) => w.id)).toEqual([
      'raeterichsbodensee',
      'grimselsee',
      'totensee',
    ]);
    for (const lake of proj.waterPolygons) {
      expect(lake.pathD.startsWith('M ')).toBe(true);
      expect(lake.pathD.endsWith('Z')).toBe(true);
      expect(Number.isFinite(lake.labelPoint.x)).toBe(true);
      expect(Number.isFinite(lake.labelPoint.y)).toBe(true);
    }

    const coastal = BUILT_IN_ROUTES.find((r) => r.theme === 'coastal')!;
    const coastalProj = buildRouteMapProjection(coastal, 460, 320, 30);
    expect(coastalProj.waterPolygons).toHaveLength(0);
  });
});
