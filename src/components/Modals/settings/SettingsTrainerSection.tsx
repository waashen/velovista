import { AlertTriangle, Bluetooth, CheckCircle2, HeartPulse, Laptop, Unplug, Zap } from 'lucide-react';
import type { RiderSettings, TrainerTelemetry } from '../../../types/ride';
import { TrainerBluetoothManager } from '../../../services/trainerBluetooth';

export interface SettingsModalTrainerProps {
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
}

interface SettingsTrainerSectionProps {
  settings: RiderSettings;
  onUpdateSettings: (next: RiderSettings) => void;
  trainer?: SettingsModalTrainerProps;
  onOpenReportIssue?: () => void;
}

export function SettingsTrainerSection({
  settings,
  onUpdateSettings,
  trainer,
  onOpenReportIssue,
}: SettingsTrainerSectionProps) {
  const btSupported = TrainerBluetoothManager.isSupported();

  return (
    <div className="settings-section-stack">
      {trainer && (
        <div className="settings-card">
          <div className="settings-card-header">
            <div>
              <h3 className="settings-card-title">Bluetooth Sensors</h3>
              <p className="settings-card-desc">
                Connect via Web Bluetooth (FTMS 0x1826) for automatic ERG &amp; virtual shifting.
              </p>
            </div>
            {onOpenReportIssue && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={onOpenReportIssue}
              >
                <AlertTriangle size={13} /> Report Trainer Issue
              </button>
            )}
          </div>

          {!btSupported && (
            <div className="alert-box warn">
              Web Bluetooth isn&apos;t available in this browser. Use desktop{' '}
              <strong>Chrome</strong>, <strong>Edge</strong>, or <strong>Brave</strong> for live
              smart trainer pairing. Desk Simulator works everywhere!
            </div>
          )}

          {trainer.telemetry.lastError && (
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
              <span>{trainer.telemetry.lastError}</span>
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

          <div className="device-row">
            <div className="device-info">
              <Bluetooth size={20} className={trainer.telemetry.connected ? 'text-sky' : 'muted'} />
              <div>
                <div className="device-name">
                  {trainer.telemetry.connected
                    ? trainer.telemetry.deviceName
                    : 'Smart Trainer (FTMS / Power)'}
                </div>
                <div className="device-status">
                  {trainer.telemetry.connected
                    ? `Connected · ${trainer.telemetry.protocol} ${trainer.telemetry.controlPointReady ? '· Resistance Control Ready' : '· Read-Only'}`
                    : 'Wahoo KICKR, Tacx, Zwift Hub, Saris, Elite, etc.'}
                </div>
              </div>
            </div>
            {trainer.telemetry.connected ? (
              <button className="btn btn-outline btn-sm" onClick={trainer.onDisconnect}>
                <Unplug size={15} /> Disconnect
              </button>
            ) : (
              <button
                className="btn btn-primary btn-sm"
                disabled={!btSupported || trainer.connecting}
                onClick={trainer.onConnectTrainer}
              >
                <Bluetooth size={15} /> {trainer.connecting ? 'Pairing…' : 'Pair Trainer'}
              </button>
            )}
          </div>

          <div className="device-row">
            <div className="device-info">
              <HeartPulse
                size={20}
                className={trainer.telemetry.hrConnected ? 'text-rose' : 'muted'}
              />
              <div>
                <div className="device-name">
                  {trainer.telemetry.hrConnected
                    ? trainer.telemetry.hrDeviceName
                    : 'Heart Rate Monitor (Optional)'}
                </div>
                <div className="device-status">
                  {trainer.telemetry.hrConnected
                    ? `Live HR: ${trainer.telemetry.heartRateBpm ?? '--'} BPM`
                    : 'Bluetooth chest strap or optical armband (0x180D)'}
                </div>
              </div>
            </div>
            <button
              className="btn btn-outline btn-sm"
              disabled={!btSupported || trainer.telemetry.hrConnected}
              onClick={trainer.onConnectHr}
            >
              {trainer.telemetry.hrConnected ? (
                <>
                  <CheckCircle2 size={15} /> Paired
                </>
              ) : (
                'Pair HR'
              )}
            </button>
          </div>
        </div>
      )}

      {trainer && (
        <div className="settings-card sim-box">
          <div className="sim-box-header">
            <div className="device-info">
              <Laptop
                size={20}
                className={trainer.telemetry.simModeActive ? 'text-emerald' : 'muted'}
              />
              <div>
                <div className="device-name">Desk Simulator Mode</div>
                <div className="device-status">
                  Test speed sync, hills, ghost drafting, and sprint arches without a trainer.
                </div>
              </div>
            </div>
            <button
              type="button"
              className={`tiny-toggle large ${trainer.telemetry.simModeActive ? 'on' : ''}`}
              onClick={() => trainer.onToggleSim(!trainer.telemetry.simModeActive)}
            >
              {trainer.telemetry.simModeActive ? 'ACTIVE' : 'OFF'}
            </button>
          </div>

          {trainer.telemetry.simModeActive && (
            <div className="sim-sliders">
              <label className="slider-row">
                <div className="slider-labels">
                  <span>Simulated Power</span>
                  <strong className="mono">{trainer.simPowerW} W</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={500}
                  step={5}
                  value={trainer.simPowerW}
                  onChange={(e) => trainer.onChangeSimPower(Number(e.target.value))}
                />
              </label>

              <label className="slider-row">
                <div className="slider-labels">
                  <span>Simulated Cadence</span>
                  <strong className="mono">{trainer.simCadenceRpm} RPM</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={1}
                  value={trainer.simCadenceRpm}
                  onChange={(e) => trainer.onChangeSimCadence(Number(e.target.value))}
                />
              </label>

              <button
                type="button"
                className={`btn btn-sprint ${trainer.sprintBoostActive ? 'active' : ''}`}
                onClick={trainer.onTriggerSprintBoost}
              >
                <Zap size={16} />
                {trainer.sprintBoostActive
                  ? 'SPRINT BOOST ACTIVE (+180W)'
                  : 'Trigger 5s Sprint Boost [B]'}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="settings-card">
        <div className="settings-card-header">
          <div>
            <h3 className="settings-card-title">Ride &amp; Slope Feel</h3>
            <p className="settings-card-desc">
              Tune gradient resistance feel and smart-trainer auto-pause behavior.
            </p>
          </div>
        </div>

        <label className="slider-row">
          <div className="slider-labels">
            <span>Trainer Difficulty (lower = less shifting on steep climbs)</span>
            <strong className="mono">{settings.trainerDifficultyPct}%</strong>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={settings.trainerDifficultyPct}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                trainerDifficultyPct: Number(e.target.value),
              })
            }
          />
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={Boolean(settings.autoPauseEnabled)}
            onChange={(e) =>
              onUpdateSettings({ ...settings, autoPauseEnabled: e.target.checked })
            }
          />
          <span>Auto-Pause when pedaling stops (Smart Trainer)</span>
        </label>
      </div>
    </div>
  );
}
