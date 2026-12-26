import { describe, expect, it } from 'vitest';
import {
  computeEffectiveTrainerGrade,
  encodeRequestControl,
  encodeSimulationParams,
  encodeStartOrResume,
  encodeTargetPower,
  encodeTargetResistanceLevel,
  parseCyclingPowerMeasurement,
  parseHeartRateMeasurement,
  parseIndoorBikeData,
} from '../services/ftmsProtocol';
import {
  computeReferenceSpeedKmh,
  computeTargetPlaybackRate,
  exportRideToTcx,
  extractYouTubeVideoId,
  parseGpxToRoute,
  stepBikePhysics,
} from '../services/physicsEngine';
import { projectCyclistPoint, solveLegIK } from '../services/cyclistRenderer';
import { createCyclistRig3D } from '../services/threeCyclistBuilder';

function makeDataView(bytes: number[]): DataView {
  return new DataView(new Uint8Array(bytes).buffer);
}

describe('FTMS Indoor Bike Data parser (0x2AD2)', () => {
  it('parses speed when Bit 0 is 0, cadence (0.5 rpm), Uint24 distance, and signed power', () => {
    // Flags: bit0=0 (speed present), bit2=1 (cadence), bit4=1 (distance Uint24), bit6=1 (power)
    // 0b0000_0000_0101_0100 = 0x0054
    const buf = new ArrayBuffer(2 + 2 + 2 + 3 + 2);
    const view = new DataView(buf);
    view.setUint16(0, 0x0054, true);
    view.setUint16(2, 3250, true); // 32.50 km/h
    view.setUint16(4, 178, true); // 89.0 rpm
    // Uint24 total distance = 123456 (0x01E240)
    view.setUint8(6, 0x40);
    view.setUint8(7, 0xe2);
    view.setUint8(8, 0x01);
    view.setInt16(9, 245, true); // 245 W

    const parsed = parseIndoorBikeData(view);
    expect(parsed.speedKmh).toBeCloseTo(32.5, 2);
    expect(parsed.cadenceRpm).toBeCloseTo(89, 2);
    expect(parsed.totalDistanceM).toBe(123456);
    expect(parsed.powerW).toBe(245);
  });

  it('omits speed when Bit 0 (More Data) is 1', () => {
    // Flags: bit0=1 (no speed), bit2=1 (cadence), bit6=1 (power) -> 0x0045
    const buf = new ArrayBuffer(2 + 2 + 2);
    const view = new DataView(buf);
    view.setUint16(0, 0x0045, true);
    view.setUint16(2, 190, true); // 95.0 rpm
    view.setInt16(4, 310, true); // 310 W

    const parsed = parseIndoorBikeData(view);
    expect(parsed.speedKmh).toBeUndefined();
    expect(parsed.cadenceRpm).toBeCloseTo(95, 2);
    expect(parsed.powerW).toBe(310);
  });

  it('handles truncated packets safely without throwing RangeError', () => {
    const view = makeDataView([0x54, 0x00, 0x10]); // claims more bytes than present
    const parsed = parseIndoorBikeData(view);
    expect(parsed.speedKmh).toBeUndefined();
    expect(parsed.powerW).toBeUndefined();
  });
});

describe('Cycling Power Measurement parser (0x2A63)', () => {
  it('computes cadence accurately across 16-bit crank revolution wraparound', () => {
    const makePacket = (power: number, revs: number, time1024: number) => {
      const buf = new ArrayBuffer(8);
      const v = new DataView(buf);
      v.setUint16(0, 0x0020, true); // Bit 5: crank rev data
      v.setInt16(2, power, true);
      v.setUint16(4, revs, true);
      v.setUint16(6, time1024, true);
      return v;
    };

    const first = parseCyclingPowerMeasurement(makePacket(200, 65535, 65000), undefined, 1000);
    // 3 revs in 2048 ticks (2.0 seconds) = 90 RPM; wraps across 65535 -> 2 and 65000 -> 1512
    const second = parseCyclingPowerMeasurement(makePacket(215, 2, 1512), first.crankState, 3000);

    expect(second.powerW).toBe(215);
    expect(second.cadenceRpm).toBeCloseTo(90, 1);
  });
});

