import { Bluetooth, Film, Play } from 'lucide-react';

export interface WelcomeHeroOverlayProps {
  routeName: string;
  simModeActive: boolean;
  onStartRide: () => void;
  onOpenTrainerModal: () => void;
  onOpenRouteModal: () => void;
}

export function WelcomeHeroOverlay({
  routeName,
  simModeActive,
  onStartRide,
  onOpenTrainerModal,
  onOpenRouteModal,
}: WelcomeHeroOverlayProps) {
  return (
    <div className="welcome-hero">
      <div className="hero-card glass-card">
        <div className="hero-eyebrow">SMART TRAINER · ZERO-SHIFTING COCKPIT</div>
        <h1>{routeName}</h1>
        <p>
          Speed-synced POV cruising with automatic <strong>ERG target watts</strong> and{' '}
          <strong>24-speed keyboard virtual shifting</strong>. Leave your bike in one quiet gear.
        </p>
        <div className="hero-actions">
          <button className="btn btn-primary btn-lg" onClick={onStartRide}>
            <Play size={18} /> Start Ride {simModeActive ? '(Desk Sim)' : ''}
          </button>
          <button className="btn btn-outline btn-lg" onClick={onOpenTrainerModal}>
            <Bluetooth size={18} /> Pair Smart Trainer
          </button>
          <button className="btn btn-outline btn-lg" onClick={onOpenRouteModal}>
            <Film size={18} /> Choose Video / Route
          </button>
        </div>
        <div className="hero-hints">
          <span>[Space] Start / Pause</span>
          <span>[M] SIM ↔ ERG</span>
          <span>[↑/↓] Shift</span>
          <span>[1–5] Power Zones</span>
          <span>[B] Sprint Boost</span>
          <span>[C] Camera View</span>
          <span>[R] Route Map</span>
          <span>[F] Fullscreen</span>
        </div>
      </div>
    </div>
  );
}
