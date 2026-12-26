import { Zap } from 'lucide-react';

export interface SimInlineStripProps {
  simPowerW: number;
  boostActive: boolean;
  onChangeSimPower: (watts: number) => void;
  onTriggerSprintBoost: () => void;
}

export function SimInlineStrip({
  simPowerW,
  boostActive,
  onChangeSimPower,
  onTriggerSprintBoost,
}: SimInlineStripProps) {
  return (
    <div className="sim-inline-strip glass-card">
      <span className="sim-badge">SIM</span>
      <input
        type="range"
        min={0}
        max={450}
        step={5}
        value={simPowerW}
        onChange={(e) => onChangeSimPower(Number(e.target.value))}
        aria-label="Desk simulator watts"
      />
      <span className="mono">{simPowerW}W</span>
      <button
        className={`sim-boost-btn ${boostActive ? 'active' : ''}`}
        onClick={onTriggerSprintBoost}
        title="5-second sprint burst [B]"
      >
        <Zap size={13} /> Boost [B]
      </button>
    </div>
  );
}