describe('Heart Rate Measurement parser (0x2A37)', () => {
  it('parses 8-bit and 16-bit HR values', () => {
    expect(parseHeartRateMeasurement(makeDataView([0x00, 148]))).toBe(148);
    expect(parseHeartRateMeasurement(makeDataView([0x01, 0x04, 0x01]))).toBe(260);
  });
});

describe('FTMS Control Point encoders (0x2AD9)', () => {
  it('encodes request control and start/resume opcodes', () => {
    expect(Array.from(encodeRequestControl())).toEqual([0x00]);
    expect(Array.from(encodeStartOrResume())).toEqual([0x07]);
  });

  it('encodes ERG target power (0x05) with clamping', () => {
    const pkt = encodeTargetPower(235.4);
    const v = new DataView(pkt.buffer);
    expect(v.getUint8(0)).toBe(0x05);
    expect(v.getInt16(1, true)).toBe(235);

    const low = new DataView(encodeTargetPower(5).buffer);
    expect(low.getInt16(1, true)).toBe(25);
  });

  it('encodes simulation params (0x11) for positive and negative grades', () => {
    const uphill = encodeSimulationParams({ gradePct: 6.5, crr: 0.004, cw: 0.51, windMps: 0 });
    const vu = new DataView(uphill.buffer);
    expect(uphill.byteLength).toBe(7);
    expect(vu.getUint8(0)).toBe(0x11);
    expect(vu.getInt16(1, true)).toBe(0);
    expect(vu.getInt16(3, true)).toBe(650);
    expect(vu.getUint8(5)).toBe(40);
    expect(vu.getUint8(6)).toBe(51);

    const downhill = encodeSimulationParams({ gradePct: -4.25 });
    const vd = new DataView(downhill.buffer);
    expect(vd.getInt16(3, true)).toBe(-425);
  });

  it('encodes target resistance fallback (0x04)', () => {
    expect(Array.from(encodeTargetResistanceLevel(120.6))).toEqual([0x04, 121]);
  });
});

describe('Virtual shifting effective grade math', () => {
  it('treats gear 12 as neutral and scales route slope by trainer difficulty', () => {
    expect(computeEffectiveTrainerGrade(6, 12, 50)).toBeCloseTo(3, 2);
    expect(computeEffectiveTrainerGrade(0, 16, 100)).toBeCloseTo(2.6, 2);
    expect(computeEffectiveTrainerGrade(0, 8, 100)).toBeCloseTo(-2.6, 2);
    expect(computeEffectiveTrainerGrade(25, 24, 100)).toBe(20); // clamped upper bound
    expect(computeEffectiveTrainerGrade(-15, 1, 100)).toBe(-10); // clamped lower bound
  });
});

describe('Cycling physics & video speed sync', () => {
  it('produces slower climbing speed than flat speed at the same wattage', () => {
    const flatRef = computeReferenceSpeedKmh(0, 200, 75);
    const climbRef = computeReferenceSpeedKmh(7, 200, 75);
    const descentRef = computeReferenceSpeedKmh(-4, 200, 75);

    expect(flatRef).toBeGreaterThan(climbRef);
    expect(descentRef).toBeGreaterThan(flatRef);
  });

  it('coasts down to pause when pedaling stops', () => {
    let state = { speedMps: 6 };
    for (let i = 0; i < 40; i++) {
      state = stepBikePhysics(state, { powerW: 0, cadenceRpm: 0, gradePct: 0 }, 0.1);
    }
    expect(state.speedMps).toBe(0);
    expect(computeTargetPlaybackRate(0.5, 30, false)).toBe(0);
  });

  it('clamps playback rate within [0.2, 2.5]', () => {
    expect(computeTargetPlaybackRate(5, 35, false)).toBe(0.2);
    expect(computeTargetPlaybackRate(95, 25, false)).toBe(2.5);
    expect(computeTargetPlaybackRate(30, 30, false)).toBe(1);
  });
});

