import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type {
  CameraViewMode,
  GhostVisualStyle,
  GraphicsQuality,
  LodAggressiveness,
  RiderLoadout,
  RouteDefinition,
  ScenicTheme,
} from '../types/ride';
import { resolveLoadout } from '../data/garageCatalog';
import { clamp } from '../utils/math';
import { computeWheelAngularVelocityRadPerSec } from '../services/physicsEngine';
import {
  buildRouteCurveProfile,
  isClosedRouteLoop,
  resolveRouteDistance,
  sampleCanonicalElevation,
  sampleRouteAtDistance,
  sampleRouteCurveX,
} from '../services/routeEngine';
import {
  COASTAL_WATER_Y,
  GRAPHICS_QUALITY_PRESETS,
  LOD_DISTANCE_PRESETS,
  ROAD_PATTERN_TILES,
  ROAD_TILE_LENGTH_M,
  TERRAIN_COLS_PER_SIDE,
  TERRAIN_LAT_OFFSETS,
  THEME_VISUALS,
  WHEEL_OUTER_RADIUS_M,
  applyTerrainAntiTilingShader,
  buildArchGantry,
  buildBackgroundTreeProp,
  buildCoastalOceanMesh,
  buildMountainHorizon,
  buildRoadSurfaceDecal,
  buildRoadsideDelineator,
  buildSceneryProp,
  computeCameraWindowStartM,
  createCameraRigState,
  createConfiguredRenderer,
  createCyclistRig3D,
  createEzTreeTemplateCache,
  createGrassClumpGeometry,
  createRoadBumpTexture,
  createRoadTexture,
  createSkyDome,
  createStudioEnvironment,
  createVergeAccentGeometry,
  disposeEzTreeTemplateCache,
  disposeObject3D,
  evaluateRoadsideFloraVisibility,
  getRegionalAccentPalette,
  getRegionalGrassPalette,
  getTerrainDetailTexture,
  getThemeFloraDensityConfig,
  loadCustomGlbRig,
  loadEzTreeTemplateCache,
  sampleTerrainColor,
  sampleTerrainOffsetY,
  teardownRenderer,
  updateStageCamera,
  wrapPropWithLod,
  type CyclistRig3D,
  type EzTreeTemplateCache,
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
  graphicsQuality?: GraphicsQuality;
  lodAggressiveness?: LodAggressiveness;
  customModelUrl: string | null;
  loadout: RiderLoadout;
  isPaused: boolean;
  suspended?: boolean;
  onRegisterCapture?: (fn: (() => HTMLCanvasElement | null) | null) => void;
  onStageFrame?: (source: HTMLCanvasElement) => void;
}

const SLICE_COUNT = 152;
const SLICE_STEP_M = 1.75;
const TERRAIN_SLICE_COUNT = 78;
const TERRAIN_STEP_M = SLICE_STEP_M * 2;
const ROAD_HALF_W = 4.6;
const DELINEATOR_SLOT_M = 28;
const DELINEATOR_COUNT = 12;
const DECAL_SLOT_M = 75;
const DECAL_COUNT = 5;
const PLAYER_LANE_X = 1.25;

