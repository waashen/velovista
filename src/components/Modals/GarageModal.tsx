import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Bike, Check, CircleDot, Shirt } from 'lucide-react';
import type { RiderLoadout } from '../../types/ride';
import {
  APPAREL_CATALOG,
  BIKE_CATALOG,
  WHEELSET_CATALOG,
  resolveLoadout,
} from '../../data/garageCatalog';
import {
  WHEEL_OUTER_RADIUS_M,
  createConfiguredRenderer,
  createCyclistRig3D,
  disposeObject3D,
  teardownRenderer,
  type CyclistRig3D,
} from '../../engine3d';
import { ModalShell } from './ModalShell';

interface GarageModalProps {
  open: boolean;
  onClose: () => void;
  loadout: RiderLoadout;
  onChangeLoadout: (next: RiderLoadout) => void;
  hasCustomGlb?: boolean;
}

type GarageTab = 'bikes' | 'wheels' | 'apparel';

function toCssHex(num: number): string {
  return `#${num.toString(16).padStart(6, '0')}`;
}

export function GarageModal({
  open,
  onClose,
  loadout,
  onChangeLoadout,
  hasCustomGlb,
}: GarageModalProps) {
  const [tab, setTab] = useState<GarageTab>('bikes');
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
    let crank = 0;
    let wheel = 0;

    const animate = (now: number) => {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      elapsed += dt;
      if (!draggingRef.current) {
        yawRef.current += dt * 0.35;
      }
      crank += (82 / 60) * Math.PI * 2 * dt;
      wheel += (2.4 / WHEEL_OUTER_RADIUS_M) * dt;

      if (rigRef.current) {
        rigRef.current.root.rotation.y = yawRef.current;
        rigRef.current.update(dt, {
          crankAngle: crank,
          wheelAngle: wheel,
          cadenceRpm: 82,
          powerW: 180,
          ftpW: 220,
          gradePct: 0,
          leanRad: 0,
          drafting: false,
          elapsedTime: elapsed,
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
    });
    nextRig.root.rotation.y = yawRef.current;
    scene.add(nextRig.root);
    rigRef.current = nextRig;
  }, [open, loadout.bikeId, loadout.wheelsetId, loadout.apparelId]);

  const resolved = resolveLoadout(loadout);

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
          <div className="garage-loadout-summary">
            <span>{resolved.bike.name}</span>
            <span>•</span>
            <span>{resolved.wheelset.name}</span>
            <span>•</span>
            <span>{resolved.apparel.name}</span>
          </div>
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
                        <span className="garage-badge">{item.badge}</span>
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