describe('GPX parser, YouTube ID extractor & TCX exporter', () => {
  it('parses GPX trackpoints into a valid RouteDefinition', () => {
    const gpx = `<?xml version="1.0"?>
      <gpx><trk><trkseg>
        <trkpt lat="46.5000" lon="8.3000"><ele>1000</ele></trkpt>
        <trkpt lat="46.5020" lon="8.3000"><ele>1015</ele></trkpt>
        <trkpt lat="46.5040" lon="8.3000"><ele>1035</ele></trkpt>
        <trkpt lat="46.5060" lon="8.3000"><ele>1050</ele></trkpt>
        <trkpt lat="46.5080" lon="8.3000"><ele>1042</ele></trkpt>
      </trkseg></trk></gpx>`;
    const route = parseGpxToRoute(gpx, 'grimsel_pass.gpx');
    expect(route.name).toBe('grimsel pass');
    expect(route.distanceM).toBeGreaterThan(800);
    expect(route.points.length).toBeGreaterThanOrEqual(5);
    expect(route.segments.length).toBe(2);
  });

  it('exports valid TCX XML with watts and HR extensions', () => {
    const xml = exportRideToTcx(
      [
        {
          timestampMs: 1700000000000,
          elapsedSec: 10,
          distanceM: 120,
          elevationM: 1205,
          speedKmh: 30.6,
          powerW: 210,
          cadenceRpm: 88,
          heartRateBpm: 146,
        },
      ],
      {
        id: 'r1',
        routeId: 'alpine-sunrise',
        routeName: 'Alpine Sunrise Pass',
        startedAtIso: '2026-12-25T20:00:00.000Z',
        endedAtIso: '2026-12-25T20:00:10.000Z',
        durationSec: 10,
        distanceM: 120,
        elevationGainM: 5,
        avgPowerW: 210,
        maxPowerW: 210,
        avgSpeedKmh: 30.6,
        avgCadenceRpm: 88,
        avgHeartRateBpm: 146,
        kilojoules: 2.1,
        xpEarned: 30,
        segmentsCompleted: 0,
        samples: [],
      },
    );
    expect(xml).toContain('<TrainingCenterDatabase');
    expect(xml).toContain('<ns3:Watts>210</ns3:Watts>');
    expect(xml).toContain('<HeartRateBpm><Value>146</Value></HeartRateBpm>');
  });

  it('extracts YouTube video IDs from common URL formats', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=6g1N9M6g2wU&t=30s')).toBe(
      '6g1N9M6g2wU',
    );
    expect(extractYouTubeVideoId('https://youtu.be/l4p1Y5A_3z0')).toBe('l4p1Y5A_3z0');
    expect(extractYouTubeVideoId('c1h0s5_kQ8E')).toBe('c1h0s5_kQ8E');
    expect(extractYouTubeVideoId('https://example.com/not-youtube')).toBeNull();
  });
});

