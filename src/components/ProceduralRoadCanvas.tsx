import { useEffect, useRef } from 'react';
import type { RouteDefinition, ScenicTheme } from '../types/ride';
import { sampleRouteAtDistance } from '../services/physicsEngine';
import { clamp } from '../services/ftmsProtocol';
import { drawGhostRoadCyclist } from '../services/cyclistRenderer';

interface ProceduralRoadCanvasProps {
  route: RouteDefinition;
  theme: ScenicTheme;
  distanceM: number;
  speedKmh: number;
  ghostDistanceM: number;
  ghostSpeedKmh: number;
  ghostWatts: number;
  ghostEnabled: boolean;
  isDrafting: boolean;
  isPaused: boolean;
}

interface ThemePalette {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  sunColor: string;
  sunGlow: string;
  mountainFar: string;
  mountainNear: string;
  grassA: string;
  grassB: string;
  roadA: string;
  roadB: string;
  rumbleA: string;
  rumbleB: string;
  laneColor: string;
  water?: string;
  accent: string;
  fogColor: string;
}

const PALETTES: Record<ScenicTheme, ThemePalette> = {
  alpine: {
    skyTop: '#0f2744',
    skyMid: '#31658e',
    skyHorizon: '#f2c191',
    sunColor: '#fff4d4',
    sunGlow: 'rgba(255, 210, 145, 0.35)',
    mountainFar: '#2c4666',
    mountainNear: '#1d364a',
    grassA: '#204736',
    grassB: '#1b3d2e',
    roadA: '#2b323b',
    roadB: '#262d35',
    rumbleA: '#e85d4a',
    rumbleB: '#e8edf2',
    laneColor: 'rgba(255,255,255,0.68)',
    accent: '#38bdf8',
    fogColor: 'rgba(242, 193, 145, 0.16)',
  },
  coastal: {
    skyTop: '#162447',
    skyMid: '#6f426d',
    skyHorizon: '#ff9a62',
    sunColor: '#ffe7b3',
    sunGlow: 'rgba(255, 140, 90, 0.42)',
    mountainFar: '#3a345c',
    mountainNear: '#272a45',
    grassA: '#2d4c48',
    grassB: '#253f3d',
    roadA: '#2e303a',
    roadB: '#292b34',
    rumbleA: '#f59e0b',
    rumbleB: '#fff7ed',
    laneColor: 'rgba(253, 224, 71, 0.72)',
    water: '#1d5678',
    accent: '#fb923c',
    fogColor: 'rgba(255, 154, 98, 0.18)',
  },
  kyoto: {
    skyTop: '#13242b',
    skyMid: '#2f5355',
    skyHorizon: '#d9c6a3',
    sunColor: '#fff0cc',
    sunGlow: 'rgba(235, 210, 155, 0.28)',
    mountainFar: '#233b3b',
    mountainNear: '#192d29',
    grassA: '#1d3c2b',
    grassB: '#163022',
    roadA: '#2a2e33',
    roadB: '#25292d',
    rumbleA: '#c2410c',
    rumbleB: '#e7e5e4',
    laneColor: 'rgba(245, 240, 220, 0.6)',
    accent: '#4ade80',
    fogColor: 'rgba(217, 198, 163, 0.2)',
  },
};

function getRoadCurve(distM: number, theme: ScenicTheme): number {
  const freq1 = theme === 'alpine' ? 0.0042 : theme === 'coastal' ? 0.003 : 0.0036;
  const freq2 = theme === 'alpine' ? 0.0017 : 0.0014;
  return Math.sin(distM * freq1) * 1.35 + Math.cos(distM * freq2) * 0.9;
}

