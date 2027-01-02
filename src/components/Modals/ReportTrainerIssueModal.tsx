import { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Mail,
  Send,
  X,
} from 'lucide-react';
import type { ControlMode, TrainerTelemetry } from '../../types/ride';
import {
  buildTrainerDiagnostics,
  submitTrainerIssueReport,
  type TrainerIssueCategory,
} from '../../services/opsClient';
import { TurnstileField } from '../TurnstileField';

interface ReportTrainerIssueModalProps {
  open: boolean;
  onClose: () => void;
  telemetry: TrainerTelemetry;
  controlMode: ControlMode;
  onNotify?: (title: string, subtitle: string, type?: 'info' | 'pb' | 'segment') => void;
}

const CATEGORY_OPTIONS: Array<{ value: TrainerIssueCategory; label: string }> = [
  { value: 'pairing', label: 'Pairing / Trainer Not Found' },
  { value: 'erg_resistance', label: 'ERG / Resistance Control' },
  { value: 'virtual_shifting', label: 'Virtual Shifting / Grade Feel' },
  { value: 'dropout', label: 'Disconnect / Signal Dropout' },
  { value: 'telemetry', label: 'Power / Cadence / HR Reading' },
  { value: 'other', label: 'Other Trainer Issue' },
];

export function ReportTrainerIssueModal({
  open,
  onClose,
  telemetry,
  controlMode,
  onNotify,
}: ReportTrainerIssueModalProps) {
  const [trainerModel, setTrainerModel] = useState(telemetry.deviceName ?? '');
  const [category, setCategory] = useState<TrainerIssueCategory>(
    telemetry.lastError ? 'pairing' : 'erg_resistance',
  );
  const [description, setDescription] = useState(telemetry.lastError ?? '');
  const [replyEmail, setReplyEmail] = useState('');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileReset, setTurnstileReset] = useState(0);

  const handleTurnstileToken = useCallback((token: string) => {
    setTurnstileToken(token);
  }, []);

  const diagnostics = useMemo(
    () => buildTrainerDiagnostics(telemetry, { controlMode }),
    [
      telemetry.deviceName,
      telemetry.protocol,
      telemetry.connected,
      telemetry.controlPointReady,
      telemetry.supportedPowerRange,
      telemetry.hrConnected,
      telemetry.hrDeviceName,
      telemetry.simModeActive,
      telemetry.lastError,
      controlMode,
    ],
  );

  if (!open) return null;

  const diagnosticsJson = JSON.stringify(diagnostics, null, 2);

  const handleCopyDiagnostics = async () => {
    try {
      await navigator.clipboard.writeText(diagnosticsJson);
      setCopied(true);
      onNotify?.('Diagnostics Copied', 'Paste into an email or Discord message', 'info');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('Copy Failed', 'Select and copy the diagnostics preview manually', 'info');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (description.trim().length < 5) {
      setErrorMsg('Please add a brief description of what happened (at least 5 characters).');
      return;
    }

    setSubmitting(true);
    const result = await submitTrainerIssueReport({
      trainerModel: trainerModel.trim() || undefined,
      category,
      description: description.trim(),
      replyEmail: replyEmail.trim() || undefined,
      turnstileToken: turnstileToken || undefined,
      diagnostics,
    });
    setSubmitting(false);
    setTurnstileToken('');
    setTurnstileReset((v) => v + 1);

    if (!result.ok) {
      setErrorMsg(result.error ?? 'Could not submit report right now.');
      return;
    }

    setSubmitted(true);
    onNotify?.('Trainer Report Sent', 'Thank you for helping improve BLE compatibility', 'pb');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel glass-card"
        role="dialog"
        aria-modal="true"
        aria-label="Report Trainer Issue"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={18} className="text-amber" />
              <span>Report Trainer Issue</span>
            </h2>
            <p className="modal-sub">
              Browser version and BLE device/protocol diagnostics are attached automatically.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={20} />
          </button>
        </div>

        {submitted ? (
          <div className="settings-section-stack">
            <div className="alert-box" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <CheckCircle2 size={20} className="text-emerald" />
              <div>
                <strong>Thanks — report received!</strong>
                <div style={{ fontSize: 12.5, color: '#cbd5e1', marginTop: 3 }}>
                  We&apos;ll use your trainer diagnostics to improve Bluetooth FTMS compatibility
                  across smart-trainer brands.
                </div>
              </div>
            </div>
            <div className="inline-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        ) : (
          <form className="settings-section-stack" onSubmit={(e) => void handleSubmit(e)}>
            {errorMsg && <div className="alert-box error">{errorMsg}</div>}

            <div className="strava-config-grid">
              <label className="strava-field">
                <span>Issue Category</span>
                <select
                  className="text-input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TrainerIssueCategory)}
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="strava-field">
                <span>Trainer Brand / Model</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="e.g. Wahoo KICKR Core, Tacx Flux 2, Elite Direto"
                  value={trainerModel}
                  onChange={(e) => setTrainerModel(e.target.value)}
                />
              </label>
            </div>

            <label className="strava-field">
              <span>What happened?</span>
              <textarea
                className="strava-description-input"
                placeholder="Describe what you saw (e.g. trainer connects but ERG watts stay stuck at 0W on Chrome macOS)."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </label>

            <label className="strava-field">
              <span>Reply Email (optional — if you want a follow-up)</span>
              <input
                type="email"
                className="text-input"
                placeholder="you@example.com"
                value={replyEmail}
                onChange={(e) => setReplyEmail(e.target.value)}
              />
            </label>

            <div className="settings-card" style={{ padding: '10px 12px', gap: 8 }}>
              <button
                type="button"
                className="settings-disclosure-btn"
                aria-expanded={showDiagnostics}
                onClick={() => setShowDiagnostics((v) => !v)}
              >
                <span className="settings-card-title" style={{ fontSize: 12.5 }}>
                  Auto-Captured Diagnostics ({diagnostics.protocol ?? 'No Trainer'} · BLE{' '}
                  {diagnostics.bleSupported ? 'Yes' : 'No'})
                </span>
                {showDiagnostics ? (
                  <ChevronDown size={15} className="muted" />
                ) : (
                  <ChevronRight size={15} className="muted" />
                )}
              </button>

              {showDiagnostics && (
                <pre
                  className="mono"
                  style={{
                    margin: 0,
                    padding: 10,
                    borderRadius: 8,
                    background: 'rgba(2, 6, 23, 0.72)',
                    border: '1px solid rgba(148, 163, 184, 0.16)',
                    fontSize: 11,
                    lineHeight: 1.45,
                    color: '#cbd5e1',
                    overflowX: 'auto',
                    maxHeight: 180,
                  }}
                >
                  {diagnosticsJson}
                </pre>
              )}
            </div>

            <TurnstileField
              action="trainer_report"
              resetKey={turnstileReset}
              onTokenChange={handleTurnstileToken}
            />

            <div
              className="inline-row"
              style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
            >
              <div className="inline-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void handleCopyDiagnostics()}
                >
                  <Copy size={13} /> {copied ? 'Copied!' : 'Copy Diagnostics'}
                </button>
                <a
                  className="btn btn-outline btn-sm"
                  href={`mailto:support@velotorq.com?subject=${encodeURIComponent(
                    `VeloTorq Trainer Report (${category})`,
                  )}&body=${encodeURIComponent(`${description}\n\n---\n${diagnosticsJson}`)}`}
                >
                  <Mail size={13} /> Email Support
                </a>
              </div>

              <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
                <Send size={13} /> {submitting ? 'Sending…' : 'Submit Report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default ReportTrainerIssueModal;