describe('3D cyclist kinematics & projection', () => {
  it('solves 2-bone leg IK with exact thigh/shin lengths and forward knee bend', () => {
    const hipY = 0.89;
    const hipZ = -0.23;
    const bbY = 0.27;
    const bbZ = -0.09;
    const thighLen = 0.43;
    const shinLen = 0.42;

    for (let step = 0; step < 16; step++) {
      const a = (step / 16) * Math.PI * 2;
      const ankleY = bbY + Math.sin(a) * 0.172 + 0.055;
      const ankleZ = bbZ + Math.cos(a) * 0.172 - 0.025;
      const { kneeY, kneeZ } = solveLegIK(hipY, hipZ, ankleY, ankleZ, thighLen, shinLen);

      const dThigh = Math.hypot(kneeY - hipY, kneeZ - hipZ);
      const dShin = Math.hypot(ankleY - kneeY, ankleZ - kneeZ);
      expect(dThigh).toBeCloseTo(thighLen, 2);
      expect(dShin).toBeCloseTo(shinLen, 2);
      expect(kneeZ).toBeGreaterThan(Math.min(hipZ, ankleZ));
    }
  });

  it('projects points with monotonic depth scaling and yaw lateral shift', () => {
    const baseOpts = {
      anchorX: 500,
      anchorY: 400,
      ppm: 40,
      depthM: 10,
      yawRad: 0,
      leanRad: 0,
      pitchRad: 0,
    };

    const rear = projectCyclistPoint({ x: 0, y: 0.5, z: -0.5 }, baseOpts);
    const front = projectCyclistPoint({ x: 0, y: 0.5, z: 0.5 }, baseOpts);
    expect(rear.scale).toBeGreaterThan(front.scale);

    const yawedFront = projectCyclistPoint(
      { x: 0, y: 0.5, z: 0.5 },
      { ...baseOpts, yawRad: 0.35 },
    );
    expect(yawedFront.sx).toBeGreaterThan(front.sx);
  });

  it('builds, animates (seated & standing), and disposes 3D cyclist rigs without NaNs', () => {
    const player = createCyclistRig3D({ role: 'player' });
    const holo = createCyclistRig3D({ role: 'ghost', ghostStyle: 'holoreplay' });
    const robo = createCyclistRig3D({ role: 'ghost', ghostStyle: 'robopacer' });

    for (const rig of [player, holo, robo]) {
      expect(rig.root.children.length).toBeGreaterThan(0);
      // Seated pose
      rig.update(0.016, {
        crankAngle: 1.2,
        wheelAngle: 4.5,
        cadenceRpm: 88,
        powerW: 180,
        ftpW: 220,
        gradePct: 2,
        leanRad: -0.08,
        drafting: false,
        elapsedTime: 1.0,
      });
      // Out-of-the-saddle sprint/climb pose
      rig.update(0.25, {
        crankAngle: 2.6,
        wheelAngle: 12.0,
        cadenceRpm: 96,
        powerW: 360,
        ftpW: 220,
        gradePct: 9.5,
        leanRad: 0.12,
        drafting: true,
        elapsedTime: 1.25,
      });

      rig.root.traverse((obj) => {
        expect(Number.isFinite(obj.position.x)).toBe(true);
        expect(Number.isFinite(obj.position.y)).toBe(true);
        expect(Number.isFinite(obj.position.z)).toBe(true);
      });

      rig.dispose();
    }
  });

  it('pedals forward (down at front, up at rear) and rotates both wheels', () => {
    const rig = createCyclistRig3D({ role: 'player' });
    const shoeR = rig.root.getObjectByName('shoeRight')!;
    const frontWheel = rig.root.getObjectByName('frontWheel')!;
    const rearWheel = rig.root.getObjectByName('rearWheel')!;

    const baseState = {
      wheelAngle: 0.5,
      cadenceRpm: 88,
      powerW: 180,
      ftpW: 220,
      gradePct: 0,
      leanRad: 0,
      drafting: false,
      elapsedTime: 1.0,
    };

    // Front of stroke (3 o'clock, a = PI/2): advancing crank must push shoe DOWN
    rig.update(0.016, { ...baseState, crankAngle: Math.PI / 2 });
    const frontY1 = shoeR.position.y;
    rig.update(0.016, { ...baseState, crankAngle: Math.PI / 2 + 0.12 });
    expect(shoeR.position.y).toBeLessThan(frontY1);

    // Rear of stroke (9 o'clock, a = 3*PI/2): advancing crank must lift shoe UP
    rig.update(0.016, { ...baseState, crankAngle: (3 * Math.PI) / 2 });
    const rearY1 = shoeR.position.y;
    rig.update(0.016, { ...baseState, crankAngle: (3 * Math.PI) / 2 + 0.12 });
    expect(shoeR.position.y).toBeGreaterThan(rearY1);

    // Wheel spin advances rotation.x on both wheels
    rig.update(0.016, { ...baseState, crankAngle: 0, wheelAngle: 1.8 });
    expect(frontWheel.rotation.x).toBeCloseTo(1.8, 5);
    expect(rearWheel.rotation.x).toBeCloseTo(1.8, 5);

    rig.dispose();
  });
});
