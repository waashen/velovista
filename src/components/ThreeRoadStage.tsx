import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type {
  CameraViewMode,
  GhostVisualStyle,
  RouteDefinition,
  ScenicTheme,
} from '../types/ride';
import { clamp } from '../services/ftmsProtocol';
import { sampleRouteAtDistance } from '../services/physicsEngine';
import {
  createCyclistRig3D,
  loadCustomGlbRig,
  type CyclistRig3D,
} from '../services/threeCyclistBuilder';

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
  isPaused: boolean;
}

interface ThemeVisuals {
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

const THEME_VISUALS: Record<ScenicTheme, ThemeVisuals> = {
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

function roadCurveX(worldDistM: number, theme: ScenicTheme): number {
  const f1 = theme === 'alpine' ? 0.0115 : theme === 'coastal' ? 0.0085 : 0.0102;
  const f2 = theme === 'alpine' ? 0.0048 : 0.0036;
  return Math.sin(worldDistM * f1) * 14 + Math.cos(worldDistM * f2) * 8;
}

function createRoadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Base weathered asphalt
  ctx.fillStyle = '#2d333d';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle aggregate grain
  for (let i = 0; i < 6500; i++) {
    const x = (i * 73) % 512;
    const y = (i * 197 + Math.floor(i / 50) * 13) % 512;
    const shade = 36 + (i % 24);
    ctx.fillStyle = `rgb(${shade}, ${shade + 3}, ${shade + 8})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Slight tire track darkening
  ctx.fillStyle = 'rgba(12, 16, 22, 0.25)';
  ctx.fillRect(92, 0, 62, 512);
  ctx.fillRect(358, 0, 62, 512);

  // Crisp shoulder white lines
  ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.fillRect(18, 0, 12, 512);
  ctx.fillRect(482, 0, 12, 512);

  // Center dashed lane divider
  ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
  ctx.fillRect(249, 40, 14, 175);
  ctx.fillRect(249, 296, 14, 175);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSkyDome(t: ThemeVisuals): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, t.skyTop);
  grad.addColorStop(0.45, t.skyMid);
  grad.addColorStop(0.56, t.skyHorizon);
  grad.addColorStop(1.0, t.skyTop);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.SphereGeometry(380, 24, 18);
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false });
  return new THREE.Mesh(geo, mat);
}

function buildSceneryProp(theme: ScenicTheme, idx: number): THREE.Group {
  const g = new THREE.Group();

  if (theme === 'alpine') {
    // Layered 3D conifer pine tree
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.28, 1.8, 7),
      new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.9 }),
    );
    trunk.position.y = 0.9;
    trunk.castShadow = true;
    g.add(trunk);

    const leafMat = new THREE.MeshStandardMaterial({
      color: idx % 2 === 0 ? 0x1a4731 : 0x22543d,
      roughness: 0.85,
    });
    for (let tier = 0; tier < 3; tier++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(2.1 - tier * 0.48, 3.2 - tier * 0.35, 7),
        leafMat,
      );
      cone.position.y = 2.6 + tier * 1.85;
      cone.castShadow = true;
      g.add(cone);
    }
    const scale = 0.8 + (idx % 5) * 0.14;
    g.scale.setScalar(scale);
  } else if (theme === 'coastal') {
    if (idx % 3 === 0) {
      // Coastal cliff boulder
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.1 + (idx % 3) * 0.45, 0),
        new THREE.MeshStandardMaterial({ color: 0x64626e, roughness: 0.9 }),
      );
      rock.scale.set(1.4, 0.72, 1.1);
      rock.position.y = 0.55;
      rock.castShadow = true;
      g.add(rock);
    } else {
      // Curved palm tree
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.4, 2.4, 0),
        new THREE.Vector3(1.1, 4.8, 0.2),
        new THREE.Vector3(1.3, 6.4, 0.3),
      ]);
      const trunk = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 10, 0.2, 7, false),
        new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.88 }),
      );
      trunk.castShadow = true;
      g.add(trunk);

      const frondMat = new THREE.MeshStandardMaterial({
        color: 0x2f6f46,
        roughness: 0.75,
        side: THREE.DoubleSide,
      });
      for (let f = 0; f < 6; f++) {
        const ang = (f / 6) * Math.PI * 2;
        const frond = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.9, 4), frondMat);
        frond.position.set(1.3 + Math.cos(ang) * 1.1, 6.2, 0.3 + Math.sin(ang) * 1.1);
        frond.rotation.z = Math.cos(ang) * 1.15;
        frond.rotation.x = Math.sin(ang) * 1.15;
        g.add(frond);
      }
    }
  } else {
    // Kyoto bamboo cluster + stone lanterns + occasional vermilion Torii pillar
    if (idx % 10 === 0) {
      const redMat = new THREE.MeshStandardMaterial({ color: 0xc22727, roughness: 0.45 });
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 5.2, 10), redMat);
      post.position.y = 2.6;
      post.castShadow = true;
      g.add(post);
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.35, 0.55),
        new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.7 }),
      );
      cap.position.y = 5.3;
      g.add(cap);
    } else if (idx % 5 === 0) {
      // Warm stone lantern
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0x737373, roughness: 0.9 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.3, 0.65), stoneMat);
      base.position.y = 0.65;
      g.add(base);
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.42, 0.44),
        new THREE.MeshStandardMaterial({
          color: 0xfde68a,
          emissive: new THREE.Color(0xf59e0b),
          emissiveIntensity: 1.4,
        }),
      );
      lamp.position.y = 1.5;
      g.add(lamp);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.55, 4), stoneMat);
      roof.position.y = 1.98;
      roof.rotation.y = Math.PI / 4;
      g.add(roof);
    } else {
      const bamMat = new THREE.MeshStandardMaterial({ color: 0x3f8f54, roughness: 0.55 });
      for (let b = -1; b <= 1; b++) {
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 7.6, 7), bamMat);
        stalk.position.set(b * 0.42, 3.8, (b % 2) * 0.28);
        stalk.castShadow = true;
        g.add(stalk);
      }
      const canopy = new THREE.Mesh(
        new THREE.SphereGeometry(1.5, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0x265e39, roughness: 0.85 }),
      );
      canopy.scale.set(1.2, 0.7, 1.2);
      canopy.position.y = 7.2;
      g.add(canopy);
    }
  }

  return g;
}

function buildArchGantry(label: string, colorHex: number): THREE.Group {
  const g = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.6 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });

  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, 6.2, 0.45), postMat);
    post.position.set(s * 5.2, 3.1, 0);
    post.castShadow = true;
    g.add(post);

    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.8, 0.5), glowMat);
    strip.position.set(s * 4.92, 3.0, 0);
    g.add(strip);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = `#${colorHex.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#090d14';
  ctx.font = '800 32px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(10.8, 1.35, 0.35),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, emissive: new THREE.Color(colorHex), emissiveIntensity: 0.2 }),
  );
  banner.position.set(0, 5.85, 0);
  g.add(banner);
  return g;
}

export function ThreeRoadStage({
  route,
  theme,
  distanceM,
  speedKmh,
  powerW,
  cadenceRpm,
  ftpWatts,
  ghostDistanceM,
  ghostSpeedKmh,
  ghostWatts,
  ghostEnabled,
  ghostStyle,
  isDrafting,
  cameraMode,
  customModelUrl,
  isPaused,
}: ThreeRoadStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tagRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const propsRef = useRef({
    route,
    theme,
    distanceM,
    speedKmh,
    powerW,
    cadenceRpm,
    ftpWatts,
    ghostDistanceM,
    ghostSpeedKmh,
    ghostWatts,
    ghostEnabled,
    ghostStyle,
    isDrafting,
    cameraMode,
    customModelUrl,
    isPaused,
  });

  propsRef.current = {
    route,
    theme,
    distanceM,
    speedKmh,
    powerW,
    cadenceRpm,
    ftpWatts,
    ghostDistanceM,
    ghostSpeedKmh,
    ghostWatts,
    ghostEnabled,
    ghostStyle,
    isDrafting,
    cameraMode,
    customModelUrl,
    isPaused,
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglError('WebGL is unavailable in this browser.');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const visuals = THEME_VISUALS[theme];
    scene.fog = new THREE.FogExp2(visuals.fogColor, visuals.fogDensity);
    scene.add(createSkyDome(visuals));

    const camera = new THREE.PerspectiveCamera(
      58,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.2,
      460,
    );

    // Lighting rig (hemisphere + warm golden-hour sun tracking rider)
    const hemi = new THREE.HemisphereLight(visuals.hemiSky, visuals.hemiGround, 0.92);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(visuals.sunColor, 2.15);
    sun.position.set(18, 28, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 90;
    const d = 22;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0006;
    scene.add(sun);
    scene.add(sun.target);

    // Pre-allocated dynamic road ribbon (150 longitudinal slices, -16m .. +245m)
    const SLICE_COUNT = 150;
    const SLICE_START_M = -16;
    const SLICE_STEP_M = 1.75;
    const ROAD_HALF_W = 4.6;
    const TERRAIN_W = 42;

    const roadTex = createRoadTexture();
    const roadPositions = new Float32Array(SLICE_COUNT * 2 * 3);
    const roadUvs = new Float32Array(SLICE_COUNT * 2 * 2);
    const roadIndices: number[] = [];
    for (let i = 0; i < SLICE_COUNT - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const e = a + 3;
      roadIndices.push(a, c, b, b, c, e);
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

    // Flanking valley terrain ribbons (left & right shoulders)
    const terrainGeo = new THREE.BufferGeometry();
    const terrVerts = new Float32Array(SLICE_COUNT * 4 * 3);
    const terrIdx: number[] = [];
    for (let i = 0; i < SLICE_COUNT - 1; i++) {
      // Left bank (0..1)
      const l0 = i * 4;
      const l1 = l0 + 1;
      const l2 = l0 + 4;
      const l3 = l0 + 5;
      terrIdx.push(l0, l2, l1, l1, l2, l3);
      // Right bank (2..3)
      const r0 = i * 4 + 2;
      const r1 = r0 + 1;
      const r2 = r0 + 4;
      const r3 = r0 + 5;
      terrIdx.push(r0, r2, r1, r1, r2, r3);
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
    let waterPlane: THREE.Mesh | null = null;
    if (visuals.waterHex) {
      waterPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(520, 520),
        new THREE.MeshStandardMaterial({ color: visuals.waterHex, roughness: 0.18, metalness: 0.55 }),
      );
      waterPlane.rotation.x = -Math.PI / 2;
      waterPlane.position.y = -5.5;
      scene.add(waterPlane);
    }

    // Distant scenic mountain peaks ring (moves with world center to stay on horizon)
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

    // Pooled 3D roadside props (zero per-frame allocations)
    const PROP_SLOT_M = 8.5;
    const PROP_COUNT = 34;
    const propLeftPool: THREE.Group[] = [];
    const propRightPool: THREE.Group[] = [];
    for (let i = 0; i < PROP_COUNT; i++) {
      const pl = buildSceneryProp(theme, i);
      const pr = buildSceneryProp(theme, i + 7);
      propLeftPool.push(pl);
      propRightPool.push(pr);
      scene.add(pl, pr);
    }

    // Segment arches pool
    const archItems: Array<{ worldDist: number; mesh: THREE.Group }> = [];
    route.segments.forEach((seg) => {
      const startArch = buildArchGantry(
        `${seg.type === 'kom' ? 'KOM START' : 'SPRINT START'}`,
        seg.type === 'kom' ? 0xf59e0b : 0x10b981,
      );
      const endArch = buildArchGantry(
        `${seg.type === 'kom' ? 'KOM FINISH' : 'SPRINT FINISH'}`,
        0xf8fafc,
      );
      scene.add(startArch, endArch);
      archItems.push({ worldDist: seg.startM, mesh: startArch });
      archItems.push({ worldDist: seg.endM, mesh: endArch });
    });

    // 3D Slipstream drafting ribbons (floating translucent streaks between pacer & player)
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
    let playerRig: CyclistRig3D = createCyclistRig3D({
      role: 'player',
      jerseyColor: 0xf97316,
      accentColor: visuals.accentHex,
    });
    scene.add(playerRig.root);

    let ghostRig: CyclistRig3D = createCyclistRig3D({
      role: 'ghost',
      ghostStyle,
    });
    scene.add(ghostRig.root);

    const ambientRiders: Array<{
      rig: CyclistRig3D;
      distM: number;
      speedMps: number;
      laneX: number;
      crank: number;
      wheel: number;
    }> = [
      {
        rig: createCyclistRig3D({ role: 'ambient', jerseyColor: 0xec4899, accentColor: 0xf472b6 }),
        distM: distanceM + 48,
        speedMps: 8.1,
        laneX: -1.65,
        crank: 0.3,
        wheel: 0,
      },
      {
        rig: createCyclistRig3D({ role: 'ambient', jerseyColor: 0x10b981, accentColor: 0x6ee7b7 }),
        distM: distanceM + 92,
        speedMps: 9.2,
        laneX: -0.95,
        crank: 1.7,
        wheel: 0,
      },
    ];
    ambientRiders.forEach((a) => scene.add(a.rig.root));

    // Support hot-swapping custom .GLB model without rebuilding whole scene
    let activeCustomUrl: string | null = null;
    const maybeLoadCustomModel = (url: string | null) => {
      if (url === activeCustomUrl) return;
      activeCustomUrl = url;
      if (!url) {
        scene.remove(playerRig.root);
        playerRig.dispose();
        playerRig = createCyclistRig3D({
          role: 'player',
          jerseyColor: 0xf97316,
          accentColor: visuals.accentHex,
        });
        scene.add(playerRig.root);
        return;
      }
      loadCustomGlbRig(url, 'player')
        .then((loaded) => {
          if (activeCustomUrl !== url) {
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
        });
    };

    // Animation loop state
    let rafId = 0;
    let lastNow = performance.now();
    let elapsed = 0;
    let smoothDistM = propsRef.current.distanceM;
    let smoothGhostDistM = propsRef.current.ghostDistanceM;
    let playerCrank = 0;
    let playerWheel = 0;
    let ghostCrank = 0;
    let ghostWheel = 0;

    const camPos = new THREE.Vector3(1.35, 2.3, -4.8);
    const camLook = new THREE.Vector3(1.35, 1.1, 10);
    const targetCamPos = new THREE.Vector3();
    const targetCamLook = new THREE.Vector3();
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
      const ax = roadCurveX(aheadD, theme) - baseRoadX + laneOffsetX;
      const ay = sampleRouteAtDistance(route, aheadD).elevationM - baseRoadY;
      vAhead.set(ax, ay, relDist + 2.2);
      obj.lookAt(vAhead);
    };

    const animate = (now: number) => {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      elapsed += dt;

      const p = propsRef.current;
      maybeLoadCustomModel(p.customModelUrl);

      // 60fps dead-reckoning smoothing between 10Hz telemetry updates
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

      const riderMps = p.isPaused ? 0 : Math.max(0, p.speedKmh / 3.6);
      const ghostMps = p.isPaused ? 0 : Math.max(0, p.ghostSpeedKmh / 3.6);
      playerWheel += (riderMps / 0.34) * dt;
      if (p.cadenceRpm > 4 && !p.isPaused) {
        playerCrank += ((p.cadenceRpm / 60) * Math.PI * 2) * dt;
      }
      if (ghostMps > 0.25) {
        const gRpm = clamp(74 + ghostMps * 2.1, 68, 102);
        ghostCrank += ((gRpm / 60) * Math.PI * 2) * dt;
        ghostWheel += (ghostMps / 0.34) * dt;
      }

      const baseRoadX = roadCurveX(smoothDistM, theme);
      const playerSample = sampleRouteAtDistance(route, smoothDistM);
      const baseRoadY = playerSample.elevationM;
      const routeLen = Math.max(1, route.distanceM);

      // 1. Update road & terrain ribbon centered around rider (z = 0)
      for (let i = 0; i < SLICE_COUNT; i++) {
        const relZ = SLICE_START_M + i * SLICE_STEP_M;
        const wd = smoothDistM + relZ;
        const rx = roadCurveX(wd, theme) - baseRoadX;
        const ry = sampleRouteAtDistance(route, wd).elevationM - baseRoadY;
        const vTex = wd / 11;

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

        // Valley & cliff shoulders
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

      // 2. Reposition pooled roadside scenery props
      const firstSlot = Math.floor((smoothDistM - 16) / PROP_SLOT_M);
      for (let i = 0; i < PROP_COUNT; i++) {
        const slot = firstSlot + i;
        const wd = slot * PROP_SLOT_M;
        const relZ = wd - smoothDistM;
        const rx = roadCurveX(wd, theme) - baseRoadX;
        const ry = sampleRouteAtDistance(route, wd).elevationM - baseRoadY;
        const jitter = ((Math.abs(slot * 37) % 10) * 0.65);

        const pl = propLeftPool[i];
        pl.position.set(rx - ROAD_HALF_W - 3.2 - jitter, ry, relZ);
        const pr = propRightPool[i];
        pr.position.set(rx + ROAD_HALF_W + 3.2 + ((Math.abs(slot * 53) % 10) * 0.65), ry, relZ);
      }

      // 3. Position Sprint/KOM arches
      for (const item of archItems) {
        const wrappedRider = ((smoothDistM % routeLen) + routeLen) % routeLen;
        let delta = item.worldDist - wrappedRider;
        if (delta < -routeLen / 2) delta += routeLen;
        if (delta > routeLen / 2) delta -= routeLen;
        if (delta > -20 && delta < 230) {
          item.mesh.visible = true;
          const wd = smoothDistM + delta;
          const rx = roadCurveX(wd, theme) - baseRoadX;
          const ry = sampleRouteAtDistance(route, wd).elevationM - baseRoadY;
          item.mesh.position.set(rx, ry, delta);
          const ax = roadCurveX(wd + 2, theme) - baseRoadX;
          const ay = sampleRouteAtDistance(route, wd + 2).elevationM - baseRoadY;
          item.mesh.lookAt(ax, ay, delta + 2);
        } else {
          item.mesh.visible = false;
        }
      }

      // 4. Player rider update (hidden in 1st-person POV)
      const PLAYER_LANE_X = 1.25;
      const curveNow =
        (roadCurveX(smoothDistM + 3, theme) - roadCurveX(smoothDistM - 3, theme)) * 0.08;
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

      // 5. Ghost Pacer rider with smooth lateral passing offset (no bike clipping!)
      const wrappedRider = ((smoothDistM % routeLen) + routeLen) % routeLen;
      const wrappedGhost = ((smoothGhostDistM % routeLen) + routeLen) % routeLen;
      let ghostDelta = wrappedGhost - wrappedRider;
      if (ghostDelta < -routeLen / 2) ghostDelta += routeLen;
      if (ghostDelta > routeLen / 2) ghostDelta -= routeLen;

      const passOffset = Math.exp(-Math.pow(ghostDelta / 3.0, 2)) * -1.05;
      const ghostLaneX = PLAYER_LANE_X + passOffset;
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

      // 6. 3D Slipstream wake streaks while drafting
      slipstreamGroup.visible = p.isDrafting && ghostDelta > 1.2 && ghostDelta < 11;
      if (slipstreamGroup.visible) {
        slipStreaks.forEach((streak, idx) => {
          const prog = ((elapsed * 2.8 + idx / slipStreaks.length) % 1);
          const zPos = ghostDelta * (1 - prog);
          const wd = smoothDistM + zPos;
          const rx = roadCurveX(wd, theme) - baseRoadX + PLAYER_LANE_X + (idx % 2 === 0 ? -0.35 : 0.35);
          const ry = sampleRouteAtDistance(route, wd).elevationM - baseRoadY + 0.55 + (idx % 3) * 0.22;
          streak.position.set(rx, ry, zPos);
        });
      }

      // 7. Ambient peloton riders cruising route
      for (const amb of ambientRiders) {
        if (!p.isPaused) {
          amb.distM += amb.speedMps * dt;
          amb.wheel += (amb.speedMps / 0.34) * dt;
          amb.crank += ((82 / 60) * Math.PI * 2) * dt;
        }
        const wrAmb = ((amb.distM % routeLen) + routeLen) % routeLen;
        let dAmb = wrAmb - wrappedRider;
        if (dAmb < -routeLen / 2) dAmb += routeLen;
        if (dAmb > routeLen / 2) dAmb -= routeLen;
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

      // 8. Smooth spring-damped multi-camera (MyWhoosh / Zwift angles)
      const backWorldX = roadCurveX(smoothDistM - 4.6, theme) - baseRoadX;
      const backWorldY = sampleRouteAtDistance(route, smoothDistM - 4.6).elevationM - baseRoadY;
      const aheadWorldX = roadCurveX(smoothDistM + 10, theme) - baseRoadX;
      const aheadWorldY = sampleRouteAtDistance(route, smoothDistM + 10).elevationM - baseRoadY;

      if (p.cameraMode === 'chase') {
        targetCamPos.set(backWorldX + PLAYER_LANE_X, backWorldY + 2.25, -4.55);
        targetCamLook.set(aheadWorldX + PLAYER_LANE_X * 0.65, aheadWorldY + 1.15, 10);
      } else if (p.cameraMode === 'pov') {
        targetCamPos.set(PLAYER_LANE_X, 1.48, 0.28);
        targetCamLook.set(aheadWorldX + PLAYER_LANE_X * 0.5, aheadWorldY + 1.25, 14);
      } else if (p.cameraMode === 'side') {
        targetCamPos.set(PLAYER_LANE_X + 4.35, 1.75, 1.2);
        targetCamLook.set(PLAYER_LANE_X, 0.95, 0.2);
      } else {
        // drone
        targetCamPos.set(backWorldX + PLAYER_LANE_X - 6.8, backWorldY + 7.2, -9.5);
        targetCamLook.set(aheadWorldX * 0.5 + PLAYER_LANE_X * 0.5, 1.0, 4.5);
      }

      const damp = p.cameraMode === 'pov' ? 1 : Math.min(1, dt * 6.5);
      camPos.lerp(targetCamPos, damp);
      camLook.lerp(targetCamLook, damp);
      camera.position.copy(camPos);
      camera.lookAt(camLook);

      // Keep sun shadow frustum & sky horizon anchored near rider
      sun.position.set(PLAYER_LANE_X + 18, 28, 12);
      sun.target.position.set(PLAYER_LANE_X, 0, 8);
      mountainRing.position.set(0, 0, 0);

      renderer.render(scene, camera);

      // 9. Project crisp floating pacer tag over Ghost head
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
            tagEl.style.opacity = ghostDelta > 65 ? String(Math.max(0, 1 - (ghostDelta - 65) / 20)) : '1';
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

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      resizeObs?.disconnect();
      playerRig.dispose();
      ghostRig.dispose();
      ambientRiders.forEach((a) => a.rig.dispose());
      roadTex.dispose();
      roadGeo.dispose();
      terrainGeo.dispose();
      renderer.dispose();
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
      {webglError && <div className="yt-fallback-banner"><p>{webglError}</p></div>}
    </div>
  );
}
