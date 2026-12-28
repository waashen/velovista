import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type {
  CameraViewMode,
  GhostVisualStyle,
  RiderLoadout,
  RouteDefinition,
  ScenicTheme,
} from '../types/ride';
import { resolveLoadout } from '../data/garageCatalog';
import { clamp } from '../utils/math';
import { computeWheelAngularVelocityRadPerSec } from '../services/physicsEngine';
import { resolveRouteDistance, sampleRouteAtDistance } from '../services/routeEngine';
import {
  ROAD_TILE_LENGTH_M,
  THEME_VISUALS,
  WHEEL_OUTER_RADIUS_M,
  buildArchGantry,
  buildSceneryProp,
  createCameraRigState,
  createConfiguredRenderer,
  createCyclistRig3D,
  createRoadTexture,
  createSkyDome,
  createStudioEnvironment,
  disposeObject3D,
  loadCustomGlbRig,
  roadCurveX,
  teardownRenderer,
  updateStageCamera,
  type CyclistRig3D,
} from '../engine3d';

interface ThreeRoadStageProps {
  route: RouteDefinition;
  theme: ScenicTheme;
  distanceM: number;
  speedKmh: number;
  powerW: number;
  cadenceRpm: number;
  ftpWatts: number;
  ghostDistanceM: number;
  ghostSpeedKmh: number;
  ghostWatts: number;
  ghostEnabled: boolean;
  ghostStyle: GhostVisualStyle;
  isDrafting: boolean;
  cameraMode: CameraViewMode;
  customModelUrl: string | null;
  loadout: RiderLoadout;
  isPaused: boolean;
  suspended?: boolean;
  onRegisterCapture?: (fn: (() => HTMLCanvasElement | null) | null) => void;
  onStageFrame?: (source: HTMLCanvasElement) => void;
}

const SLICE_COUNT = 150;
const SLICE_START_M = -16;
const SLICE_STEP_M = 1.75;
const ROAD_HALF_W = 4.6;
const TERRAIN_W = 42;
const PROP_SLOT_M = 8.5;
const PROP_COUNT = 36;
const PLAYER_LANE_X = 1.25;

