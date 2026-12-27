import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Activity, Bike, Check, CircleDot, Shirt } from 'lucide-react';
import type { RiderLoadout, UnitSystem } from '../../types/ride';
import { formatWeight } from '../../utils/units';
import {
  APPAREL_CATALOG,
  BIKE_CATALOG,
  WHEELSET_CATALOG,
  resolveLoadout,
} from '../../data/garageCatalog';
import { RIDER_STYLE_CATALOG } from '../../data/riderStyles';
import {
  WHEEL_OUTER_RADIUS_M,
  createConfiguredRenderer,
  createCyclistRig3D,
  disposeObject3D,
  teardownRenderer,
  type CyclistRig3D,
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
  unitSystem?: UnitSystem;
}

type GarageTab = 'bikes' | 'wheels' | 'apparel' | 'style';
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
  { cadenceRpm: number; powerW: number; gradePct: number; wheelSpeedMps: number }
> = {
  cruise: { cadenceRpm: 82, powerW: 180, gradePct: 0, wheelSpeedMps: 2.4 },
  climb: { cadenceRpm: 74, powerW: 265, gradePct: 7.5, wheelSpeedMps: 1.9 },
  'climb-stand': { cadenceRpm: 72, powerW: 340, gradePct: 10.5, wheelSpeedMps: 2.2 },
  sprint: { cadenceRpm: 112, powerW: 780, gradePct: 0, wheelSpeedMps: 5.2 },
  tuck: { cadenceRpm: 0, powerW: 0, gradePct: -8.5, wheelSpeedMps: 6.5 },
  offbike: { cadenceRpm: 0, powerW: 110, gradePct: 0, wheelSpeedMps: 0 },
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
  unitSystem = 'metric',
}: GarageModalProps) {
  const [tab, setTab] = useState<GarageTab>('bikes');
  const [posture, setPosture] = useState<GaragePosture>('cruise');
  const [liveAngles, setLiveAngles] = useState<RiderJointAngles | null>(null);
  const postureRef = useRef<GaragePosture>('cruise');
  postureRef.current = posture;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<CyclistRig3D | null>(null);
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
        shadowMapSize: 512,
        toneMappingExposure: 1.15,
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

    const camera = new THREE.PerspectiveCamera(36, w / Math.max(1, h), 0.1, 40);
    camera.position.set(0, 1.32, 3.65);
    camera.lookAt(0, 0.76, 0);

    // Showroom studio lighting
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.25));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4, 6, 4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.1);
    rimLight.position.set(-4, 3, -3);
    scene.add(rimLight);

    // Subtle circular showroom plinth
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.24, 0.08, 40),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.32, metalness: 0.6 }),
    );
    plinth.position.y = -0.04;
    plinth.receiveShadow = true;
    scene.add(plinth);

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
      wheel += (spec.wheelSpeedMps / WHEEL_OUTER_RADIUS_M) * dt;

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
      rigRef.current?.dispose();
      rigRef.current = null;
      sceneRef.current = null;
      disposeObject3D(scene);
      teardownRenderer(renderer);
    };
  }, [open]);

  // Hot-swap preview rig smoothly whenever loadout changes
  useEffect(() => {
    if (!open || !sceneRef.current) return;
    const scene = sceneRef.current;
    if (rigRef.current) {
      scene.remove(rigRef.current.root);
      rigRef.current.dispose();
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
  }, [open, loadout.bikeId, loadout.wheelsetId, loadout.apparelId, loadout.styleId]);

  // Sample live joint angles cleanly at ~8 Hz while Garage is open
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      const angles = rigRef.current?.getLastPose?.()?.jointAngles;
      if (angles) setLiveAngles(angles);
    }, 125);
    return () => clearInterval(timer);
  }, [open]);

  const resolved = resolveLoadout(loadout);
  const activePhoto = resolved.style.proPhotos[0];

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      panelClassName="garage-modal"
      title="Garage"
      subtitle="Customize your frame, wheelset, and kit — drag the preview to inspect 360°."
    >
      {hasCustomGlb && (
        <div className="alert-box warn">
          A custom <strong>.GLB</strong> model is currently overriding the road rider. Reset it in{' '}
          <strong>Route / Video</strong> to see your Garage build on the road.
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
          </div>

          <div className="garage-items-list">
            {tab === 'bikes' &&
              BIKE_CATALOG.map((item) => {
                const selected = loadout.bikeId === item.id;
                return (
                  <button
                    key={item.id}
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

            {tab === 'apparel' &&
              APPAREL_CATALOG.map((item) => {
                const selected = loadout.apparelId === item.id;
                return (
                  <button
                    key={item.id}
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
