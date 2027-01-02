import { Bluetooth, Compass, Film, Play } from 'lucide-react';

export interface WelcomeHeroOverlayProps {
  routeName: string;
  simModeActive: boolean;
  onStartRide: () => void;
  onOpenTrainerModal: () => void;
  onOpenRouteModal: () => void;
  onStartQuickTour?: () => void;
  onToggleQuickTour?: () => void;
  tourActive?: boolean;
}

export function WelcomeHeroOverlay({
  routeName,
  simModeActive,
  onStartRide,
  onOpenTrainerModal,
  onOpenRouteModal,
  onStartQuickTour,
  onToggleQuickTour,
  tourActive = false,
}: WelcomeHeroOverlayProps) {
  const handleTourClick = onToggleQuickTour ?? onStartQuickTour;

  return (
    <div className="welcome-hero">
      <div className="hero-card glass-card">
        <div className="hero-eyebrow">READY TO RIDE</div>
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
        {handleTourClick && (
          <button
            type="button"
            className={`btn hero-tour-btn ${tourActive ? 'active' : ''}`}
            aria-pressed={tourActive}
            onClick={handleTourClick}
          >
            <Compass size={16} />
            <span>{tourActive ? 'End Quick Tour' : 'Quick Tour'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