export function ThreeRoadStage(props: ThreeRoadStageProps) {
  const { route, theme, ghostStyle, ghostWatts, isDrafting } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tagRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = createConfiguredRenderer({
        antialias: true,
        shadowMapSize: 1024,
        toneMappingExposure: 1.08,
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser.');
      return;
    }

    const initW = container.clientWidth || window.innerWidth;
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    renderer.setSize(initW, initH);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const visuals = THEME_VISUALS[theme];
    scene.fog = new THREE.FogExp2(visuals.fogColor, visuals.fogDensity);
    scene.add(createSkyDome(visuals));

    // Subtle PMREM environment map for crisp helmet, lens, carbon & alloy specular highlights
    const studioEnv = createStudioEnvironment(renderer, 0.05);
    scene.environment = studioEnv.envMap;
    scene.environmentIntensity = 0.32;

    const camera = new THREE.PerspectiveCamera(58, initW / initH, 0.2, 460);

    // Lighting rig (hemisphere dialed back to balance IBL + warm golden-hour sun tracking rider)
    scene.add(new THREE.HemisphereLight(visuals.hemiSky, visuals.hemiGround, 0.72));

    const sun = new THREE.DirectionalLight(visuals.sunColor, 2.15);
    sun.position.set(18, 28, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 90;
    const shadowBound = 22;
    sun.shadow.camera.left = -shadowBound;
    sun.shadow.camera.right = shadowBound;
    sun.shadow.camera.top = shadowBound;
    sun.shadow.camera.bottom = -shadowBound;
    sun.shadow.bias = -0.0006;
    scene.add(sun);
    scene.add(sun.target);

    // Pre-allocated dynamic road ribbon (-16m .. +245m)
    const roadTex = createRoadTexture();
    const roadPositions = new Float32Array(SLICE_COUNT * 2 * 3);
    const roadUvs = new Float32Array(SLICE_COUNT * 2 * 2);
    const roadIndices: number[] = [];
    for (let i = 0; i < SLICE_COUNT - 1; i++) {
      const a = i * 2;
      roadIndices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.BufferAttribute(roadPositions, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUvs, 2));
    roadGeo.setIndex(roadIndices);
    const roadMesh = new THREE.Mesh(
      roadGeo,
      new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.86, metalness: 0.04 }),
    );
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);

    // Flanking valley terrain ribbons
    const terrainGeo = new THREE.BufferGeometry();
    const terrVerts = new Float32Array(SLICE_COUNT * 4 * 3);
    const terrIdx: number[] = [];
    for (let i = 0; i < SLICE_COUNT - 1; i++) {
      const l0 = i * 4;
      terrIdx.push(l0, l0 + 4, l0 + 1, l0 + 1, l0 + 4, l0 + 5);
      const r0 = l0 + 2;
      terrIdx.push(r0, r0 + 4, r0 + 1, r0 + 1, r0 + 4, r0 + 5);
    }
    terrainGeo.setAttribute('position', new THREE.BufferAttribute(terrVerts, 3));
    terrainGeo.setIndex(terrIdx);
    const terrainMesh = new THREE.Mesh(
      terrainGeo,
      new THREE.MeshStandardMaterial({ color: visuals.grassHex, roughness: 0.94, flatShading: true }),
    );
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);

    // Optional ocean plane for Coastal theme
    if (visuals.waterHex) {
      const waterPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(520, 520),
        new THREE.MeshStandardMaterial({ color: visuals.waterHex, roughness: 0.18, metalness: 0.55 }),
      );
      waterPlane.rotation.x = -Math.PI / 2;
      waterPlane.position.y = -5.5;
      scene.add(waterPlane);
    }

    // Distant scenic mountain peaks ring
    const mountainRing = new THREE.Group();
    const peakMat = new THREE.MeshStandardMaterial({
      color: visuals.cliffHex,
      roughness: 0.92,
      flatShading: true,
    });
    for (let p = 0; p < 14; p++) {
      const ang = (p / 14) * Math.PI * 2;
      const dist = 230 + (p % 3) * 35;
      const h = theme === 'coastal' ? 28 + (p % 4) * 14 : 68 + (p % 5) * 24;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(54 + (p % 3) * 16, h, 6), peakMat);
      peak.position.set(Math.cos(ang) * dist, h * 0.34 - 16, Math.sin(ang) * dist);
      mountainRing.add(peak);
    }
    scene.add(mountainRing);

    // World-slot-locked roadside scenery prop pools
    const propLeftPool: THREE.Group[] = [];
    const propRightPool: THREE.Group[] = [];
    for (let i = 0; i < PROP_COUNT; i++) {
      const pl = buildSceneryProp(theme, i, 'left');
      const pr = buildSceneryProp(theme, i + 7, 'right');
      propLeftPool.push(pl);
      propRightPool.push(pr);
      scene.add(pl, pr);
    }

    // Segment start/finish arch gantries
    const archItems: Array<{ worldDist: number; mesh: THREE.Group }> = [];
    route.segments.forEach((seg) => {
      const startArch = buildArchGantry(
        seg.type === 'kom' ? 'KOM START' : 'SPRINT START',
        seg.type === 'kom' ? 0xf59e0b : 0x10b981,
      );
      const endArch = buildArchGantry(
        seg.type === 'kom' ? 'KOM FINISH' : 'SPRINT FINISH',
        0xf8fafc,
      );
      scene.add(startArch, endArch);
      archItems.push({ worldDist: seg.startM, mesh: startArch });
      archItems.push({ worldDist: seg.endM, mesh: endArch });
    });

    // Slipstream wake streaks when drafting
    const slipstreamGroup = new THREE.Group();
    const slipMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
    });
    const slipStreaks: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.035, 1.35), slipMat);
      slipStreaks.push(m);
      slipstreamGroup.add(m);
    }
    slipstreamGroup.visible = false;
    scene.add(slipstreamGroup);

    // 3D Riders: Player, Ghost Pacer, and 2 Ambient Peloton Riders
    const formatBodyFitKey = (fit?: RiderLoadout['bodyFit']) =>
      fit ? `${fit.heightCm}|${fit.inseamCm}|${fit.armLengthCm}|${fit.frameSize ?? 'auto'}` : 'default';
    const initialLoadout = resolveLoadout(propsRef.current.loadout);
    let activeLoadoutKey = `${initialLoadout.bike.id}|${initialLoadout.wheelset.id}|${initialLoadout.apparel.id}|${initialLoadout.style.id}|${formatBodyFitKey(propsRef.current.loadout.bodyFit)}`;

    let playerRig: CyclistRig3D = createCyclistRig3D({
      role: 'player',
      bike: initialLoadout.bike,
      wheelset: initialLoadout.wheelset,
      apparel: initialLoadout.apparel,
      style: initialLoadout.style,
      bodyFit: propsRef.current.loadout.bodyFit,
    });
    if (propsRef.current.customModelUrl) {
      if (playerRig.body) playerRig.body.visible = false;
      if (playerRig.apparel) playerRig.apparel.root.visible = false;
    }
    scene.add(playerRig.root);

    const ghostRig: CyclistRig3D = createCyclistRig3D({ role: 'ghost', ghostStyle });
    scene.add(ghostRig.root);

    const ambientRiders = [
      {
        rig: createCyclistRig3D({ role: 'ambient', jerseyColor: 0xec4899, accentColor: 0xf472b6 }),
        distM: propsRef.current.distanceM + 48,
        speedMps: 8.1,
        laneX: -1.65,
        crank: 0.3,
        wheel: 0,
      },
      {
        rig: createCyclistRig3D({ role: 'ambient', jerseyColor: 0x10b981, accentColor: 0x6ee7b7 }),
        distM: propsRef.current.distanceM + 92,
        speedMps: 9.2,
        laneX: -0.95,
        crank: 1.7,
        wheel: 0,
      },
    ];
    ambientRiders.forEach((a) => scene.add(a.rig.root));

    // Hot-swap custom .GLB or Garage loadout safely with unmount & race guard
    let disposed = false;
    let activeCustomUrl: string | null = null;
    let swapReqId = 0;
    const maybeSwapPlayerRig = (url: string | null, currentLoadout: RiderLoadout) => {
      const nextKey = `${currentLoadout.bikeId}|${currentLoadout.wheelsetId}|${currentLoadout.apparelId}|${currentLoadout.styleId ?? ''}|${formatBodyFitKey(currentLoadout.bodyFit)}`;
      if (url === activeCustomUrl && nextKey === activeLoadoutKey) return;

      const resolved = resolveLoadout(currentLoadout);

      if (!url) {
        swapReqId += 1;
        activeCustomUrl = null;
        activeLoadoutKey = nextKey;
        scene.remove(playerRig.root);
        playerRig.dispose();
        playerRig = createCyclistRig3D({
          role: 'player',
          bike: resolved.bike,
          wheelset: resolved.wheelset,
          apparel: resolved.apparel,
          style: resolved.style,
          bodyFit: currentLoadout.bodyFit,
        });
        scene.add(playerRig.root);
        return;
      }

      const reqId = ++swapReqId;
      activeCustomUrl = url;
      activeLoadoutKey = nextKey;
      loadCustomGlbRig(url, 'player', {
        bike: resolved.bike,
        wheelset: resolved.wheelset,
        apparel: resolved.apparel,
        style: resolved.style,
        bodyFit: currentLoadout.bodyFit,
      })
        .then((loaded) => {
          if (disposed || reqId !== swapReqId) {
            loaded.dispose();
            return;
          }
          scene.remove(playerRig.root);
          playerRig.dispose();
          playerRig = loaded;
          scene.add(playerRig.root);
        })
        .catch((err) => {
          console.warn('[ThreeRoadStage] Failed to load custom GLB:', err);
          if (playerRig.body) playerRig.body.visible = true;
          if (playerRig.apparel) playerRig.apparel.root.visible = true;
        });
    };

    // Animation loop state
    let rafId = 0;
    let lastNow = performance.now();
    let elapsed = 0;
    let smoothDistM = propsRef.current.distanceM;
    let smoothGhostDistM = propsRef.current.ghostDistanceM;
    let playerCrank = 0;
    let ghostCrank = 0;
    let playerWheel = 0;
    let ghostWheel = 0;

    const cameraState = createCameraRigState();
    const vAhead = new THREE.Vector3();
    const vHeadWorld = new THREE.Vector3();

    const resize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', resize);
    const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    resizeObs?.observe(container);

    const placeRiderOnRoad = (
      obj: THREE.Object3D,
      relDist: number,
      worldDist: number,
      baseRoadX: number,
      baseRoadY: number,
      laneOffsetX: number,
    ) => {
      const rx = roadCurveX(worldDist, theme) - baseRoadX;
      const ry = sampleRouteAtDistance(route, worldDist).elevationM - baseRoadY;
      obj.position.set(rx + laneOffsetX, ry, relDist);

      const aheadD = worldDist + 2.2;
      vAhead.set(
        roadCurveX(aheadD, theme) - baseRoadX + laneOffsetX,
        sampleRouteAtDistance(route, aheadD).elevationM - baseRoadY,
        relDist + 2.2,
      );
      obj.lookAt(vAhead);
    };

    const routeLen = Math.max(1, route.distanceM);

    const animate = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      const p = propsRef.current;

      // Skip GPU rendering while covered by the Garage 3D turntable modal
      if (p.suspended) {
        rafId = requestAnimationFrame(animate);
        return;
      }

      elapsed += dt;
      maybeSwapPlayerRig(p.customModelUrl, p.loadout);

      // Dead-reckoning smoothing between 10Hz telemetry ticks
      if (Math.abs(p.distanceM - smoothDistM) > 25) smoothDistM = p.distanceM;
      else {
        if (!p.isPaused) smoothDistM += (p.speedKmh / 3.6) * dt;
        smoothDistM += (p.distanceM - smoothDistM) * Math.min(1, dt * 8);
      }
      if (Math.abs(p.ghostDistanceM - smoothGhostDistM) > 25) smoothGhostDistM = p.ghostDistanceM;
      else {
        if (!p.isPaused) smoothGhostDistM += (p.ghostSpeedKmh / 3.6) * dt;
        smoothGhostDistM += (p.ghostDistanceM - smoothGhostDistM) * Math.min(1, dt * 8);
      }

      const playerMps = p.isPaused ? 0 : Math.max(0, p.speedKmh / 3.6);
      const ghostMps = p.isPaused ? 0 : Math.max(0, p.ghostSpeedKmh / 3.6);
      playerWheel += computeWheelAngularVelocityRadPerSec(playerMps, WHEEL_OUTER_RADIUS_M) * dt;
      ghostWheel += computeWheelAngularVelocityRadPerSec(ghostMps, WHEEL_OUTER_RADIUS_M) * dt;
      if (p.cadenceRpm > 4 && !p.isPaused) {
        playerCrank += (p.cadenceRpm / 60) * Math.PI * 2 * dt;
      }
      if (ghostMps > 0.25) {
        const gRpm = clamp(74 + ghostMps * 2.1, 68, 102);
        ghostCrank += (gRpm / 60) * Math.PI * 2 * dt;
      }

      const baseRoadX = roadCurveX(smoothDistM, theme);
      const playerSample = sampleRouteAtDistance(route, smoothDistM);
      const baseRoadY = playerSample.elevationM;

      // 1. Update road & terrain ribbon
      for (let i = 0; i < SLICE_COUNT; i++) {
        const relZ = SLICE_START_M + i * SLICE_STEP_M;
        const wd = smoothDistM + relZ;
        const rx = roadCurveX(wd, theme) - baseRoadX;
        const ry = sampleRouteAtDistance(route, wd).elevationM - baseRoadY;
        const vTex = wd / ROAD_TILE_LENGTH_M;

        const rIdx = i * 6;
        roadPositions[rIdx] = rx - ROAD_HALF_W;
        roadPositions[rIdx + 1] = ry;
        roadPositions[rIdx + 2] = relZ;
        roadPositions[rIdx + 3] = rx + ROAD_HALF_W;
        roadPositions[rIdx + 4] = ry;
        roadPositions[rIdx + 5] = relZ;

        const uvIdx = i * 4;
        roadUvs[uvIdx] = 0;
        roadUvs[uvIdx + 1] = vTex;
        roadUvs[uvIdx + 2] = 1;
        roadUvs[uvIdx + 3] = vTex;

        const bankH = theme === 'coastal' ? -2.2 : 1.8 + Math.sin(wd * 0.04) * 2.6;
        const tIdx = i * 12;
        terrVerts[tIdx] = rx - ROAD_HALF_W - TERRAIN_W;
        terrVerts[tIdx + 1] = ry + bankH + (theme === 'coastal' ? -5.5 : 3.4);
        terrVerts[tIdx + 2] = relZ;
        terrVerts[tIdx + 3] = rx - ROAD_HALF_W;
        terrVerts[tIdx + 4] = ry - 0.04;
        terrVerts[tIdx + 5] = relZ;
        terrVerts[tIdx + 6] = rx + ROAD_HALF_W;
        terrVerts[tIdx + 7] = ry - 0.04;
        terrVerts[tIdx + 8] = relZ;
        terrVerts[tIdx + 9] = rx + ROAD_HALF_W + TERRAIN_W;
        terrVerts[tIdx + 10] = ry + bankH * 0.7 + (theme === 'coastal' ? 4.5 : 2.8);
        terrVerts[tIdx + 11] = relZ;
      }
      roadGeo.attributes.position.needsUpdate = true;
      roadGeo.attributes.uv.needsUpdate = true;
      roadGeo.computeVertexNormals();
      terrainGeo.attributes.position.needsUpdate = true;
      terrainGeo.computeVertexNormals();

      // 2. Reposition pooled roadside scenery props locked permanently by world slot
      const firstSlot = Math.floor((smoothDistM - 18) / PROP_SLOT_M);
      for (let i = 0; i < PROP_COUNT; i++) {
        const slot = firstSlot + i;
        const poolIdx = ((slot % PROP_COUNT) + PROP_COUNT) % PROP_COUNT;
        const wd = slot * PROP_SLOT_M;
        const relZ = wd - smoothDistM;
        const rx = roadCurveX(wd, theme) - baseRoadX;
        const ry = sampleRouteAtDistance(route, wd).elevationM - baseRoadY;
        const jitterL = (Math.abs(slot * 37) % 10) * 0.65;
        const jitterR = (Math.abs(slot * 53) % 10) * 0.65;

        const pl = propLeftPool[poolIdx];
        pl.position.set(rx - ROAD_HALF_W - 3.2 - jitterL, ry, relZ);
        pl.rotation.y = (Math.abs(slot * 137) % 360) * (Math.PI / 180);

        const pr = propRightPool[poolIdx];
        pr.position.set(rx + ROAD_HALF_W + 3.2 + jitterR, ry, relZ);
        pr.rotation.y = (Math.abs(slot * 251) % 360) * (Math.PI / 180);
      }

      // 3. Position Sprint/KOM arches
      const riderRoutePos = resolveRouteDistance(route, smoothDistM);
      const wrappedRider = riderRoutePos.effectiveDistanceM;
      for (const item of archItems) {
        let delta = item.worldDist - wrappedRider;
        if (riderRoutePos.isClosedLoop) {
          if (delta < -routeLen / 2) delta += routeLen;
          if (delta > routeLen / 2) delta -= routeLen;
        } else if (riderRoutePos.reversing) {
          delta = -delta;
        }
        if (delta > -20 && delta < 230) {
          item.mesh.visible = true;
          const wd = smoothDistM + delta;
          const rx = roadCurveX(wd, theme) - baseRoadX;
          const ry = sampleRouteAtDistance(route, wd).elevationM - baseRoadY;
          item.mesh.position.set(rx, ry, delta);
          item.mesh.lookAt(
            roadCurveX(wd + 2, theme) - baseRoadX,
            sampleRouteAtDistance(route, wd + 2).elevationM - baseRoadY,
            delta + 2,
          );
        } else {
          item.mesh.visible = false;
        }
      }

      // 4. Player rider update
      const curveNow = (roadCurveX(smoothDistM + 3, theme) - roadCurveX(smoothDistM - 3, theme)) * 0.08;
      playerRig.root.visible = p.cameraMode !== 'pov';
      placeRiderOnRoad(playerRig.root, 0, smoothDistM, baseRoadX, baseRoadY, PLAYER_LANE_X);
      playerRig.update(dt, {
        crankAngle: playerCrank,
        wheelAngle: playerWheel,
        cadenceRpm: p.isPaused ? 0 : p.cadenceRpm,
        powerW: p.powerW,
        ftpW: p.ftpWatts,
        gradePct: playerSample.gradePct,
        leanRad: clamp(-curveNow * 0.55, -0.22, 0.22),
        drafting: p.isDrafting,
        elapsedTime: elapsed,
      });

      // 5. Ghost Pacer with smooth lateral passing offset
      const ghostRoutePos = resolveRouteDistance(route, smoothGhostDistM);
      let ghostDelta = ghostRoutePos.effectiveDistanceM - wrappedRider;
      if (riderRoutePos.isClosedLoop) {
        if (ghostDelta < -routeLen / 2) ghostDelta += routeLen;
        if (ghostDelta > routeLen / 2) ghostDelta -= routeLen;
      } else if (riderRoutePos.reversing) {
        ghostDelta = -ghostDelta;
      }
      const ghostLaneX = PLAYER_LANE_X + Math.exp(-Math.pow(ghostDelta / 3.0, 2)) * -1.05;
      const ghostVisible = p.ghostEnabled && ghostDelta > -14 && ghostDelta < 185;
      ghostRig.root.visible = ghostVisible;

      if (ghostVisible) {
        const gWorld = smoothDistM + ghostDelta;
        const gSample = sampleRouteAtDistance(route, gWorld);
        const gCurve = (roadCurveX(gWorld + 3, theme) - roadCurveX(gWorld - 3, theme)) * 0.08;
        placeRiderOnRoad(ghostRig.root, ghostDelta, gWorld, baseRoadX, baseRoadY, ghostLaneX);
        ghostRig.update(dt, {
          crankAngle: ghostCrank,
          wheelAngle: ghostWheel,
          cadenceRpm: p.isPaused ? 0 : clamp(74 + ghostMps * 2.1, 68, 102),
          powerW: p.ghostWatts,
          ftpW: p.ftpWatts,
          gradePct: gSample.gradePct,
          leanRad: clamp(-gCurve * 0.55, -0.22, 0.22),
          drafting: p.isDrafting,
          elapsedTime: elapsed,
        });
      }

      // 6. Slipstream wake streaks
      slipstreamGroup.visible = p.isDrafting && ghostDelta > 1.2 && ghostDelta < 11;
      if (slipstreamGroup.visible) {
        slipStreaks.forEach((streak, idx) => {
          const prog = (elapsed * 2.8 + idx / slipStreaks.length) % 1;
          const zPos = ghostDelta * (1 - prog);
          const wd = smoothDistM + zPos;
          streak.position.set(
            roadCurveX(wd, theme) - baseRoadX + PLAYER_LANE_X + (idx % 2 === 0 ? -0.35 : 0.35),
            sampleRouteAtDistance(route, wd).elevationM - baseRoadY + 0.55 + (idx % 3) * 0.22,
            zPos,
          );
        });
      }

      // 7. Ambient peloton riders
      for (const amb of ambientRiders) {
        if (!p.isPaused) {
          amb.distM += amb.speedMps * dt;
          amb.wheel += computeWheelAngularVelocityRadPerSec(amb.speedMps, WHEEL_OUTER_RADIUS_M) * dt;
          amb.crank += (82 / 60) * Math.PI * 2 * dt;
        }
        const wrAmb = resolveRouteDistance(route, amb.distM).effectiveDistanceM;
        let dAmb = wrAmb - wrappedRider;
        if (riderRoutePos.isClosedLoop) {
          if (dAmb < -routeLen / 2) dAmb += routeLen;
          if (dAmb > routeLen / 2) dAmb -= routeLen;
        } else if (riderRoutePos.reversing) {
          dAmb = -dAmb;
        }
        if (dAmb > -16 && dAmb < 180) {
          amb.rig.root.visible = true;
          const awd = smoothDistM + dAmb;
          placeRiderOnRoad(amb.rig.root, dAmb, awd, baseRoadX, baseRoadY, amb.laneX);
          amb.rig.update(dt, {
            crankAngle: amb.crank,
            wheelAngle: amb.wheel,
            cadenceRpm: p.isPaused ? 0 : 82,
            powerW: 170,
            ftpW: 220,
            gradePct: sampleRouteAtDistance(route, awd).gradePct,
            leanRad: 0,
            drafting: false,
            elapsedTime: elapsed,
          });
        } else {
          amb.rig.root.visible = false;
        }
      }

      // 8. Spring-damped multi-angle camera
      updateStageCamera(camera, cameraState, {
        cameraMode: p.cameraMode,
        dt,
        playerLaneX: PLAYER_LANE_X,
        backWorldX: roadCurveX(smoothDistM - 4.6, theme) - baseRoadX,
        backWorldY: sampleRouteAtDistance(route, smoothDistM - 4.6).elevationM - baseRoadY,
        aheadWorldX: roadCurveX(smoothDistM + 10, theme) - baseRoadX,
        aheadWorldY: sampleRouteAtDistance(route, smoothDistM + 10).elevationM - baseRoadY,
      });

      sun.position.set(PLAYER_LANE_X + 18, 28, 12);
      sun.target.position.set(PLAYER_LANE_X, 0, 8);
      mountainRing.position.set(0, 0, 0);

      renderer.render(scene, camera);
      propsRef.current.onStageFrame?.(renderer.domElement);

      // 9. Project floating pacer tag above ghost helmet
      const tagEl = tagRef.current;
      if (tagEl) {
        if (ghostVisible && ghostDelta > 0.8 && ghostDelta < 85) {
          ghostRig.headAnchor.getWorldPosition(vHeadWorld);
          vHeadWorld.y += 0.62;
          vHeadWorld.project(camera);
          if (vHeadWorld.z < 1 && vHeadWorld.x > -1.05 && vHeadWorld.x < 1.05) {
            const cw = container.clientWidth || window.innerWidth;
            const ch = container.clientHeight || window.innerHeight;
            const sx = (vHeadWorld.x * 0.5 + 0.5) * cw;
            const sy = (-vHeadWorld.y * 0.5 + 0.5) * ch;
            tagEl.style.opacity =
              ghostDelta > 65 ? String(Math.max(0, 1 - (ghostDelta - 65) / 20)) : '1';
            tagEl.style.transform = `translate(-50%, -100%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
            tagEl.style.display = 'block';
          } else {
            tagEl.style.display = 'none';
          }
        } else {
          tagEl.style.display = 'none';
        }
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    propsRef.current.onRegisterCapture?.(() => {
      if (disposed) return null;
      renderer.render(scene, camera);
      propsRef.current.onStageFrame?.(renderer.domElement);
      return renderer.domElement;
    });

    return () => {
      disposed = true;
      propsRef.current.onRegisterCapture?.(null);
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      resizeObs?.disconnect();
      playerRig.dispose();
      ghostRig.dispose();
      ambientRiders.forEach((a) => a.rig.dispose());
      disposeObject3D(scene);
      studioEnv.dispose();
      teardownRenderer(renderer);
    };
  }, [route, theme, ghostStyle]);

  return (
    <div className="three-stage-wrap">
      <div ref={containerRef} className="three-canvas-container" />
      <div
        ref={tagRef}
        className={`pacer-world-tag ${isDrafting ? 'drafting' : ''}`}
        style={{ display: 'none' }}
      >
        {isDrafting ? 'DRAFT -28%' : `PACER · ${Math.round(ghostWatts)}W`}
      </div>
      {webglError && (
        <div className="yt-fallback-banner">
          <p>{webglError}</p>
        </div>
      )}
    </div>
  );
}

export default ThreeRoadStage;
