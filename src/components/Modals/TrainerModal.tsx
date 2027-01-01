import { AlertTriangle, Bluetooth, CheckCircle2, HeartPulse, Laptop, Unplug, X, Zap } from 'lucide-react';
import type { TrainerTelemetry } from '../../types/ride';
import { TrainerBluetoothManager } from '../../services/trainerBluetooth';

interface TrainerModalProps {
  open: boolean;
  onClose: () => void;
  telemetry: TrainerTelemetry;
  connecting: boolean;
  onConnectTrainer: () => void;
  onConnectHr: () => void;
  onDisconnect: () => void;
  onToggleSim: (enabled: boolean) => void;
  simPowerW: number;
  onChangeSimPower: (w: number) => void;
  simCadenceRpm: number;
  onChangeSimCadence: (rpm: number) => void;
  onTriggerSprintBoost: () => void;
  sprintBoostActive: boolean;
  onOpenReportIssue?: () => void;
}

export function TrainerModal({
  open,
  onClose,
  telemetry,
  connecting,
  onConnectTrainer,
  onConnectHr,
  onDisconnect,
  onToggleSim,
  simPowerW,
  onChangeSimPower,
  simCadenceRpm,
  onChangeSimCadence,
  onTriggerSprintBoost,
  sprintBoostActive,
  onOpenReportIssue,
}: TrainerModalProps) {
  if (!open) return null;
  const btSupported = TrainerBluetoothManager.isSupported();

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel glass-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Smart Trainer & Desk Simulator</h2>
            <p className="modal-sub">
              Connect via Web Bluetooth (FTMS 0x1826) for automatic ERG & virtual shifting.
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={20} />
          </button>
        </div>

        {!btSupported && (
          <div className="alert-box warn">
            Web Bluetooth isn&apos;t available in this browser. Use desktop <strong>Chrome</strong>,{' '}
            <strong>Edge</strong>, or <strong>Brave</strong> for live smart trainer pairing. Desk
            Simulator works everywhere!
          </div>
        )}

        {telemetry.lastError && (
          <div
            className="alert-box error"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <span>{telemetry.lastError}</span>
            {onOpenReportIssue && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={onOpenReportIssue}
              >
                <AlertTriangle size={13} /> Report Issue
              </button>
            )}
          </div>
        )}

        <div className="modal-section">
          <div className="device-row">
            <div className="device-info">
              <Bluetooth size={20} className={telemetry.connected ? 'text-sky' : 'muted'} />
              <div>
                <div className="device-name">
                  {telemetry.connected ? telemetry.deviceName : 'Smart Trainer (FTMS / Power)'}
                </div>
                <div className="device-status">
                  {telemetry.connected
                    ? `Connected · ${telemetry.protocol} ${telemetry.controlPointReady ? '· Resistance Control Ready' : '· Read-Only'}`
                    : 'Wahoo KICKR, Tacx, Zwift Hub, Saris, Elite, etc.'}
                </div>
              </div>
            </div>
            {telemetry.connected ? (
              <button className="btn btn-outline" onClick={onDisconnect}>
                <Unplug size={16} /> Disconnect
              </button>
            ) : (
              <button
                className="btn btn-primary"
                disabled={!btSupported || connecting}
                onClick={onConnectTrainer}
              >
                <Bluetooth size={16} /> {connecting ? 'Pairing…' : 'Pair Trainer'}
              </button>
            )}
          </div>

          <div className="device-row">
            <div className="device-info">
              <HeartPulse size={20} className={telemetry.hrConnected ? 'text-rose' : 'muted'} />
              <div>
                <div className="device-name">
                  {telemetry.hrConnected ? telemetry.hrDeviceName : 'Heart Rate Monitor (Optional)'}
                </div>
                <div className="device-status">
                  {telemetry.hrConnected
                    ? `Live HR: ${telemetry.heartRateBpm ?? '--'} BPM`
                    : 'Bluetooth chest strap or optical armband (0x180D)'}
                </div>
              </div>
            </div>
            <button
              className="btn btn-outline"
              disabled={!btSupported || telemetry.hrConnected}
              onClick={onConnectHr}
            >
              {telemetry.hrConnected ? (
                <>
                  <CheckCircle2 size={16} /> Paired
                </>
              ) : (
                'Pair HR'
              )}
            </button>
          </div>
        </div>

        <div className="modal-section sim-box">
          <div className="sim-box-header">
            <div className="device-info">
              <Laptop size={20} className={telemetry.simModeActive ? 'text-emerald' : 'muted'} />
              <div>
                <div className="device-name">Desk Simulator Mode</div>
                <div className="device-status">
                  Test video speed sync, hills, ghost drafting, and sprint arches without getting on the bike.
                </div>
              </div>
            </div>
            <button
              className={`tiny-toggle large ${telemetry.simModeActive ? 'on' : ''}`}
              onClick={() => onToggleSim(!telemetry.simModeActive)}
            >
              {telemetry.simModeActive ? 'ACTIVE' : 'OFF'}
            </button>
          </div>

          {telemetry.simModeActive && (
            <div className="sim-sliders">
              <label className="slider-row">
                <div className="slider-labels">
                  <span>Simulated Power</span>
                  <strong className="mono">{simPowerW} W</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={500}
                  step={5}
                  value={simPowerW}
                  onChange={(e) => onChangeSimPower(Number(e.target.value))}
                />
              </label>

              <label className="slider-row">
                <div className="slider-labels">
                  <span>Simulated Cadence</span>
                  <strong className="mono">{simCadenceRpm} RPM</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={1}
                  value={simCadenceRpm}
                  onChange={(e) => onChangeSimCadence(Number(e.target.value))}
                />
              </label>

              <button
                className={`btn btn-sprint ${sprintBoostActive ? 'active' : ''}`}
                onClick={onTriggerSprintBoost}
              >
                <Zap size={16} />
                {sprintBoostActive ? 'SPRINT BOOST ACTIVE (+180W)' : 'Trigger 5s Sprint Boost [B]'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
