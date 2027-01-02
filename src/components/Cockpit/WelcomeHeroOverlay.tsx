import { Bluetooth, Compass, Film, Play } from 'lucide-react';

export interface WelcomeHeroOverlayProps {
  routeName: string;
  simModeActive: boolean;
  onStartRide: () => void;
  onOpenTrainerModal: () => void;
  onOpenRouteModal: () => void;
  onStartQuickTour?: () => void;
  tourActive?: boolean;
}

export function WelcomeHeroOverlay({
  routeName,
  simModeActive,
  onStartRide,
  onOpenTrainerModal,
  onOpenRouteModal,
  onStartQuickTour,
  tourActive = false,
}: WelcomeHeroOverlayProps) {
  return (
    <div className="welcome-hero">
      <div className="hero-card glass-card">
        <div className="hero-eyebrow-row">
          <div className="hero-eyebrow">READY TO RIDE</div>
          {onStartQuickTour && !tourActive && (
            <button
              type="button"
              className="hero-tour-btn"
              onClick={onStartQuickTour}
            >
              <Compass size={12} />
              <span>Quick Tour</span>
            </button>
          )}
        </div>
        <h1>{routeName}</h1>
        <p className="hero-sub">
          {simModeActive
            ? 'Desk Sim active. Pair a trainer or start cruising now.'
            : 'Virtual shifting & automatic ERG power ready.'}
        </p>
        <button className="btn btn-primary hero-start-btn" onClick={onStartRide}>
          <Play size={16} /> Start Ride {simModeActive ? '(Sim)' : ''}
        </button>
        <div className="hero-actions-row">
          <button className="btn btn-outline btn-sm" onClick={onOpenTrainerModal}>
            <Bluetooth size={14} /> Pair Trainer
          </button>
          <button className="btn btn-outline btn-sm" onClick={onOpenRouteModal}>
            <Film size={14} /> Route
          </button>
        </div>
      </div>
    </div>
  );
}
