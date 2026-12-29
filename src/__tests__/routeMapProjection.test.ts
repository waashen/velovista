import { describe, expect, it } from 'vitest';
import { BUILT_IN_ROUTES } from '../data/presets';
import { parseGpxToRoute } from '../services/routeEngine';
import { buildRouteMapProjection } from '../services/routeProjection';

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
});