export function ThreeRoadStage(props: ThreeRoadStageProps) {
  const {
    route,
    theme,
    ghostStyle,
    ghostWatts,
    isDrafting,
    graphicsQuality = 'balanced',
    lodAggressiveness = 'average',
  } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tagRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const quality = GRAPHICS_QUALITY_PRESETS[graphicsQuality];
    const lodPreset = LOD_DISTANCE_PRESETS[lodAggressiveness];

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = createConfiguredRenderer({
        antialias: quality.antialias,
        shadowMapSize: quality.shadowMapSize,
        maxDpr: quality.maxDpr,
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
    sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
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

    // Pre-allocated dynamic road ribbon (-16m .. +245m) with 48 m macro pattern & bump relief
    const roadTex = createRoadTexture(theme);
    const roadBumpTex = createRoadBumpTexture(theme);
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
      new THREE.MeshStandardMaterial({
        map: roadTex,
        bumpMap: roadBumpTex,
        bumpScale: 0.018,
        roughness: 0.86,
        metalness: 0.04,
      }),
    );
    roadMesh.receiveShadow = true;
    roadMesh.frustumCulled = false;
    scene.add(roadMesh);

    // Sculpted multi-column FBM / ridged-noise roadside terrain with cached randomized anti-tiled biome splatting
    const terrainDetail = getTerrainDetailTexture(theme);
    const colsPerSide = TERRAIN_COLS_PER_SIDE;
    const vertsPerSlice = colsPerSide * 2;
    const terrainGeo = new THREE.BufferGeometry();
    const terrVerts = new Float32Array(TERRAIN_SLICE_COUNT * vertsPerSlice * 3);
    const terrUvs = new Float32Array(TERRAIN_SLICE_COUNT * vertsPerSlice * 2);
    const terrCols = new Float32Array(TERRAIN_SLICE_COUNT * vertsPerSlice * 3);
    const terrIdx: number[] = [];

    for (let s = 0; s < TERRAIN_SLICE_COUNT - 1; s++) {
      const rowA = s * vertsPerSlice;
      const rowB = (s + 1) * vertsPerSlice;
      for (let c = 0; c < colsPerSide - 1; c++) {
        // Left side (X decreases with c -> wind (a, a+1, b), (b, a+1, b+1) so normal faces +Y)
        const la = rowA + c;
        const lb = rowB + c;
        terrIdx.push(la, la + 1, lb, lb, la + 1, lb + 1);
        // Right side (X increases with c -> wind (a, b, a+1), (a+1, b, b+1) so normal faces +Y)
        const ra = rowA + colsPerSide + c;
        const rb = rowB + colsPerSide + c;
        terrIdx.push(ra, rb, ra + 1, ra + 1, rb, rb + 1);
      }
    }
    terrainGeo.setAttribute('position', new THREE.BufferAttribute(terrVerts, 3));
    terrainGeo.setAttribute('uv', new THREE.BufferAttribute(terrUvs, 2));
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(terrCols, 3));
    terrainGeo.setIndex(terrIdx);

    const terrainMat = quality.terrainAntiTile
      ? new THREE.MeshStandardMaterial({
          vertexColors: true,
          map: terrainDetail.map,
          bumpMap: terrainDetail.bumpMap,
          bumpScale: 0.38,
          roughnessMap: terrainDetail.roughnessMap,
          roughness: 1.0,
          metalness: 0.02,
        })
      : new THREE.MeshStandardMaterial({
          vertexColors: true,
          map: terrainDetail.map,
          roughness: 0.93,
          metalness: 0.02,
        });
    if (quality.terrainAntiTile) {
      applyTerrainAntiTilingShader(terrainMat, lodPreset.terrainShaderLod);
    }

    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.frustumCulled = false;
    scene.add(terrainMesh);
    const terrColorScratch = new THREE.Color();

    // Animated reflective Pacific Ocean for Coastal theme
    const coastalOcean = theme === 'coastal' ? buildCoastalOceanMesh() : null;
    if (coastalOcean) {
      scene.add(coastalOcean.mesh);
    }

    // Continuous 360° procedural mountain horizon sharing the theme's randomized rock detail texture
    const mountainHorizon = buildMountainHorizon(theme, terrainDetail);
    scene.add(mountainHorizon);

    // Theme-tuned density config matching Google Maps satellite vegetation patterns
    const floraCfg = getThemeFloraDensityConfig(theme);
    const minRouteEle =
      route.points.length > 0
        ? Math.min(...route.points.map((pt) => pt.elevationM))
        : 0;
    const maxRouteEle =
      route.points.length > 0
        ? Math.max(...route.points.map((pt) => pt.elevationM))
        : 100;
    const routeEleSpan = Math.max(10, maxRouteEle - minRouteEle);

    const propCount = Math.max(20, Math.round(floraCfg.propCount * quality.floraScale));
    const bgCount = Math.max(12, Math.round(floraCfg.bgCount * quality.floraScale));
    const grassCount = Math.max(120, Math.round(floraCfg.grassCount * quality.floraScale));
    const accentCount = Math.max(36, Math.round(floraCfg.accentCount * quality.floraScale));

    const setMeshShadowFlags = (obj: THREE.Object3D, cast: boolean, receive: boolean) => {
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = cast;
          child.receiveShadow = receive;
        }
      });
    };

    // World-slot-locked anchored containers so flora/props only update on slot advance
    const propGroup = new THREE.Group();
    const bgTreeGroup = new THREE.Group();
    const delinGroup = new THREE.Group();
    const decalGroup = new THREE.Group();
    scene.add(propGroup, bgTreeGroup, delinGroup, decalGroup);

    let ezTreeCache: EzTreeTemplateCache = createEzTreeTemplateCache(theme);
    const propLeftPool: THREE.LOD[] = [];
    const propRightPool: THREE.LOD[] = [];
    for (let i = 0; i < propCount; i++) {
      const plHigh = buildSceneryProp(theme, i, 'left', ezTreeCache);
      const prHigh = buildSceneryProp(theme, i + 101, 'right', ezTreeCache);
      if (!quality.treeShadows) {
        setMeshShadowFlags(plHigh, false, false);
        setMeshShadowFlags(prHigh, false, false);
      }
      const pl = wrapPropWithLod(plHigh, {
        nearDistM: lodPreset.lodNearM,
        farDistM: lodPreset.lodFarM,
      });
      const pr = wrapPropWithLod(prHigh, {
        nearDistM: lodPreset.lodNearM,
        farDistM: lodPreset.lodFarM,
      });
      propLeftPool.push(pl);
      propRightPool.push(pr);
      propGroup.add(pl, pr);
    }

    const bgLeftPool: THREE.LOD[] = [];
    const bgRightPool: THREE.LOD[] = [];
    const bgNearM = lodPreset.lodNearM * 0.85;
    const bgFarM = lodPreset.lodFarM * 0.9;
    for (let i = 0; i < bgCount; i++) {
      const brHigh = buildBackgroundTreeProp(theme, i + 307, 'right', ezTreeCache);
      const blHigh = buildBackgroundTreeProp(theme, i + 211, 'left', ezTreeCache);
      setMeshShadowFlags(brHigh, false, false);
      setMeshShadowFlags(blHigh, false, false);
      const br = wrapPropWithLod(brHigh, { nearDistM: bgNearM, farDistM: bgFarM });
      const bl = wrapPropWithLod(blHigh, { nearDistM: bgNearM, farDistM: bgFarM });
      bgRightPool.push(br);
      bgLeftPool.push(bl);
      bgTreeGroup.add(br, bl);
    }

    // World-slot-locked instanced roadside grasses & accents with GPU wind + distance fade/cull
    const floraWindUniform = { value: 0 };
    const applyFloraWindShader = (
      mat: THREE.MeshStandardMaterial,
      cacheKey: string,
      fadeStartM: number,
      fadeEndM: number,
    ) => {
      mat.customProgramCacheKey = () => `${cacheKey}-${fadeStartM}-${fadeEndM}`;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = floraWindUniform;
        shader.uniforms.uFadeStart = { value: fadeStartM };
        shader.uniforms.uFadeEnd = { value: fadeEndM };
        shader.vertexShader =
          `uniform float uWindTime;\nuniform float uFadeStart;\nuniform float uFadeEnd;\n${shader.vertexShader}`.replace(
            '#include <begin_vertex>',
            `vec3 transformed = vec3( position );
#ifdef USE_INSTANCING
  vec4 instViewPos = modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
  float instCamDist = length( instViewPos.xyz );
  float distScale = 1.0 - smoothstep( uFadeStart, uFadeEnd, instCamDist );
  float windPhase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.29;
  float tipMask = clamp( position.y * 1.4, 0.0, 1.0 );
  transformed.x += sin( uWindTime * 2.1 + windPhase ) * 0.075 * tipMask;
  transformed *= distScale;
#endif`,
          );
      };
    };

    const grassGeo = createGrassClumpGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    applyFloraWindShader(
      grassMat,
      'velovista-flora-wind-lod-v2',
      lodPreset.grassFadeStartM,
      lodPreset.grassFadeEndM,
    );
    const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
    grassMesh.frustumCulled = false;
    grassMesh.receiveShadow = quality.grassReceiveShadow;
    const grassPalette = getRegionalGrassPalette(theme);
    const tmpColor = new THREE.Color();
    for (let i = 0; i < grassCount; i++) {
      tmpColor.setHex(grassPalette[i % grassPalette.length]);
      grassMesh.setColorAt(i, tmpColor);
    }
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    scene.add(grassMesh);

    const accentGeo = createVergeAccentGeometry(theme);
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.82,
      side: THREE.DoubleSide,
    });
    applyFloraWindShader(
      accentMat,
      'velovista-accent-wind-lod-v2',
      lodPreset.grassFadeStartM + 12,
      lodPreset.grassFadeEndM + 18,
    );
    const accentMesh = new THREE.InstancedMesh(accentGeo, accentMat, accentCount);
    accentMesh.frustumCulled = false;
    const accentPalette = getRegionalAccentPalette(theme);
    for (let i = 0; i < accentCount; i++) {
      tmpColor.setHex(accentPalette[i % accentPalette.length]);
      accentMesh.setColorAt(i, tmpColor);
    }
    if (accentMesh.instanceColor) accentMesh.instanceColor.needsUpdate = true;
    scene.add(accentMesh);

    const floraDummy = new THREE.Object3D();

    // World-slot-locked roadside delineator posts & road surface decals
    const delinLeftPool: THREE.Group[] = [];
    const delinRightPool: THREE.Group[] = [];
    for (let i = 0; i < DELINEATOR_COUNT; i++) {
      const dl = buildRoadsideDelineator(theme);
      const dr = buildRoadsideDelineator(theme);
      delinLeftPool.push(dl);
      delinRightPool.push(dr);
      delinGroup.add(dl, dr);
    }

    const decalVariants: ReadonlyArray<'chevrons' | 'patch' | 'km-bar'> = [
      'chevrons',
      'patch',
      'km-bar',
    ];
    const decalPool: Array<{ mesh: THREE.Mesh; variant: 'chevrons' | 'patch' | 'km-bar' }> = [];
    for (let i = 0; i < DECAL_COUNT; i++) {
      const variant = decalVariants[i % decalVariants.length];
      const mesh = buildRoadSurfaceDecal(variant, theme);
      decalPool.push({ mesh, variant });
      decalGroup.add(mesh);
    }

    // Slot-lock anchors invalidated on jumps, U-turn flips, or ez-tree upgrades
    let lastRoadSlot = Number.NaN;
    let roadAnchorX = 0;
    let roadAnchorY = 0;
    let roadAnchorZ = 0;
    let lastTerrSlot = Number.NaN;
    let terrAnchorX = 0;
    let terrAnchorY = 0;
    let terrAnchorZ = 0;
    let lastPropSlot = Number.NaN;
    let propAnchorX = 0;
    let propAnchorY = 0;
    let propAnchorZ = 0;
    let lastBgSlot = Number.NaN;
    let bgAnchorX = 0;
    let bgAnchorY = 0;
    let bgAnchorZ = 0;
    let lastGrassSlot = Number.NaN;
    let grassAnchorX = 0;
    let grassAnchorY = 0;
    let grassAnchorZ = 0;
    let lastAccentSlot = Number.NaN;
    let accentAnchorX = 0;
    let accentAnchorY = 0;
    let accentAnchorZ = 0;
    let lastDelinSlot = Number.NaN;
    let delinAnchorX = 0;
    let delinAnchorY = 0;
    let delinAnchorZ = 0;
    let lastDecalSlot = Number.NaN;
    let decalAnchorX = 0;
    let decalAnchorY = 0;
    let decalAnchorZ = 0;

    const invalidateAllRibbonSlots = () => {
      lastRoadSlot = Number.NaN;
      lastTerrSlot = Number.NaN;
      lastPropSlot = Number.NaN;
      lastBgSlot = Number.NaN;
      lastGrassSlot = Number.NaN;
      lastAccentSlot = Number.NaN;
      lastDelinSlot = Number.NaN;
      lastDecalSlot = Number.NaN;
    };

    if (quality.useEzTrees) {
      void loadEzTreeTemplateCache(theme).then((loadedCache) => {
        if (disposed || loadedCache.templates.size === 0) {
          disposeEzTreeTemplateCache(loadedCache);
          return;
        }
        ezTreeCache = loadedCache;

        const upgradePool = (
          pool: THREE.LOD[],
          parentGroup: THREE.Group,
          seedOffset: number,
          side: 'left' | 'right',
          isBackground: boolean,
        ) => {
          const nearDistM = isBackground ? bgNearM : lodPreset.lodNearM;
          const farDistM = isBackground ? bgFarM : lodPreset.lodFarM;
          for (let i = 0; i < pool.length; i++) {
            const oldLod = pool[i];
            const highDetail = isBackground
              ? buildBackgroundTreeProp(theme, i + seedOffset, side, ezTreeCache)
              : buildSceneryProp(theme, i + seedOffset, side, ezTreeCache);
            if (!highDetail.userData.isEzTree) {
              disposeObject3D(highDetail);
              continue;
            }
            if (isBackground || !quality.treeShadows) {
              setMeshShadowFlags(highDetail, false, false);
            }
            const midFallback = isBackground
              ? buildBackgroundTreeProp(theme, i + seedOffset, side, undefined)
              : buildSceneryProp(theme, i + seedOffset, side, undefined);
            const nextLod = wrapPropWithLod(highDetail, {
              nearDistM,
              farDistM,
              midFallback,
            });
            nextLod.position.copy(oldLod.position);
            nextLod.rotation.copy(oldLod.rotation);
            nextLod.visible = oldLod.visible;
            parentGroup.remove(oldLod);
            disposeObject3D(oldLod);
            parentGroup.add(nextLod);
            pool[i] = nextLod;
          }
        };

        upgradePool(propLeftPool, propGroup, 0, 'left', false);
        upgradePool(propRightPool, propGroup, 101, 'right', false);
        upgradePool(bgLeftPool, bgTreeGroup, 211, 'left', true);
        upgradePool(bgRightPool, bgTreeGroup, 307, 'right', true);
        invalidateAllRibbonSlots();
      });
    }

    // Segment start/finish arch gantries + open-road U-turn turnaround arches
    const isOpenRoute = !isClosedRouteLoop(route);
    const curveProfile = buildRouteCurveProfile(route, theme);
    const archItems: Array<{ worldDist: number; mesh: THREE.Group }> = [];
    if (isOpenRoute) {
      const startTurnArch = buildArchGantry('START · U-TURN', 0x10b981);
      const finishTurnArch = buildArchGantry('FINISH · U-TURN', 0x38bdf8);
      scene.add(startTurnArch, finishTurnArch);
      archItems.push({ worldDist: 0, mesh: startTurnArch });
      archItems.push({ worldDist: Math.max(1, route.distanceM), mesh: finishTurnArch });
    }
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
    let ghostShadowOn = quality.otherRiderShadows;
    if (!ghostShadowOn) {
      setMeshShadowFlags(ghostRig.root, false, false);
    }
    scene.add(ghostRig.root);

    const ambientConfigs = [
      { jerseyColor: 0xec4899, accentColor: 0xf472b6, offsetM: 48, speedMps: 8.1, laneX: -1.65, crank: 0.3 },
      { jerseyColor: 0x10b981, accentColor: 0x6ee7b7, offsetM: 92, speedMps: 9.2, laneX: -0.95, crank: 1.7 },
    ].slice(0, quality.ambientRiderCount);
    const ambientRiders = ambientConfigs.map((cfg) => {
      const rig = createCyclistRig3D({
        role: 'ambient',
        jerseyColor: cfg.jerseyColor,
        accentColor: cfg.accentColor,
      });
      const shadowOn = quality.otherRiderShadows;
      if (!shadowOn) {
        setMeshShadowFlags(rig.root, false, false);
      }
      return {
        rig,
        distM: propsRef.current.distanceM + cfg.offsetM,
        speedMps: cfg.speedMps,
        laneX: cfg.laneX,
        crank: cfg.crank,
        wheel: 0,
        shadowOn,
        pendingDt: 0,
      };
    });
    ambientRiders.forEach((a) => scene.add(a.rig.root));
    let frameCount = 0;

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

    // Out-and-back visual leg & 180° U-turn animation state
    const UTURN_DURATION_SEC = 2.4;
    const routeLen = Math.max(1, route.distanceM);
    let visualLeg = isOpenRoute ? Math.floor(Math.max(0, smoothDistM) / routeLen) : 0;
    let uTurnRemainingSec = 0;
    let uTurnFlipped = false;
    let pendingTargetLeg = visualLeg;

    const cameraState = createCameraRigState();
    const vAhead = new THREE.Vector3();
    const vHeadWorld = new THREE.Vector3();
    const vCamDir = new THREE.Vector3();

    const roadSpanM = (SLICE_COUNT - 1) * SLICE_STEP_M;
    const terrSpanM = (TERRAIN_SLICE_COUNT - 1) * TERRAIN_STEP_M;
    const propSpanM = propCount * floraCfg.propSlotM;
    const bgSpanM = bgCount * floraCfg.bgSlotM;
    const grassSpanM = grassCount * floraCfg.grassSlotM;
    const accentSpanM = accentCount * floraCfg.accentSlotM;
    const delinSpanM = DELINEATOR_COUNT * DELINEATOR_SLOT_M;
    const decalSpanM = DECAL_COUNT * DECAL_SLOT_M;

    const resize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.maxDpr));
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
      legWorldDist: number,
      baseRoadX: number,
      baseRoadY: number,
      laneOffsetX: number,
      getSignedRoadX: (ld: number) => number,
      getRoadY: (ld: number) => number,
    ) => {
      const rx = getSignedRoadX(legWorldDist) - baseRoadX;
      const ry = getRoadY(legWorldDist) - baseRoadY;
      obj.position.set(rx + laneOffsetX, ry, relDist);

      const aheadD = legWorldDist + 2.2;
      vAhead.set(
        getSignedRoadX(aheadD) - baseRoadX + laneOffsetX,
        getRoadY(aheadD) - baseRoadY,
        relDist + 2.2,
      );
      obj.lookAt(vAhead);
    };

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
      frameCount += 1;
      floraWindUniform.value = elapsed;
      maybeSwapPlayerRig(p.customModelUrl, p.loadout);

      // Dead-reckoning smoothing between 10Hz telemetry ticks
      if (Math.abs(p.distanceM - smoothDistM) > 25) {
        smoothDistM = p.distanceM;
        visualLeg = isOpenRoute ? Math.floor(Math.max(0, smoothDistM) / routeLen) : 0;
        uTurnRemainingSec = 0;
        uTurnFlipped = false;
        pendingTargetLeg = visualLeg;
        invalidateAllRibbonSlots();
      } else {
        if (!p.isPaused) smoothDistM += (p.speedKmh / 3.6) * dt;
        smoothDistM += (p.distanceM - smoothDistM) * Math.min(1, dt * 8);
      }
      if (Math.abs(p.ghostDistanceM - smoothGhostDistM) > 25) smoothGhostDistM = p.ghostDistanceM;
      else {
        if (!p.isPaused) smoothGhostDistM += (p.ghostSpeedKmh / 3.6) * dt;
        smoothGhostDistM += (p.ghostDistanceM - smoothGhostDistM) * Math.min(1, dt * 8);
      }

      // Detect Finish/Start turnaround on open real-world roads & run smooth 180° U-turn
      const currentLeg = isOpenRoute ? Math.floor(Math.max(0, smoothDistM) / routeLen) : 0;
      if (isOpenRoute && currentLeg !== visualLeg && uTurnRemainingSec <= 0) {
        pendingTargetLeg = currentLeg;
        uTurnRemainingSec = UTURN_DURATION_SEC;
        uTurnFlipped = false;
      }
      let uTurnActive = false;
      let uTurnT = 0;
      if (uTurnRemainingSec > 0) {
        uTurnActive = true;
        if (!p.isPaused) {
          uTurnRemainingSec = Math.max(0, uTurnRemainingSec - dt);
        }
        uTurnT = 1 - uTurnRemainingSec / UTURN_DURATION_SEC;
        if (uTurnT >= 0.5 && !uTurnFlipped) {
          visualLeg = pendingTargetLeg;
          uTurnFlipped = true;
          invalidateAllRibbonSlots();
        }
      }

      const visualReversing = isOpenRoute && visualLeg % 2 === 1;
      const dirSign = visualReversing ? -1 : 1;
      const legDistM = isOpenRoute ? smoothDistM - visualLeg * routeLen : smoothDistM;
      const toCanonS = (ld: number) => (isOpenRoute ? (visualReversing ? routeLen - ld : ld) : ld);
      const getSignedRoadX = (ld: number) =>
        dirSign * sampleRouteCurveX(curveProfile, toCanonS(ld), theme);
      const getRoadY = (ld: number) =>
        isOpenRoute
          ? sampleCanonicalElevation(route, toCanonS(ld))
          : sampleRouteAtDistance(route, ld).elevationM;
      const toCanonSide = (isNegX: boolean): 'left' | 'right' =>
        visualReversing ? (isNegX ? 'right' : 'left') : isNegX ? 'left' : 'right';
      const toCanonWorldX = (worldX: number) => (visualReversing ? -worldX : worldX);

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

      const baseRoadX = getSignedRoadX(legDistM);
      const playerSample = sampleRouteAtDistance(route, smoothDistM);
      const baseRoadY = getRoadY(legDistM);

      // Update camera BEFORE slicing ribbons/flora so world window follows camera view (fixes side-camera rear cutoff)
      const uTurnArc = uTurnActive ? Math.sin(uTurnT * Math.PI) : 0;
      const playerLaneX = uTurnActive ? PLAYER_LANE_X - uTurnArc * 3.1 : PLAYER_LANE_X;
      updateStageCamera(camera, cameraState, {
        cameraMode: p.cameraMode,
        dt,
        playerLaneX,
        backWorldX: getSignedRoadX(legDistM - 4.6) - baseRoadX,
        backWorldY: getRoadY(legDistM - 4.6) - baseRoadY,
        aheadWorldX: getSignedRoadX(legDistM + 10) - baseRoadX,
        aheadWorldY: getRoadY(legDistM + 10) - baseRoadY,
      });
      if (uTurnActive) {
        camera.position.x += uTurnArc * 4.2;
        camera.position.y += uTurnArc * 1.9;
        camera.lookAt(playerLaneX, 1.0, 1.2 * (1 - uTurnArc));
      }
      camera.getWorldDirection(vCamDir);
      const roadWindowStartM = computeCameraWindowStartM(camera.position.z, vCamDir.z, roadSpanM);
      const terrWindowStartM = computeCameraWindowStartM(camera.position.z, vCamDir.z, terrSpanM);
      const propWindowStartM = computeCameraWindowStartM(camera.position.z, vCamDir.z, propSpanM);
      const bgWindowStartM = computeCameraWindowStartM(camera.position.z, vCamDir.z, bgSpanM);
      const grassWindowStartM = computeCameraWindowStartM(camera.position.z, vCamDir.z, grassSpanM);
      const accentWindowStartM = computeCameraWindowStartM(camera.position.z, vCamDir.z, accentSpanM);
      const delinWindowStartM = computeCameraWindowStartM(camera.position.z, vCamDir.z, delinSpanM);
      const decalWindowStartM = computeCameraWindowStartM(camera.position.z, vCamDir.z, decalSpanM);
      const visMinZ = roadWindowStartM - 10;
      const visMaxZ = roadWindowStartM + roadSpanM - 8;

      // 1. Update world-slot-locked road ribbon (rebuild only on slot advance)
      const firstRoadSlot = Math.floor((legDistM + roadWindowStartM) / SLICE_STEP_M);
      if (firstRoadSlot !== lastRoadSlot) {
        lastRoadSlot = firstRoadSlot;
        roadAnchorX = baseRoadX;
        roadAnchorY = baseRoadY;
        roadAnchorZ = legDistM;
        for (let i = 0; i < SLICE_COUNT; i++) {
          const wd = (firstRoadSlot + i) * SLICE_STEP_M;
          const relZ = wd - roadAnchorZ;
          const rx = getSignedRoadX(wd) - roadAnchorX;
          const ry = getRoadY(wd) - roadAnchorY;
          const vTex = toCanonS(wd) / (ROAD_TILE_LENGTH_M * ROAD_PATTERN_TILES);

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
        }
        roadGeo.attributes.position.needsUpdate = true;
        roadGeo.attributes.uv.needsUpdate = true;
        roadGeo.computeVertexNormals();
      }
      roadMesh.position.set(
        roadAnchorX - baseRoadX,
        roadAnchorY - baseRoadY,
        roadAnchorZ - legDistM,
      );

      // 1b. Update world-slot-locked FBM/ridged terrain ribbon + randomized slope/altitude color splats
      const firstTerrSlot = Math.floor((legDistM + terrWindowStartM) / TERRAIN_STEP_M);
      if (firstTerrSlot !== lastTerrSlot) {
        lastTerrSlot = firstTerrSlot;
        terrAnchorX = baseRoadX;
        terrAnchorY = baseRoadY;
        terrAnchorZ = legDistM;
        for (let s = 0; s < TERRAIN_SLICE_COUNT; s++) {
          const wd = (firstTerrSlot + s) * TERRAIN_STEP_M;
          const canonS = toCanonS(wd);
          const relZ = wd - terrAnchorZ;
          const worldRoadX = getSignedRoadX(wd);
          const rx = worldRoadX - terrAnchorX;
          const ry = getRoadY(wd) - terrAnchorY;
          const rowBase = s * vertsPerSlice;

          for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
            const isLeft = sideIdx === 0;
            const canonSide = toCanonSide(isLeft);
            const colBase = rowBase + sideIdx * colsPerSide;
            let prevOffY = 0;
            let prevLat: number = TERRAIN_LAT_OFFSETS[0];

            for (let c = 0; c < colsPerSide; c++) {
              const lat = TERRAIN_LAT_OFFSETS[c];
              const worldX = isLeft
                ? worldRoadX - ROAD_HALF_W - lat
                : worldRoadX + ROAD_HALF_W + lat;
              const canonWorldX = toCanonWorldX(worldX);
              const localX = isLeft ? rx - ROAD_HALF_W - lat : rx + ROAD_HALF_W + lat;
              const offY = sampleTerrainOffsetY(canonWorldX, canonS, lat, canonSide, theme);
              const dLat = Math.max(0.25, Math.abs(lat - prevLat));
              const slope = c === 0 ? 0 : Math.abs((offY - prevOffY) / dLat);
              prevOffY = offY;
              prevLat = lat;

              const vIdx = (colBase + c) * 3;
              terrVerts[vIdx] = localX;
              terrVerts[vIdx + 1] = ry + offY;
              terrVerts[vIdx + 2] = relZ;

              const uvIdx = (colBase + c) * 2;
              terrUvs[uvIdx] = canonWorldX / 18;
              terrUvs[uvIdx + 1] = canonS / 18;

              sampleTerrainColor(offY, slope, lat, canonWorldX, canonS, theme, terrColorScratch);
              terrCols[vIdx] = terrColorScratch.r;
              terrCols[vIdx + 1] = terrColorScratch.g;
              terrCols[vIdx + 2] = terrColorScratch.b;
            }
          }
        }
        terrainGeo.attributes.position.needsUpdate = true;
        terrainGeo.attributes.uv.needsUpdate = true;
        terrainGeo.attributes.color.needsUpdate = true;
        terrainGeo.computeVertexNormals();
      }
      terrainMesh.position.set(
        terrAnchorX - baseRoadX,
        terrAnchorY - baseRoadY,
        terrAnchorZ - legDistM,
      );

      // 2. World-slot-locked roadside scenery props (rebuild only on slot advance)
      const firstPropSlot = Math.floor((legDistM + propWindowStartM) / floraCfg.propSlotM);
      if (firstPropSlot !== lastPropSlot) {
        lastPropSlot = firstPropSlot;
        propAnchorX = baseRoadX;
        propAnchorY = baseRoadY;
        propAnchorZ = legDistM;
        for (let i = 0; i < propCount; i++) {
          const slot = firstPropSlot + i;
          const poolIdx = ((slot % propCount) + propCount) % propCount;
          const wd = slot * floraCfg.propSlotM;
          const canonS = toCanonS(wd);
          const relZ = wd - propAnchorZ;
          const worldRoadX = getSignedRoadX(wd);
          const rx = worldRoadX - propAnchorX;
          const eleHere = getRoadY(wd);
          const ry = eleHere - propAnchorY;
          const elevNorm = clamp((eleHere - minRouteEle) / routeEleSpan, 0, 1);
          const jitterL = Math.abs(slot * 37) % 10;
          const jitterR = Math.abs(slot * 53) % 10;

          const pl = propLeftPool[poolIdx];
          const pr = propRightPool[poolIdx];
          const canonSideL = toCanonSide(true);
          const canonSideR = toCanonSide(false);
          let latL = pl.userData.isLowFlora ? 2.0 + jitterL * 0.48 : 3.2 + jitterL * 0.72;
          if (theme === 'coastal' && canonSideL === 'left') {
            latL = Math.min(latL, 5.8);
          }
          let latR = pr.userData.isLowFlora ? 2.0 + jitterR * 0.48 : 3.2 + jitterR * 0.72;
          if (theme === 'coastal' && canonSideR === 'left') {
            latR = Math.min(latR, 5.8);
          }

          const worldXL = toCanonWorldX(worldRoadX - ROAD_HALF_W - latL);
          const worldXR = toCanonWorldX(worldRoadX + ROAD_HALF_W + latR);
          const offYL = sampleTerrainOffsetY(worldXL, canonS, latL, canonSideL, theme);
          const offYR = sampleTerrainOffsetY(worldXR, canonS, latR, canonSideR, theme);

          const showL =
            evaluateRoadsideFloraVisibility({
              theme,
              worldDistM: canonS,
              side: canonSideL,
              isLowFlora: Boolean(pl.userData.isLowFlora),
              species: String(pl.userData.species ?? ''),
              layer: 'foreground',
              elevNorm,
              slot,
            }) && !(theme === 'coastal' && canonSideL === 'left' && offYL < COASTAL_WATER_Y + 5.0);
          pl.visible = showL;
          pl.position.set(rx - ROAD_HALF_W - latL, ry + offYL - 0.14, relZ);
          if (pl.userData.species === 'monterey-cypress') {
            pl.rotation.y = (((Math.abs(slot * 137) % 51) - 25) * Math.PI) / 180;
          } else {
            pl.rotation.y = (Math.abs(slot * 137) % 360) * (Math.PI / 180);
          }

          const showR =
            evaluateRoadsideFloraVisibility({
              theme,
              worldDistM: canonS,
              side: canonSideR,
              isLowFlora: Boolean(pr.userData.isLowFlora),
              species: String(pr.userData.species ?? ''),
              layer: 'foreground',
              elevNorm,
              slot,
            }) && !(theme === 'coastal' && canonSideR === 'left' && offYR < COASTAL_WATER_Y + 5.0);
          pr.visible = showR;
          pr.position.set(rx + ROAD_HALF_W + latR, ry + offYR - 0.14, relZ);
          if (pr.userData.species === 'monterey-cypress') {
            pr.rotation.y = (((Math.abs(slot * 251) % 51) - 25) * Math.PI) / 180;
          } else {
            pr.rotation.y = (Math.abs(slot * 251) % 360) * (Math.PI / 180);
          }
        }
      }
      propGroup.position.set(
        propAnchorX - baseRoadX,
        propAnchorY - baseRoadY,
        propAnchorZ - legDistM,
      );

      // 2.5. World-slot-locked background hillside canopy row (zero shadow-pass cost)
      const firstBgSlot = Math.floor((legDistM + bgWindowStartM) / floraCfg.bgSlotM);
      if (firstBgSlot !== lastBgSlot) {
        lastBgSlot = firstBgSlot;
        bgAnchorX = baseRoadX;
        bgAnchorY = baseRoadY;
        bgAnchorZ = legDistM;
        for (let i = 0; i < bgCount; i++) {
          const slot = firstBgSlot + i;
          const poolIdx = ((slot % bgCount) + bgCount) % bgCount;
          const wd = slot * floraCfg.bgSlotM;
          const canonS = toCanonS(wd);
          const relZ = wd - bgAnchorZ;
          const worldRoadX = getSignedRoadX(wd);
          const rx = worldRoadX - bgAnchorX;
          const eleHere = getRoadY(wd);
          const ry = eleHere - bgAnchorY;
          const elevNorm = clamp((eleHere - minRouteEle) / routeEleSpan, 0, 1);
          const jitterL = Math.abs(slot * 41) % 10;
          const jitterR = Math.abs(slot * 67) % 10;

          const canonSideL = toCanonSide(true);
          const canonSideR = toCanonSide(false);

          const br = bgRightPool[poolIdx];
          const latR = theme === 'kyoto' ? 6.5 + jitterR * 0.9 : 9.5 + jitterR * 1.5;
          const offYR = sampleTerrainOffsetY(
            toCanonWorldX(worldRoadX + ROAD_HALF_W + latR),
            canonS,
            latR,
            canonSideR,
            theme,
          );
          br.visible = evaluateRoadsideFloraVisibility({
            theme,
            worldDistM: canonS,
            side: canonSideR,
            isLowFlora: false,
            species: String(br.userData.species ?? ''),
            layer: 'background',
            elevNorm,
            slot: slot + 401,
          });
          br.position.set(rx + ROAD_HALF_W + latR, ry + offYR - 0.18, relZ);
          br.rotation.y = (Math.abs(slot * 179) % 360) * (Math.PI / 180);

          const bl = bgLeftPool[poolIdx];
          const latL = theme === 'kyoto' ? 6.5 + jitterL * 0.9 : 9.5 + jitterL * 1.5;
          const offYL = sampleTerrainOffsetY(
            toCanonWorldX(worldRoadX - ROAD_HALF_W - latL),
            canonS,
            latL,
            canonSideL,
            theme,
          );
          bl.visible = evaluateRoadsideFloraVisibility({
            theme,
            worldDistM: canonS,
            side: canonSideL,
            isLowFlora: false,
            species: String(bl.userData.species ?? ''),
            layer: 'background',
            elevNorm,
            slot: slot + 211,
          });
          bl.position.set(rx - ROAD_HALF_W - latL, ry + offYL - 0.18, relZ);
          bl.rotation.y = (Math.abs(slot * 293) % 360) * (Math.PI / 180);
        }
      }
      bgTreeGroup.position.set(
        bgAnchorX - baseRoadX,
        bgAnchorY - baseRoadY,
        bgAnchorZ - legDistM,
      );

      // 2a. World-slot-locked instanced grass tufts & accents (wind animated on GPU)
      const firstGrassSlot = Math.floor((legDistM + grassWindowStartM) / floraCfg.grassSlotM);
      if (firstGrassSlot !== lastGrassSlot) {
        lastGrassSlot = firstGrassSlot;
        grassAnchorX = baseRoadX;
        grassAnchorY = baseRoadY;
        grassAnchorZ = legDistM;
        for (let i = 0; i < grassCount; i++) {
          const slot = firstGrassSlot + i;
          const idx = ((slot % grassCount) + grassCount) % grassCount;
          const wd = slot * floraCfg.grassSlotM;
          const canonS = toCanonS(wd);
          const relZ = wd - grassAnchorZ;
          const worldRoadX = getSignedRoadX(wd);
          const rx = worldRoadX - grassAnchorX;
          const ry = getRoadY(wd) - grassAnchorY;
          const isLeft = (slot & 1) === 0;
          const canonSide = toCanonSide(isLeft);
          const h1 = Math.abs(Math.sin(slot * 12.9898) * 43758.5453) % 1;
          const h2 = Math.abs(Math.sin(slot * 78.233) * 19341.123) % 1;
          const isShoulderBand = h1 < 0.62;
          let lat = isShoulderBand ? 0.35 + h2 * 1.85 : 2.2 + h2 * 5.6;
          if (theme === 'coastal' && canonSide === 'left') {
            lat = Math.min(lat, 5.2);
          }
          const worldX = toCanonWorldX(
            isLeft ? worldRoadX - ROAD_HALF_W - lat : worldRoadX + ROAD_HALF_W + lat,
          );
          const offY = sampleTerrainOffsetY(worldX, canonS, lat, canonSide, theme);
          const scale =
            theme === 'coastal' && canonSide === 'left' && offY < -6.5
              ? 0
              : isShoulderBand
                ? 0.78 + h1 * 0.55
                : 1.15 + (h1 - 0.62) * 2.1;

          floraDummy.position.set(
            rx + (isLeft ? -(ROAD_HALF_W + lat) : ROAD_HALF_W + lat),
            ry + offY - 0.04,
            relZ,
          );
          floraDummy.rotation.set(0, h2 * Math.PI * 2, 0);
          floraDummy.scale.set(scale, scale * (0.85 + h2 * 0.45), scale);
          floraDummy.updateMatrix();
          grassMesh.setMatrixAt(idx, floraDummy.matrix);
        }
        grassMesh.instanceMatrix.needsUpdate = true;
      }
      grassMesh.position.set(
        grassAnchorX - baseRoadX,
        grassAnchorY - baseRoadY,
        grassAnchorZ - legDistM,
      );

      const firstAccentSlot = Math.floor((legDistM + accentWindowStartM) / floraCfg.accentSlotM);
      if (firstAccentSlot !== lastAccentSlot) {
        lastAccentSlot = firstAccentSlot;
        accentAnchorX = baseRoadX;
        accentAnchorY = baseRoadY;
        accentAnchorZ = legDistM;
        for (let i = 0; i < accentCount; i++) {
          const slot = firstAccentSlot + i;
          const idx = ((slot % accentCount) + accentCount) % accentCount;
          const wd = slot * floraCfg.accentSlotM;
          const canonS = toCanonS(wd);
          const relZ = wd - accentAnchorZ;
          const worldRoadX = getSignedRoadX(wd);
          const rx = worldRoadX - accentAnchorX;
          const ry = getRoadY(wd) - accentAnchorY;
          const isLeft = (slot & 1) === 1;
          const canonSide = toCanonSide(isLeft);
          const h1 = Math.abs(Math.sin(slot * 39.346) * 24634.6345) % 1;
          const h2 = Math.abs(Math.sin(slot * 91.117) * 14987.31) % 1;
          let lat = 0.6 + h1 * 4.6;
          if (theme === 'coastal' && canonSide === 'left') {
            lat = Math.min(lat, 4.6);
          }
          const worldX = toCanonWorldX(
            isLeft ? worldRoadX - ROAD_HALF_W - lat : worldRoadX + ROAD_HALF_W + lat,
          );
          const offY = sampleTerrainOffsetY(worldX, canonS, lat, canonSide, theme);
          const scale =
            theme === 'coastal' && canonSide === 'left' && offY < -6.5 ? 0 : 0.85 + h2 * 0.65;

          floraDummy.position.set(
            rx + (isLeft ? -(ROAD_HALF_W + lat) : ROAD_HALF_W + lat),
            ry + offY - 0.02,
            relZ,
          );
          floraDummy.rotation.set(0, h1 * Math.PI * 2, 0);
          floraDummy.scale.setScalar(scale);
          floraDummy.updateMatrix();
          accentMesh.setMatrixAt(idx, floraDummy.matrix);
        }
        accentMesh.instanceMatrix.needsUpdate = true;
      }
      accentMesh.position.set(
        accentAnchorX - baseRoadX,
        accentAnchorY - baseRoadY,
        accentAnchorZ - legDistM,
      );

      // 2b. World-slot-locked roadside delineator posts & road-hugging surface decals
      const firstDelinSlot = Math.floor((legDistM + delinWindowStartM) / DELINEATOR_SLOT_M);
      if (firstDelinSlot !== lastDelinSlot) {
        lastDelinSlot = firstDelinSlot;
        delinAnchorX = baseRoadX;
        delinAnchorY = baseRoadY;
        delinAnchorZ = legDistM;
        for (let i = 0; i < DELINEATOR_COUNT; i++) {
          const slot = firstDelinSlot + i;
          const poolIdx = ((slot % DELINEATOR_COUNT) + DELINEATOR_COUNT) % DELINEATOR_COUNT;
          const wd = slot * DELINEATOR_SLOT_M;
          const canonS = toCanonS(wd);
          const relZ = wd - delinAnchorZ;
          const worldRoadX = getSignedRoadX(wd);
          const rx = worldRoadX - delinAnchorX;
          const ry = getRoadY(wd) - delinAnchorY;
          const dx = getSignedRoadX(wd + 1.5) - getSignedRoadX(wd - 1.5);
          const yaw = Math.atan2(dx, 3.0);

          const delinLat = 0.55;
          const offDL = sampleTerrainOffsetY(
            toCanonWorldX(worldRoadX - ROAD_HALF_W - delinLat),
            canonS,
            delinLat,
            toCanonSide(true),
            theme,
          );
          const offDR = sampleTerrainOffsetY(
            toCanonWorldX(worldRoadX + ROAD_HALF_W + delinLat),
            canonS,
            delinLat,
            toCanonSide(false),
            theme,
          );

          const dl = delinLeftPool[poolIdx];
          dl.position.set(rx - ROAD_HALF_W - delinLat, ry + offDL, relZ);
          dl.rotation.y = yaw;

          const dr = delinRightPool[poolIdx];
          dr.position.set(rx + ROAD_HALF_W + delinLat, ry + offDR, relZ);
          dr.rotation.y = yaw;
        }
      }
      delinGroup.position.set(
        delinAnchorX - baseRoadX,
        delinAnchorY - baseRoadY,
        delinAnchorZ - legDistM,
      );

      const firstDecalSlot = Math.floor((legDistM + decalWindowStartM) / DECAL_SLOT_M);
      if (firstDecalSlot !== lastDecalSlot) {
        lastDecalSlot = firstDecalSlot;
        decalAnchorX = baseRoadX;
        decalAnchorY = baseRoadY;
        decalAnchorZ = legDistM;
        for (let i = 0; i < DECAL_COUNT; i++) {
          const slot = firstDecalSlot + i;
          const poolIdx = ((slot % DECAL_COUNT) + DECAL_COUNT) % DECAL_COUNT;
          const entry = decalPool[poolIdx];
          const wd = slot * DECAL_SLOT_M;
          const relZ = wd - decalAnchorZ;
          const rx = getSignedRoadX(wd) - decalAnchorX;
          const ry = getRoadY(wd) - decalAnchorY;
          const dx = getSignedRoadX(wd + 2.0) - getSignedRoadX(wd - 2.0);
          const dy = getRoadY(wd + 2.0) - getRoadY(wd - 2.0);
          const yaw = Math.atan2(dx, 4.0);
          const pitch = -Math.atan2(dy, 4.0);
          const laneShift =
            entry.variant === 'km-bar'
              ? 0
              : entry.variant === 'patch'
                ? slot % 2 === 0
                  ? -1.4
                  : 1.5
                : PLAYER_LANE_X;
          entry.mesh.position.set(rx + laneShift, ry + 0.018, relZ);
          entry.mesh.rotation.order = 'YXZ';
          entry.mesh.rotation.set(-Math.PI / 2 + pitch, yaw, 0);
        }
      }
      decalGroup.position.set(
        decalAnchorX - baseRoadX,
        decalAnchorY - baseRoadY,
        decalAnchorZ - legDistM,
      );

      // 3. Position Sprint/KOM & Finish/Start U-turn arches
      const riderRoutePos = resolveRouteDistance(route, smoothDistM);
      const wrappedRider = riderRoutePos.effectiveDistanceM;
      for (const item of archItems) {
        let delta: number;
        if (isOpenRoute) {
          const archLegPos = visualReversing ? routeLen - item.worldDist : item.worldDist;
          delta = archLegPos - legDistM;
        } else {
          delta = item.worldDist - wrappedRider;
          if (delta < -routeLen / 2) delta += routeLen;
          if (delta > routeLen / 2) delta -= routeLen;
        }
        if (delta > visMinZ && delta < visMaxZ) {
          item.mesh.visible = true;
          const wd = legDistM + delta;
          const rx = getSignedRoadX(wd) - baseRoadX;
          const ry = getRoadY(wd) - baseRoadY;
          item.mesh.position.set(rx, ry, delta);
          item.mesh.lookAt(
            getSignedRoadX(wd + 2) - baseRoadX,
            getRoadY(wd + 2) - baseRoadY,
            delta + 2,
          );
        } else {
          item.mesh.visible = false;
        }
      }

      // 4. Player rider update (with smooth 180° U-turn arc across the road)
      const curveNow = (getSignedRoadX(legDistM + 3) - getSignedRoadX(legDistM - 3)) * 0.08;
      const uTurnYaw = uTurnActive
        ? uTurnT < 0.5
          ? (uTurnT / 0.5) * (Math.PI / 2)
          : -Math.PI / 2 + ((uTurnT - 0.5) / 0.5) * (Math.PI / 2)
        : 0;
      const playerLean = uTurnActive
        ? uTurnArc * -0.22
        : clamp(-curveNow * 0.55, -0.22, 0.22);

      playerRig.root.visible = p.cameraMode !== 'pov';
      placeRiderOnRoad(
        playerRig.root,
        0,
        legDistM,
        baseRoadX,
        baseRoadY,
        playerLaneX,
        getSignedRoadX,
        getRoadY,
      );
      if (uTurnActive) {
        playerRig.root.rotation.y += uTurnYaw;
      }
      playerRig.update(dt, {
        crankAngle: playerCrank,
        wheelAngle: playerWheel,
        cadenceRpm: p.isPaused ? 0 : p.cadenceRpm,
        powerW: p.powerW,
        ftpW: p.ftpWatts,
        gradePct: playerSample.gradePct,
        leanRad: playerLean,
        drafting: p.isDrafting && !uTurnActive,
        elapsedTime: elapsed,
      });

      // 5. Ghost Pacer with smooth lateral passing offset
      const ghostRoutePos = resolveRouteDistance(route, smoothGhostDistM);
      let ghostDelta: number;
      if (isOpenRoute) {
        const ghostLegPos = visualReversing
          ? routeLen - ghostRoutePos.effectiveDistanceM
          : ghostRoutePos.effectiveDistanceM;
        ghostDelta = ghostLegPos - legDistM;
      } else {
        ghostDelta = ghostRoutePos.effectiveDistanceM - wrappedRider;
        if (ghostDelta < -routeLen / 2) ghostDelta += routeLen;
        if (ghostDelta > routeLen / 2) ghostDelta -= routeLen;
      }
      const ghostLaneX = PLAYER_LANE_X + Math.exp(-Math.pow(ghostDelta / 3.0, 2)) * -1.05;
      const ghostVisible = p.ghostEnabled && ghostDelta > visMinZ && ghostDelta < visMaxZ;
      ghostRig.root.visible = ghostVisible;

      if (ghostVisible) {
        const gLegD = legDistM + ghostDelta;
        const gSample = sampleRouteAtDistance(route, smoothDistM + ghostDelta);
        const gCurve = (getSignedRoadX(gLegD + 3) - getSignedRoadX(gLegD - 3)) * 0.08;
        placeRiderOnRoad(
          ghostRig.root,
          ghostDelta,
          gLegD,
          baseRoadX,
          baseRoadY,
          ghostLaneX,
          getSignedRoadX,
          getRoadY,
        );
        if (quality.otherRiderShadows) {
          const wantShadow = ghostRig.root.position.distanceTo(camera.position) < 32;
          if (wantShadow !== ghostShadowOn) {
            ghostShadowOn = wantShadow;
            setMeshShadowFlags(ghostRig.root, wantShadow, wantShadow);
          }
        }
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
      slipstreamGroup.visible = p.isDrafting && !uTurnActive && ghostDelta > 1.2 && ghostDelta < 11;
      if (slipstreamGroup.visible) {
        slipStreaks.forEach((streak, idx) => {
          const prog = (elapsed * 2.8 + idx / slipStreaks.length) % 1;
          const zPos = ghostDelta * (1 - prog);
          const wd = legDistM + zPos;
          streak.position.set(
            getSignedRoadX(wd) - baseRoadX + PLAYER_LANE_X + (idx % 2 === 0 ? -0.35 : 0.35),
            getRoadY(wd) - baseRoadY + 0.55 + (idx % 3) * 0.22,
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
        let dAmb: number;
        if (isOpenRoute) {
          const ambLegPos = visualReversing ? routeLen - wrAmb : wrAmb;
          dAmb = ambLegPos - legDistM;
        } else {
          dAmb = wrAmb - wrappedRider;
          if (dAmb < -routeLen / 2) dAmb += routeLen;
          if (dAmb > routeLen / 2) dAmb -= routeLen;
        }
        if (dAmb > visMinZ && dAmb < visMaxZ) {
          amb.rig.root.visible = true;
          const awd = legDistM + dAmb;
          placeRiderOnRoad(
            amb.rig.root,
            dAmb,
            awd,
            baseRoadX,
            baseRoadY,
            amb.laneX,
            getSignedRoadX,
            getRoadY,
          );
          const camDist = amb.rig.root.position.distanceTo(camera.position);
          if (quality.otherRiderShadows) {
            const wantShadow = camDist < 32;
            if (wantShadow !== amb.shadowOn) {
              amb.shadowOn = wantShadow;
              setMeshShadowFlags(amb.rig.root, wantShadow, wantShadow);
            }
          }
          amb.pendingDt += dt;
          const updateStep = !lodPreset.riderIkLod
            ? 1
            : camDist < 60
              ? 1
              : camDist < 115
                ? 2
                : 4;
          if (frameCount % updateStep === 0 || amb.pendingDt >= 0.1) {
            const stepDt = amb.pendingDt;
            amb.pendingDt = 0;
            amb.rig.update(stepDt, {
              crankAngle: amb.crank,
              wheelAngle: amb.wheel,
              cadenceRpm: p.isPaused ? 0 : 82,
              powerW: 170,
              ftpW: 220,
              gradePct: sampleRouteAtDistance(route, smoothDistM + dAmb).gradePct,
              leanRad: 0,
              drafting: false,
              elapsedTime: elapsed,
            });
          }
        } else {
          amb.rig.root.visible = false;
          amb.pendingDt = 0;
        }
      }

      sun.position.set(PLAYER_LANE_X + 18, 28, 12);
      sun.target.position.set(PLAYER_LANE_X, 0, 8);
      mountainHorizon.position.set(0, 0, 0);
      mountainHorizon.rotation.y = visualReversing ? Math.PI : 0;
      if (coastalOcean) {
        coastalOcean.mesh.rotation.y = visualReversing ? Math.PI : 0;
        coastalOcean.update(elapsed);
      }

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
      disposeEzTreeTemplateCache(ezTreeCache);
      studioEnv.dispose();
      teardownRenderer(renderer);
    };
  }, [route, theme, ghostStyle, graphicsQuality, lodAggressiveness]);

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
