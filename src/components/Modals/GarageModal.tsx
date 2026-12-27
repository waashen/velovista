import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Activity, Bike, Box, Check, CircleDot, Download, RotateCcw, Shirt, Upload } from 'lucide-react';
import type { RiderLoadout, UnitSystem } from '../../types/ride';
import { formatSpeedValue, formatWeight, speedUnitLabel } from '../../utils/units';
import {
  APPAREL_CATALOG,
  BIKE_CATALOG,
  WHEELSET_CATALOG,
  resolveLoadout,
  resolveLoadoutPhysics,
} from '../../data/garageCatalog';
import {
  computeWheelAngularVelocityRadPerSec,
  computeWheelCadenceRpm,
  solveSteadyStateSpeedMps,
} from '../../services/physicsEngine';
import { RIDER_STYLE_CATALOG } from '../../data/riderStyles';
import { DEFAULT_PRO_CYCLIST_MODEL } from '../../hooks/useRouteMedia';
import {
  WHEEL_OUTER_RADIUS_M,
  createConfiguredRenderer,
  createCyclistRig3D,
  createStudioEnvironment,
  disposeObject3D,
  loadGlbCharacter,
  teardownRenderer,
  type CyclistRig3D,
  type GlbMappingReport,
  type LoadedGlbCharacter,
  type RiderJointAngles,
  type RiderPosturePreset,
} from '../../engine3d';
import { ModalShell } from './ModalShell';

interface GarageModalProps {
  open: boolean;
  onClose: () => void;
  loadout: RiderLoadout;
  onChangeLoadout: (next: RiderLoadout) => void;
  hasCustomGlb?: boolean;
  customModelUrl?: string | null;
  customModelName?: string | null;
  onLoadCustomGlb?: (url: string, fileName: string) => void;
  onClearCustomGlb?: () => void;
  onResetDefaultGlb?: () => void;
  unitSystem?: UnitSystem;
}

type GarageTab = 'bikes' | 'wheels' | 'apparel' | 'style' | 'avatar';
type GaragePosture = Exclude<RiderPosturePreset, 'auto'>;

const POSTURE_OPTIONS: Array<{ id: GaragePosture; label: string }> = [
  { id: 'cruise', label: 'Cruise' },
  { id: 'climb', label: 'Climb' },
  { id: 'climb-stand', label: 'Stand' },
  { id: 'sprint', label: 'Sprint' },
  { id: 'tuck', label: 'Aero Tuck' },
  { id: 'offbike', label: 'Off-Bike' },
];

const POSTURE_TELEMETRY: Record<
  GaragePosture,
  { cadenceRpm: number; powerW: number; gradePct: number }
> = {
  cruise: { cadenceRpm: 82, powerW: 180, gradePct: 0 },
  climb: { cadenceRpm: 74, powerW: 265, gradePct: 7.5 },
  'climb-stand': { cadenceRpm: 72, powerW: 340, gradePct: 10.5 },
  sprint: { cadenceRpm: 112, powerW: 780, gradePct: 0 },
  tuck: { cadenceRpm: 0, powerW: 0, gradePct: -8.5 },
  offbike: { cadenceRpm: 0, powerW: 110, gradePct: 0 },
};

function toCssHex(num: number): string {
  return `#${num.toString(16).padStart(6, '0')}`;
}