export function ProceduralRoadCanvas({
  route,
  theme,
  distanceM,
  speedKmh,
  ghostDistanceM,
  ghostSpeedKmh,
  ghostWatts,
  ghostEnabled,
  isDrafting,
  isPaused,
}: ProceduralRoadCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    route,
    theme,
    distanceM,
    speedKmh,
    ghostDistanceM,
    ghostSpeedKmh,
    ghostWatts,
    ghostEnabled,
    isDrafting,
    isPaused,
  });

  propsRef.current = {
    route,
    theme,
    distanceM,
    speedKmh,
    ghostDistanceM,
    ghostSpeedKmh,
    ghostWatts,
    ghostEnabled,
    isDrafting,
    isPaused,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let parallaxOffset = 0;
    let lastTime = performance.now();
    let smoothDistM = propsRef.current.distanceM;
    let smoothGhostDistM = propsRef.current.ghostDistanceM;
    let ghostCrankAngle = 0;
    let ghostWheelAngle = 0;
    let pulsePhase = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(canvas);

    const drawSceneryProp = (
      x: number,
      y: number,
      scale: number,
      side: number,
      idx: number,
      activeTheme: ScenicTheme,
    ) => {
      const s = Math.max(0.1, scale);
      if (activeTheme === 'alpine') {
        // Pine tree & snow marker
        const trunkW = 4 * s;
        const trunkH = 12 * s;
        ctx.fillStyle = '#3b2c20';
        ctx.fillRect(x - trunkW / 2, y - trunkH, trunkW, trunkH);

        ctx.fillStyle = idx % 2 === 0 ? '#123829' : '#184a36';
        for (let tier = 0; tier < 3; tier++) {
          const ty = y - trunkH - tier * 16 * s;
          const tw = (24 - tier * 5) * s;
          const th = 22 * s;
          ctx.beginPath();
          ctx.moveTo(x, ty - th);
          ctx.lineTo(x - tw, ty);
          ctx.lineTo(x + tw, ty);
          ctx.closePath();
          ctx.fill();
        }
        // Snow-dusted tip
        ctx.fillStyle = 'rgba(235, 245, 255, 0.45)';
        ctx.beginPath();
        ctx.moveTo(x, y - trunkH - 54 * s);
        ctx.lineTo(x - 5 * s, y - trunkH - 42 * s);
        ctx.lineTo(x + 5 * s, y - trunkH - 42 * s);
        ctx.closePath();
        ctx.fill();
      } else if (activeTheme === 'coastal') {
        // Palm on right or lighthouse post on left
        if (side > 0 || idx % 3 === 0) {
          ctx.strokeStyle = '#5c422c';
          ctx.lineWidth = Math.max(1.5, 5 * s);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.quadraticCurveTo(x + side * 8 * s, y - 32 * s, x + side * 14 * s, y - 58 * s);
          ctx.stroke();

          const topX = x + side * 14 * s;
          const topY = y - 58 * s;
          ctx.fillStyle = '#1f5e42';
          for (let a = 0; a < 5; a++) {
            const ang = -Math.PI * 0.15 - a * 0.58 + side * 0.2;
            ctx.beginPath();
            ctx.moveTo(topX, topY);
            ctx.quadraticCurveTo(
              topX + Math.cos(ang) * 18 * s,
              topY + Math.sin(ang) * 10 * s - 8 * s,
              topX + Math.cos(ang) * 28 * s,
              topY + Math.sin(ang) * 20 * s + 10 * s,
            );
            ctx.lineTo(topX + Math.cos(ang) * 10 * s, topY + 2 * s);
            ctx.closePath();
            ctx.fill();
          }
        } else {
          // Coastal bollard
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(x - 2.5 * s, y - 16 * s, 5 * s, 16 * s);
          ctx.fillStyle = '#fb923c';
          ctx.fillRect(x - 2.5 * s, y - 16 * s, 5 * s, 4 * s);
        }
      } else {
        // Kyoto bamboo stalks + occasional vermilion lantern/torii post
        if (idx % 9 === 0 && side < 0) {
          ctx.fillStyle = '#b91c1c';
          ctx.fillRect(x - 4 * s, y - 48 * s, 8 * s, 48 * s);
          ctx.fillStyle = '#1f2937';
          ctx.fillRect(x - 8 * s, y - 52 * s, 16 * s, 6 * s);
        } else if (idx % 5 === 0) {
          // Warm stone lantern
          ctx.fillStyle = '#6b7280';
          ctx.fillRect(x - 4 * s, y - 18 * s, 8 * s, 18 * s);
          ctx.fillStyle = '#fde68a';
          ctx.fillRect(x - 3 * s, y - 24 * s, 6 * s, 6 * s);
          ctx.fillStyle = '#4b5563';
          ctx.beginPath();
          ctx.moveTo(x, y - 32 * s);
          ctx.lineTo(x - 8 * s, y - 24 * s);
          ctx.lineTo(x + 8 * s, y - 24 * s);
          ctx.closePath();
          ctx.fill();
        } else {
          // Tall bamboo cluster
          ctx.strokeStyle = idx % 2 === 0 ? '#2f6f46' : '#3d8b58';
          ctx.lineWidth = Math.max(1.2, 3.8 * s);
          for (let b = -1; b <= 1; b++) {
            const bx = x + b * 5 * s;
            ctx.beginPath();
            ctx.moveTo(bx, y);
            ctx.lineTo(bx + b * 2 * s, y - 62 * s);
            ctx.stroke();
          }
          ctx.fillStyle = 'rgba(74, 222, 128, 0.25)';
          ctx.beginPath();
          ctx.ellipse(x, y - 58 * s, 16 * s, 10 * s, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const drawArch = (
      cx: number,
      y: number,
      roadHalfW: number,
      scale: number,
      label: string,
      color: string,
    ) => {
      const postW = Math.max(2, 8 * scale);
      const archH = Math.max(14, 92 * scale);
      const leftX = cx - roadHalfW * 1.08;
      const rightX = cx + roadHalfW * 1.08;

      ctx.fillStyle = '#1e293b';
      ctx.fillRect(leftX - postW / 2, y - archH, postW, archH);
      ctx.fillRect(rightX - postW / 2, y - archH, postW, archH);

      const bannerH = Math.max(6, 22 * scale);
      ctx.fillStyle = color;
      ctx.fillRect(leftX - postW / 2, y - archH, rightX - leftX + postW, bannerH);

      if (scale > 0.24) {
        ctx.fillStyle = '#0f172a';
        ctx.font = `800 ${Math.max(8, Math.round(13 * scale))}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, cx, y - archH + bannerH / 2 + 0.5);
      }
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      pulsePhase += dt;

      const {
        route: activeRoute,
        theme: activeTheme,
        distanceM: targetDist,
        speedKmh: spd,
        ghostDistanceM: targetGhostDist,
        ghostSpeedKmh: ghostSpd,
        ghostWatts: pacerWatts,
        ghostEnabled: showGhost,
        isDrafting: drafting,
        isPaused: paused,
      } = propsRef.current;

      // 60fps dead-reckoning smoothing between 10Hz telemetry updates
      if (Math.abs(targetDist - smoothDistM) > 25) {
        smoothDistM = targetDist;
      } else {
        if (!paused) smoothDistM += (spd / 3.6) * dt;
        smoothDistM += (targetDist - smoothDistM) * Math.min(1, dt * 8);
      }

      if (Math.abs(targetGhostDist - smoothGhostDistM) > 25) {
        smoothGhostDistM = targetGhostDist;
      } else {
        if (!paused) smoothGhostDistM += (ghostSpd / 3.6) * dt;
        smoothGhostDistM += (targetGhostDist - smoothGhostDistM) * Math.min(1, dt * 8);
      }

      const effectiveGhostMps = paused ? 0 : Math.max(0, ghostSpd / 3.6);
      if (effectiveGhostMps > 0.3) {
        // Scale crank cadence naturally (~84–96 RPM when cruising)
        const estRpm = clamp(72 + effectiveGhostMps * 2.1, 68, 102);
        ghostCrankAngle += ((estRpm / 60) * Math.PI * 2) * dt;
        ghostWheelAngle += (effectiveGhostMps / 0.34) * dt;
      }

      const dist = smoothDistM;
      const ghostDist = smoothGhostDistM;

      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      const palette = PALETTES[activeTheme];

      const sampleHere = sampleRouteAtDistance(activeRoute, dist);
      const baseCurve = getRoadCurve(dist, activeTheme);
      if (!paused && spd > 0.5) {
        parallaxOffset += baseCurve * (spd / 3.6) * dt * 18;
      }

      const horizonY = h * 0.44 - Math.max(-24, Math.min(28, sampleHere.gradePct * 2.1));

      // 1. Sky gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY + 35);
      skyGrad.addColorStop(0, palette.skyTop);
      skyGrad.addColorStop(0.55, palette.skyMid);
      skyGrad.addColorStop(1, palette.skyHorizon);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h);

      // 2. Sun & atmospheric glow
      const sunX = w * 0.5 - ((parallaxOffset * 0.12) % (w * 0.4));
      const sunY = horizonY - h * 0.09;
      const glow = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 180);
      glow.addColorStop(0, palette.sunColor);
      glow.addColorStop(0.22, palette.sunGlow);
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, horizonY + 120);

      ctx.fillStyle = palette.sunColor;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 32, 0, Math.PI * 2);
      ctx.fill();

      // 3. Far & near mountain silhouettes
      const drawMountains = (
        color: string,
        amp: number,
        freq: number,
        baseOffset: number,
        parallaxScale: number,
      ) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w + 24; x += 24) {
          const px = x + parallaxOffset * parallaxScale;
          const m =
            Math.sin(px * freq) * amp * 0.6 +
            Math.sin(px * freq * 2.3 + 1.4) * amp * 0.28 +
            Math.cos(px * freq * 0.55 + 2.1) * amp * 0.35;
          ctx.lineTo(x, horizonY - Math.max(0, m) + baseOffset);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      };

      drawMountains(palette.mountainFar, activeTheme === 'coastal' ? 42 : 95, 0.0042, 6, 0.18);
      if (palette.water) {
        ctx.fillStyle = palette.water;
        ctx.fillRect(0, horizonY + 2, w, h - horizonY);
        // Sun shimmer on ocean
        ctx.fillStyle = 'rgba(255, 200, 140, 0.2)';
        for (let i = 0; i < 6; i++) {
          const sy = horizonY + 10 + i * 10;
          const sw = 120 + i * 35;
          ctx.fillRect(sunX - sw / 2, sy, sw, 2.5);
        }
      }
      drawMountains(palette.mountainNear, activeTheme === 'coastal' ? 24 : 58, 0.0068, 18, 0.36);

      // 4. Perspective road segments back-to-front
      const segLen = 3.5; // meters per visual slice
      const drawCount = 88; // ~308 m draw distance
      const baseSegIdx = Math.floor(dist / segLen);
      const fracM = dist - baseSegIdx * segLen;

      const cameraHeight = 1.65;
      const fov = h * 0.72;
      const roadHalfWorld = 4.6;

      interface ProjectedSlice {
        worldDist: number;
        x: number;
        y: number;
        halfW: number;
        scale: number;
        stripe: boolean;
        segIdx: number;
      }

      const slices: ProjectedSlice[] = [];
      let curveX = 0;
      let curveDx = 0;
      let accumEle = sampleHere.elevationM;

      for (let i = 0; i < drawCount; i++) {
        const z = i * segLen + (segLen - fracM);
        const worldD = dist + z;
        const ahead = sampleRouteAtDistance(activeRoute, worldD);
        // Blend true elevation with visual hill curvature
        const relY = (ahead.elevationM - accumEle) * 0.88 - cameraHeight;
        const curve = getRoadCurve(worldD, activeTheme);
        curveDx += curve * 0.014;
        curveX += curveDx;

        const scale = fov / Math.max(2.2, z);
        const screenX = w * 0.5 + curveX * scale * 0.85;
        const screenY = horizonY + 26 - relY * scale * 1.15;
        const halfW = roadHalfWorld * scale * 1.15;

        slices.push({
          worldDist: worldD,
          x: screenX,
          y: screenY,
          halfW,
          scale: Math.min(2.2, scale / 9),
          stripe: Math.floor((baseSegIdx + i) / 2) % 2 === 0,
          segIdx: baseSegIdx + i,
        });
      }

      // Draw far-to-near so nearer terrain occludes farther hills
      const routeLen = Math.max(1, activeRoute.distanceM);
      const wrappedRider = ((dist % routeLen) + routeLen) % routeLen;
      const wrappedGhost = ((ghostDist % routeLen) + routeLen) % routeLen;
      let ghostDelta = wrappedGhost - wrappedRider;
      if (ghostDelta < -routeLen / 2) ghostDelta += routeLen;
      if (ghostDelta > routeLen / 2) ghostDelta -= routeLen;

      // Exact single-slice interpolation index for the Ghost Pacer (no duplicates!)
      let ghostSliceIdx = -1;
      let ghostInterp: { x: number; y: number; halfW: number; worldDist: number } | null = null;
      if (showGhost && ghostDelta > 2.2 && ghostDelta < 130) {
        const ghostWorldDist = dist + ghostDelta;
        for (let sIdx = 1; sIdx < slices.length; sIdx++) {
          const nearS = slices[sIdx - 1];
          const farS = slices[sIdx];
          if (ghostWorldDist >= nearS.worldDist && ghostWorldDist < farS.worldDist) {
            const alpha =
              (ghostWorldDist - nearS.worldDist) /
              Math.max(0.001, farS.worldDist - nearS.worldDist);
            ghostSliceIdx = sIdx;
            ghostInterp = {
              x: nearS.x + (farS.x - nearS.x) * alpha,
              y: nearS.y + (farS.y - nearS.y) * alpha,
              halfW: nearS.halfW + (farS.halfW - nearS.halfW) * alpha,
              worldDist: ghostWorldDist,
            };
            break;
          }
        }
      }

      for (let i = slices.length - 1; i >= 1; i--) {
        const far = slices[i];
        const near = slices[i - 1];
        if (far.y > near.y) continue; // hill crest occlusion

        // Ground / shoulder strip
        ctx.fillStyle = far.stripe ? palette.grassA : palette.grassB;
        ctx.fillRect(0, far.y, w, near.y - far.y + 1.5);

        // Rumble strips
        ctx.fillStyle = far.stripe ? palette.rumbleA : palette.rumbleB;
        const farR = far.halfW * 1.12;
        const nearR = near.halfW * 1.12;
        ctx.beginPath();
        ctx.moveTo(far.x - farR, far.y);
        ctx.lineTo(far.x + farR, far.y);
        ctx.lineTo(near.x + nearR, near.y + 1);
        ctx.lineTo(near.x - nearR, near.y + 1);
        ctx.closePath();
        ctx.fill();

        // Asphalt surface
        ctx.fillStyle = far.stripe ? palette.roadA : palette.roadB;
        ctx.beginPath();
        ctx.moveTo(far.x - far.halfW, far.y);
        ctx.lineTo(far.x + far.halfW, far.y);
        ctx.lineTo(near.x + near.halfW, near.y + 1);
        ctx.lineTo(near.x - near.halfW, near.y + 1);
        ctx.closePath();
        ctx.fill();

        // Center dashed line
        if (far.stripe) {
          ctx.fillStyle = palette.laneColor;
          const farLW = Math.max(0.8, far.halfW * 0.045);
          const nearLW = Math.max(1, near.halfW * 0.045);
          ctx.beginPath();
          ctx.moveTo(far.x - farLW, far.y);
          ctx.lineTo(far.x + farLW, far.y);
          ctx.lineTo(near.x + nearLW, near.y + 1);
          ctx.lineTo(near.x - nearLW, near.y + 1);
          ctx.closePath();
          ctx.fill();
        }

        // Roadside props
        if (far.segIdx % 4 === 0 && far.scale > 0.06) {
          const offsetLeft = far.halfW * (1.42 + ((far.segIdx * 17) % 10) * 0.14);
          const offsetRight = far.halfW * (1.42 + ((far.segIdx * 23) % 10) * 0.14);
          drawSceneryProp(far.x - offsetLeft, far.y + 2, far.scale * 1.15, -1, far.segIdx, activeTheme);
          drawSceneryProp(far.x + offsetRight, far.y + 2, far.scale * 1.15, 1, far.segIdx + 3, activeTheme);
        }

        // Sprint / KOM arches
        for (const seg of activeRoute.segments) {
          const startDiff = Math.abs(far.worldDist % routeLen - seg.startM);
          const endDiff = Math.abs(far.worldDist % routeLen - seg.endM);
          if (startDiff < segLen * 0.65) {
            drawArch(
              far.x,
              far.y,
              far.halfW,
              far.scale,
              `${seg.type === 'kom' ? 'KOM START' : 'SPRINT START'} • ${seg.name.toUpperCase()}`,
              seg.type === 'kom' ? '#f59e0b' : '#22c55e',
            );
          } else if (endDiff < segLen * 0.65) {
            drawArch(
              far.x,
              far.y,
              far.halfW,
              far.scale,
              `${seg.type === 'kom' ? 'KOM FINISH' : 'SPRINT FINISH'}`,
              '#f8fafc',
            );
          }
        }

        // Ghost pacer cyclist ahead on road (rendered exactly once via sub-slice interpolation)
        if (i === ghostSliceIdx && ghostInterp) {
          const ppm = ghostInterp.halfW / roadHalfWorld;
          const laneOffsetM = 0.85;
          const curveAtGhost = getRoadCurve(ghostInterp.worldDist, activeTheme);
          const ghostSample = sampleRouteAtDistance(activeRoute, ghostInterp.worldDist);
          const anchorX = ghostInterp.x + laneOffsetM * ppm;
          const yawRad = clamp(
            curveAtGhost * 0.22 - Math.atan2(laneOffsetM, Math.max(2.5, ghostDelta)),
            -0.55,
            0.55,
          );
          const leanRad = clamp(-curveAtGhost * 0.09, -0.24, 0.24);
          drawGhostRoadCyclist(ctx, {
            anchorX,
            anchorY: ghostInterp.y,
            ppm,
            depthM: ghostDelta,
            yawRad,
            leanRad,
            gradePct: ghostSample.gradePct,
            crankAngleRad: ghostCrankAngle,
            wheelAngleRad: ghostWheelAngle,
            ghostWatts: pacerWatts,
            drafting,
            pulsePhase,
          });
        }
      }

      // 5. Atmospheric horizon fog
      const fogGrad = ctx.createLinearGradient(0, horizonY - 20, 0, horizonY + 80);
      fogGrad.addColorStop(0, palette.fogColor);
      fogGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fogGrad;
      ctx.fillRect(0, horizonY - 20, w, 100);

      // 6. High-speed motion lines (> 36 km/h)
      if (!paused && spd > 36) {
        const intensity = Math.min(1, (spd - 36) / 26);
        ctx.strokeStyle = drafting
          ? `rgba(56, 189, 248, ${intensity * 0.35})`
          : `rgba(255, 255, 255, ${intensity * 0.28})`;
        ctx.lineWidth = drafting ? 2.2 : 1.5;
        for (let i = 0; i < 16; i++) {
          const seed = (now * 0.015 + i * 37.7) % 100;
          const ang = (i / 16) * Math.PI * 2;
          const r1 = 160 + seed * 3.8;
          const r2 = r1 + 35 + intensity * 40;
          ctx.beginPath();
          ctx.moveTo(w / 2 + Math.cos(ang) * r1, h * 0.48 + Math.sin(ang) * r1 * 0.56);
          ctx.lineTo(w / 2 + Math.cos(ang) * r2, h * 0.48 + Math.sin(ang) * r2 * 0.56);
          ctx.stroke();
        }
      }

      // 7. Subtle POV vignette
      const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.max(w, h) * 0.78);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(6, 10, 18, 0.52)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      resizeObserver?.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="road-canvas" />;
}