export function GarageModal({
  open,
  onClose,
  loadout,
  onChangeLoadout,
  hasCustomGlb,
  customModelUrl = null,
  customModelName = null,
  onLoadCustomGlb,
  onClearCustomGlb,
  onResetDefaultGlb,
  unitSystem = 'metric',
}: GarageModalProps) {
  const isDefaultProGlb = customModelUrl === DEFAULT_PRO_CYCLIST_MODEL.url;
  const isUserCustomGlb = Boolean((hasCustomGlb || customModelUrl) && !isDefaultProGlb);
  const [tab, setTab] = useState<GarageTab>('bikes');
  const [posture, setPosture] = useState<GaragePosture>('cruise');
  const [liveAngles, setLiveAngles] = useState<RiderJointAngles | null>(null);
  const [glbReport, setGlbReport] = useState<GlbMappingReport | null>(null);
  const [glbApparelSlots, setGlbApparelSlots] = useState(0);
  const [glbBusy, setGlbBusy] = useState(false);
  const [glbError, setGlbError] = useState<string | null>(null);
  const glbFileInputRef = useRef<HTMLInputElement | null>(null);
  const itemsListRef = useRef<HTMLDivElement | null>(null);
  const postureRef = useRef<GaragePosture>('cruise');
  postureRef.current = posture;
  const resolved = resolveLoadout(loadout);
  const loadoutPhys = resolveLoadoutPhysics(loadout);
  const activeTelemetry = POSTURE_TELEMETRY[posture];
  const targetSpeedMps =
    posture === 'offbike'
      ? 0
      : solveSteadyStateSpeedMps({
          powerW: activeTelemetry.powerW,
          cadenceRpm: activeTelemetry.cadenceRpm,
          gradePct: activeTelemetry.gradePct,
          bikeWeightKg: loadoutPhys.bikeWeightKg,
          cda: loadoutPhys.baseCda,
          crr: loadoutPhys.crr,
          posture,
          postureCdaOverrides: loadoutPhys.postureCdaOverrides,
        });
  const targetWheelRpm = computeWheelCadenceRpm(targetSpeedMps, WHEEL_OUTER_RADIUS_M);
  const targetSpeedMpsRef = useRef<number>(targetSpeedMps);
  targetSpeedMpsRef.current = targetSpeedMps;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<CyclistRig3D | null>(null);
  const glbCacheRef = useRef<{ url: string; character: LoadedGlbCharacter } | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const yawRef = useRef<number>(Math.PI * 0.72);
  const draggingRef = useRef<boolean>(false);
  const lastXRef = useRef<number>(0);

  // Mount compact WebGL showroom turntable only while modal is open
  useEffect(() => {
    if (!open || !stageRef.current) return;
    const container = stageRef.current;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = createConfiguredRenderer({
        antialias: true,
        alpha: true,
        shadowMapSize: 1024,
        toneMappingExposure: 1.08,
      });
    } catch {
      return;
    }

    const w = container.clientWidth || 320;
    const h = container.clientHeight || 340;
    renderer.setSize(w, h);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    // Studio PMREM Image-Based Lighting tuned for rich dark matte contrast + crisp glossy highlights
    const studioEnv = createStudioEnvironment(renderer, 0.04);
    scene.environment = studioEnv.envMap;
    scene.environmentIntensity = 0.28;

    const camera = new THREE.PerspectiveCamera(36, w / Math.max(1, h), 0.1, 40);
    camera.position.set(0, 1.32, 3.65);
    camera.lookAt(0, 0.76, 0);

    // Balanced showroom studio lighting with crisp directional contrast
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.55));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.95);
    keyLight.position.set(4, 6, 4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 16;
    keyLight.shadow.camera.left = -1.6;
    keyLight.shadow.camera.right = 1.6;
    keyLight.shadow.camera.top = 1.8;
    keyLight.shadow.camera.bottom = -1.4;
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-4, 3, -3);
    scene.add(rimLight);

    // Subtle circular showroom plinth
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.24, 0.08, 40),
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.36,
        metalness: 0.55,
        envMapIntensity: 0.35,
      }),
    );
    plinth.position.y = -0.04;
    plinth.receiveShadow = true;
    scene.add(plinth);

    // Soft radial contact shadow under tires to ground bike on the plinth
    if (typeof document !== 'undefined') {
      const shCanvas = document.createElement('canvas');
      shCanvas.width = 128;
      shCanvas.height = 128;
      const shCtx = shCanvas.getContext('2d');
      if (shCtx) {
        const g = shCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
        g.addColorStop(0.0, 'rgba(0, 0, 0, 0.55)');
        g.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
        g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
        shCtx.fillStyle = g;
        shCtx.fillRect(0, 0, 128, 128);
        const shTex = new THREE.CanvasTexture(shCanvas);
        const contactShadow = new THREE.Mesh(
          new THREE.PlaneGeometry(1.85, 1.05),
          new THREE.MeshBasicMaterial({
            map: shTex,
            transparent: true,
            depthWrite: false,
          }),
        );
        contactShadow.rotation.x = -Math.PI / 2;
        contactShadow.position.y = 0.003;
        scene.add(contactShadow);
      }
    }

    const plinthRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.012, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7 }),
    );
    plinthRing.rotation.x = Math.PI / 2;
    plinthRing.position.y = 0.004;
    scene.add(plinthRing);

    const resolved = resolveLoadout(loadout);
    const rig = createCyclistRig3D({
      role: 'player',
      bike: resolved.bike,
      wheelset: resolved.wheelset,
      apparel: resolved.apparel,
      style: resolved.style,
    });
    scene.add(rig.root);
    rigRef.current = rig;

    const resize = () => {
      const nw = container.clientWidth || 320;
      const nh = Math.max(1, container.clientHeight || 340);
      renderer.setSize(nw, nh);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
    };
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    obs?.observe(container);

    let rafId = 0;
    let lastNow = performance.now();
    let elapsed = 0;
    let crank = 0.4;
    let wheel = 0;
    let wheelSpeedMps = targetSpeedMpsRef.current;
    let lookAtY = 0.76;

    const animate = (now: number) => {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      elapsed += dt;
      if (!draggingRef.current) {
        yawRef.current += dt * 0.35;
      }

      const activePosture = postureRef.current;
      const spec = POSTURE_TELEMETRY[activePosture];
      if (activePosture === 'tuck') {
        // Settle crank smoothly to level 3/9 o'clock pedals
        const targetCrank = Math.PI / 2;
        const delta = Math.atan2(Math.sin(targetCrank - crank), Math.cos(targetCrank - crank));
        crank += delta * Math.min(1, dt * 6);
      } else if (spec.cadenceRpm > 0) {
        crank += (spec.cadenceRpm / 60) * Math.PI * 2 * dt;
      }
      if (activePosture === 'offbike') {
        wheelSpeedMps = 0;
      } else {
        wheelSpeedMps += (targetSpeedMpsRef.current - wheelSpeedMps) * Math.min(1, dt * 4);
      }
      wheel += computeWheelAngularVelocityRadPerSec(wheelSpeedMps, WHEEL_OUTER_RADIUS_M) * dt;

      const targetLookY = activePosture === 'offbike' || activePosture === 'climb-stand' ? 0.84 : 0.76;
      lookAtY += (targetLookY - lookAtY) * Math.min(1, dt * 5);
      camera.lookAt(0, lookAtY, 0);

      if (rigRef.current) {
        rigRef.current.root.rotation.y = yawRef.current;
        rigRef.current.update(dt, {
          crankAngle: crank,
          wheelAngle: wheel,
          cadenceRpm: spec.cadenceRpm,
          powerW: spec.powerW,
          ftpW: 220,
          gradePct: spec.gradePct,
          leanRad: 0,
          drafting: false,
          elapsedTime: elapsed,
          posture: activePosture,
        });
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      obs?.disconnect();
      rigRef.current?.setGlbCharacter?.(null, true, false);
      rigRef.current?.dispose();
      rigRef.current = null;
      if (glbCacheRef.current) {
        glbCacheRef.current.character.dispose();
        glbCacheRef.current = null;
      }
      sceneRef.current = null;
      disposeObject3D(scene);
      studioEnv.dispose();
      teardownRenderer(renderer);
    };
  }, [open]);

  // Hot-swap preview rig smoothly whenever loadout or custom .GLB changes
  useEffect(() => {
    if (!open || !sceneRef.current) return;
    const scene = sceneRef.current;
    let cancelled = false;

    const cached = glbCacheRef.current;
    const reuseCachedGlb = Boolean(customModelUrl && cached && cached.url === customModelUrl);

    if (rigRef.current) {
      if (cached) {
        rigRef.current.setGlbCharacter?.(null, true, false);
      }
      scene.remove(rigRef.current.root);
      rigRef.current.dispose();
    }
    if (cached && !reuseCachedGlb) {
      cached.character.dispose();
      glbCacheRef.current = null;
    }

    const resolved = resolveLoadout(loadout);
    const nextRig = createCyclistRig3D({
      role: 'player',
      bike: resolved.bike,
      wheelset: resolved.wheelset,
      apparel: resolved.apparel,
      style: resolved.style,
    });
    const activePosture = postureRef.current;
    const spec = POSTURE_TELEMETRY[activePosture];
    nextRig.update(1.0, {
      crankAngle: activePosture === 'tuck' ? Math.PI / 2 : 0.4,
      wheelAngle: 0,
      cadenceRpm: spec.cadenceRpm,
      powerW: spec.powerW,
      ftpW: 220,
      gradePct: spec.gradePct,
      leanRad: 0,
      drafting: false,
      elapsedTime: 0,
      posture: activePosture,
    });
    nextRig.root.rotation.y = yawRef.current;
    scene.add(nextRig.root);
    rigRef.current = nextRig;
    setLiveAngles(nextRig.getLastPose?.()?.jointAngles ?? null);

    if (reuseCachedGlb && cached) {
      // Zero-reload, zero-flicker swap across Style, Bike, Wheel, and Apparel changes
      cached.character.setStature(resolved.style.thighLengthM, resolved.style.shinLengthM);
      cached.character.applyApparel?.(resolved.apparel);
      nextRig.setGlbCharacter?.(cached.character, true, false);
      setGlbReport({ ...cached.character.report });
      setGlbApparelSlots(cached.character.apparelSlotCount ?? 0);
      setGlbError(null);
      setGlbBusy(false);
    } else if (customModelUrl) {
      // Hide procedural rider during initial parse so it never flashes before the .GLB mounts
      if (nextRig.body) nextRig.body.visible = false;
      if (nextRig.apparel) nextRig.apparel.root.visible = false;
      setGlbError(null);
      setGlbBusy(true);
      loadGlbCharacter(customModelUrl, {
        role: 'player',
        thighLengthM: resolved.style.thighLengthM,
        shinLengthM: resolved.style.shinLengthM,
        apparel: resolved.apparel,
      })
        .then((loaded) => {
          if (cancelled || rigRef.current !== nextRig) {
            loaded.dispose();
            return;
          }
          setGlbReport({ ...loaded.report });
          if (loaded.report.isRideableHumanoid) {
            glbCacheRef.current = { url: customModelUrl, character: loaded };
            setGlbApparelSlots(loaded.apparelSlotCount ?? 0);
            nextRig.setGlbCharacter?.(loaded, true, false);
          } else {
            if (nextRig.body) nextRig.body.visible = true;
            if (nextRig.apparel) nextRig.apparel.root.visible = true;
            setGlbApparelSlots(0);
            loaded.dispose();
            setGlbError(
              'No rideable humanoid skeleton found in this .GLB — showing default rider in Garage.',
            );
          }
        })
        .catch((err) => {
          if (cancelled) return;
          if (nextRig.body) nextRig.body.visible = true;
          if (nextRig.apparel) nextRig.apparel.root.visible = true;
          setGlbReport(null);
          setGlbApparelSlots(0);
          setGlbError(err instanceof Error ? err.message : 'Failed to load .GLB file.');
        })
        .finally(() => {
          if (!cancelled) setGlbBusy(false);
        });
    } else {
      setGlbReport(null);
      setGlbApparelSlots(0);
      setGlbError(null);
      setGlbBusy(false);
    }

    return () => {
      cancelled = true;
    };
  }, [open, loadout.bikeId, loadout.wheelsetId, loadout.apparelId, loadout.styleId, customModelUrl]);

  const handleUploadGlb = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onLoadCustomGlb) return;
    setGlbError(null);
    const url = URL.createObjectURL(file);
    onLoadCustomGlb(url, file.name);
    e.target.value = '';
  };

  const handleExportTemplateGlb = async () => {
    if (!rigRef.current?.exportCharacterGlb) return;
    setGlbError(null);
    setGlbBusy(true);
    try {
      const buffer = await rigRef.current.exportCharacterGlb(false);
      const blob = new Blob([buffer], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'velovista-cyclist-rig.glb';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setGlbError(err instanceof Error ? err.message : 'Failed to export .GLB rig template.');
    } finally {
      setGlbBusy(false);
    }
  };

  // Reset listbox scroll position cleanly whenever switching Garage tabs
  useEffect(() => {
    if (itemsListRef.current) {
      itemsListRef.current.scrollTop = 0;
    }
  }, [tab]);

  // Sample live joint angles cleanly at ~8 Hz while Garage is open
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      const angles = rigRef.current?.getLastPose?.()?.jointAngles;
      if (angles) setLiveAngles(angles);
    }, 125);
    return () => clearInterval(timer);
  }, [open]);

  const activePhoto = resolved.style.proPhotos[0];

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      panelClassName="garage-modal"
      title="Garage"
      subtitle="Customize your frame, wheelset, and kit — drag the preview to inspect 360°."
    >
      {isUserCustomGlb && (
        <div className="alert-box warn">
          Custom <strong>.GLB</strong> avatar{' '}
          {customModelName ? <strong>{customModelName}</strong> : null} is riding your Garage bike
          with live biomechanics
          {glbReport
            ? ` (${glbReport.matchedSlots.length}/21 bones · ${glbReport.convention})`
            : ''}
          .
        </div>
      )}

      <div className="garage-layout">
        <div className="garage-preview-card">
          <div className="garage-stage-wrap">
            <div
              ref={stageRef}
              className="garage-preview-stage"
              onPointerDown={(e) => {
                draggingRef.current = true;
                lastXRef.current = e.clientX;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!draggingRef.current) return;
                const dx = e.clientX - lastXRef.current;
                lastXRef.current = e.clientX;
                yawRef.current += dx * 0.012;
              }}
              onPointerUp={() => {
                draggingRef.current = false;
              }}
              onPointerCancel={() => {
                draggingRef.current = false;
              }}
            />
            {activePhoto && (
              <div
                className="garage-stage-portrait"
                title={`${activePhoto.name} — ${activePhoto.credit}`}
              >
                <img
                  key={activePhoto.imageUrl}
                  src={activePhoto.imageUrl}
                  alt={activePhoto.name}
                  width={44}
                  height={44}
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (img.dataset.fallbackApplied) return;
                    img.dataset.fallbackApplied = '1';
                    img.src = resolved.style.avatarUrl;
                  }}
                />
                <div className="garage-stage-portrait-meta">
                  <strong>{activePhoto.name}</strong>
                  <span>{resolved.style.name}</span>
                </div>
              </div>
            )}
          </div>
          <div className="garage-posture-bar" role="group" aria-label="Rider posture">
            {POSTURE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`garage-posture-pill ${posture === opt.id ? 'active' : ''}`}
                aria-pressed={posture === opt.id}
                onClick={() => setPosture(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="garage-loadout-summary">
            <span>{resolved.bike.name}</span>
            <span>•</span>
            <span>{resolved.wheelset.name}</span>
            <span>•</span>
            <span>{resolved.apparel.name}</span>
            <span>•</span>
            <span>{resolved.style.name}</span>
          </div>
          {liveAngles && (
            <div className="garage-angles-strip mono" aria-label="Live biomechanical joint angles">
              <span>
                Torso <strong>{liveAngles.torsoAngleDeg.toFixed(0)}°</strong>
              </span>
              <span>
                Elbow <strong>{liveAngles.elbowAngleDeg.toFixed(0)}°</strong>
              </span>
              <span>
                Hip <strong>{liveAngles.hipAngleDeg.toFixed(0)}°</strong>
              </span>
              <span>
                Knee <strong>{liveAngles.kneeExtensionDeg.toFixed(0)}°</strong>
              </span>
              <span>
                Foot <strong>{liveAngles.footPitchDeg.toFixed(0)}°</strong>
              </span>
              <span>
                Cranks <strong>{Math.round(resolved.style.crankLengthM * 10000) / 10}mm</strong>
              </span>
              <span>
                Speed{' '}
                <strong>
                  {formatSpeedValue(targetSpeedMps * 3.6, unitSystem, 1)}{' '}
                  {speedUnitLabel(unitSystem).toLowerCase()}
                </strong>
              </span>
              <span>
                Wheel <strong>{Math.round(targetWheelRpm)} RPM</strong>
              </span>
            </div>
          )}
        </div>

        <div className="garage-catalog-col">
          <div className="tab-strip">
            <button
              className={`tab-btn ${tab === 'bikes' ? 'active' : ''}`}
              onClick={() => setTab('bikes')}
            >
              <Bike size={14} /> Bikes
            </button>
            <button
              className={`tab-btn ${tab === 'wheels' ? 'active' : ''}`}
              onClick={() => setTab('wheels')}
            >
              <CircleDot size={14} /> Wheels
            </button>
            <button
              className={`tab-btn ${tab === 'apparel' ? 'active' : ''}`}
              onClick={() => setTab('apparel')}
            >
              <Shirt size={14} /> Apparel
            </button>
            <button
              className={`tab-btn ${tab === 'style' ? 'active' : ''}`}
              onClick={() => setTab('style')}
            >
              <Activity size={14} /> Style
            </button>
            <button
              className={`tab-btn ${tab === 'avatar' ? 'active' : ''}`}
              onClick={() => setTab('avatar')}
            >
              <Box size={14} /> Avatar
            </button>
          </div>

          <div
            ref={itemsListRef}
            className="garage-items-list"
            role="listbox"
            aria-label={`Garage ${tab} list`}
            tabIndex={0}
          >
            {tab === 'bikes' &&
              BIKE_CATALOG.map((item) => {
                const selected = loadout.bikeId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`garage-item-card ${selected ? 'selected' : ''}`}
                    onClick={() => onChangeLoadout({ ...loadout, bikeId: item.id })}
                  >
                    <div className="garage-swatches">
                      <span
                        className="swatch-dot"
                        style={{ background: toCssHex(item.primaryHex) }}
                      />
                      <span
                        className="swatch-dot accent"
                        style={{ background: toCssHex(item.accentHex) }}
                      />
                    </div>
                    <div className="garage-item-body">
                      <div className="garage-item-top">
                        <strong>{item.name}</strong>
                        <span className="garage-badge">
                          {formatWeight(item.weightKg, unitSystem, 1)}
                          {item.badge.includes('·') ? ` · ${item.badge.split('·')[1].trim()}` : ''}
                        </span>
                      </div>
                      <span className="garage-item-sub">{item.tagline}</span>
                    </div>
                    {selected && <Check size={16} className="text-sky" />}
                  </button>
                );
              })}

            {tab === 'wheels' &&
              WHEELSET_CATALOG.map((item) => {
                const selected = loadout.wheelsetId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`garage-item-card ${selected ? 'selected' : ''}`}
                    onClick={() => onChangeLoadout({ ...loadout, wheelsetId: item.id })}
                  >
                    <div className="garage-swatches">
                      <span
                        className="swatch-dot"
                        style={{ background: toCssHex(item.rimHex) }}
                      />
                      <span
                        className="swatch-dot accent"
                        style={{ background: toCssHex(item.decalHex) }}
                      />
                    </div>
                    <div className="garage-item-body">
                      <div className="garage-item-top">
                        <strong>{item.name}</strong>
                        <span className="garage-badge">{item.badge}</span>
                      </div>
                      <span className="garage-item-sub">{item.tagline}</span>
                    </div>
                    {selected && <Check size={16} className="text-sky" />}
                  </button>
                );
              })}

            {tab === 'apparel' && (hasCustomGlb || customModelUrl) && !glbBusy && (
              glbApparelSlots > 0 ? (
                <div className="alert-box info" style={{ marginBottom: 4 }}>
                  Apparel kits recolor <strong>{glbApparelSlots}</strong> clothing zones live on your{' '}
                  <strong>.GLB</strong> avatar.
                </div>
              ) : (
                <div className="alert-box warn" style={{ marginBottom: 4 }}>
                  This custom <strong>.GLB</strong> uses baked textures without named clothing slots —
                  Bikes, Wheels, and Style still apply live.
                </div>
              )
            )}

            {tab === 'apparel' &&
              APPAREL_CATALOG.map((item) => {
                const selected = loadout.apparelId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`garage-item-card ${selected ? 'selected' : ''}`}
                    onClick={() => onChangeLoadout({ ...loadout, apparelId: item.id })}
                  >
                    <div className="garage-swatches">
                      <span
                        className="swatch-dot"
                        style={{ background: toCssHex(item.jerseyHex) }}
                      />
                      <span
                        className="swatch-dot accent"
                        style={{ background: toCssHex(item.stripeHex) }}
                      />
                    </div>
                    <div className="garage-item-body">
                      <div className="garage-item-top">
                        <strong>{item.name}</strong>
                        <span className="garage-badge">{item.badge}</span>
                      </div>
                      <span className="garage-item-sub">{item.tagline}</span>
                    </div>
                    {selected && <Check size={16} className="text-sky" />}
                  </button>
                );
              })}

            {tab === 'style' &&
              RIDER_STYLE_CATALOG.map((item) => {
                const selected = resolved.style.id === item.id;
                const photo = item.proPhotos[0];
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`garage-item-card ${selected ? 'selected' : ''}`}
                    onClick={() => onChangeLoadout({ ...loadout, styleId: item.id })}
                  >
                    <div className="garage-style-media">
                      {photo ? (
                        <img
                          className="garage-style-photo"
                          src={photo.imageUrl}
                          alt={`${photo.name} — ${item.name}`}
                          title={`${photo.name} — ${photo.credit}`}
                          width={54}
                          height={54}
                          loading="lazy"
                          onError={(e) => {
                            const img = e.currentTarget;
                            if (img.dataset.fallbackApplied) return;
                            img.dataset.fallbackApplied = '1';
                            img.src = item.avatarUrl;
                          }}
                        />
                      ) : null}
                      <img
                        className="garage-style-avatar-mini"
                        src={item.avatarUrl}
                        alt={`${item.name} posture profile`}
                        width={54}
                        height={34}
                        loading="lazy"
                      />
                    </div>
                    <div className="garage-item-body">
                      <div className="garage-item-top">
                        <strong>{item.name}</strong>
                        <span className="garage-badge">{item.badge}</span>
                      </div>
                      <span className="garage-style-pros">Ref: {item.referencePros}</span>
                      <span className="garage-item-sub">{item.tagline}</span>
                      <div className="garage-style-traits">
                        <span className="garage-trait-chip">{item.summaryTraits.hip}</span>
                        <span className="garage-trait-chip">{item.summaryTraits.arms}</span>
                        <span className="garage-trait-chip">{item.summaryTraits.ankle}</span>
                      </div>
                    </div>
                    {selected && <Check size={16} className="text-sky" />}
                  </button>
                );
              })}

            {tab === 'avatar' && (
              <>
                <button
                  type="button"
                  className={`garage-item-card ${isDefaultProGlb ? 'selected' : ''}`}
                  onClick={() =>
                    onResetDefaultGlb
                      ? onResetDefaultGlb()
                      : onLoadCustomGlb?.(
                          DEFAULT_PRO_CYCLIST_MODEL.url,
                          DEFAULT_PRO_CYCLIST_MODEL.fileName,
                        )
                  }
                >
                  <div className="garage-item-body">
                    <div className="garage-item-top">
                      <strong>VeloVista Pro Cyclist</strong>
                      <span className="garage-badge">
                        {isDefaultProGlb && glbReport
                          ? `${glbReport.matchedSlots.length}/21 bones · ${glbReport.convention}${glbReport.fingerBoneCount > 0 ? ` · ${glbReport.fingerBoneCount} fingers` : ''} · scale ${glbReport.scaleFactor.toFixed(2)}×`
                          : 'Default · 49-Bone .GLB'}
                      </span>
                    </div>
                    <span className="garage-item-sub">
                      Default sculpted pro cyclist (.glb) with live Apparel kits &amp; articulated
                      hands.
                    </span>
                  </div>
                  {isDefaultProGlb && <Check size={16} className="text-sky" />}
                </button>

                <button
                  type="button"
                  className={`garage-item-card ${!hasCustomGlb && !customModelUrl ? 'selected' : ''}`}
                  onClick={() => onClearCustomGlb?.()}
                >
                  <div className="garage-item-body">
                    <div className="garage-item-top">
                      <strong>Nutcracker</strong>
                      <span className="garage-badge">21-Bone SkinnedMesh</span>
                    </div>
                    <span className="garage-item-sub">
                      Built-in procedural cyclist with full Apparel kits &amp; live muscle flex.
                    </span>
                  </div>
                  {!hasCustomGlb && !customModelUrl && <Check size={16} className="text-sky" />}
                </button>

                <div
                  className={`garage-item-card ${isUserCustomGlb ? 'selected' : ''}`}
                  style={{
                    cursor: 'default',
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    gap: '8px',
                  }}
                >
                  <div className="garage-item-top">
                    <strong>Custom .GLB Avatar</strong>
                    <span className="garage-badge">
                      {isUserCustomGlb && glbReport
                        ? `${glbReport.matchedSlots.length}/21 bones · ${glbReport.convention}${glbReport.fingerBoneCount > 0 ? ` · ${glbReport.fingerBoneCount} fingers` : ''} · scale ${glbReport.scaleFactor.toFixed(2)}×`
                        : 'GLB Ready'}
                    </span>
                  </div>
                  <span className="garage-item-sub">
                    Export the 21-bone rest template to sculpt in Blender, or load a Mixamo /
                    Blender / VeloVista .GLB character driven by live postures.
                  </span>
                  <div className="garage-avatar-actions">
                    <button
                      type="button"
                      className="garage-avatar-btn"
                      disabled={glbBusy || !onLoadCustomGlb}
                      onClick={() => glbFileInputRef.current?.click()}
                    >
                      <Upload size={12} />
                      {isUserCustomGlb ? 'Replace .GLB' : 'Upload .GLB'}
                    </button>
                    <button
                      type="button"
                      className="garage-avatar-btn"
                      disabled={glbBusy}
                      onClick={handleExportTemplateGlb}
                    >
                      <Download size={12} />
                      Export .GLB Rig Template
                    </button>
                    {isUserCustomGlb && (onResetDefaultGlb || onClearCustomGlb) && (
                      <button
                        type="button"
                        className="garage-avatar-btn"
                        onClick={() =>
                          onResetDefaultGlb ? onResetDefaultGlb() : onClearCustomGlb?.()
                        }
                      >
                        <RotateCcw size={12} />
                        Reset to Default
                      </button>
                    )}
                    <input
                      ref={glbFileInputRef}
                      type="file"
                      accept=".glb,.gltf"
                      style={{ display: 'none' }}
                      onChange={handleUploadGlb}
                    />
                  </div>
                  {glbError && (
                    <span style={{ color: '#f87171', fontSize: '0.75rem' }}>{glbError}</span>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="garage-future-note">
            More frames, deep wheelsets, and seasonal kits coming soon.
          </div>
        </div>
      </div>
    </ModalShell>
  );
}

export default GarageModal;
