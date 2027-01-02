import type { ControlMode, TrainerTelemetry } from '../types/ride';

export type FunnelEventName =
  | 'landing_view'
  | 'cockpit_launch'
  | 'email_to_laptop'
  | 'waitlist_signup'
  | 'trainer_pair_success'
  | 'trainer_pair_error'
  | 'pwa_install'
  | 'trainer_issue_report'
  | 'trial_start'
  | 'upgrade_click'
  | 'subscription_pause';

export type WaitlistSource = 'mobile_laptop_link' | 'beta_waitlist' | 'app_banner';

export type TrainerIssueCategory =
  | 'pairing'
  | 'erg_resistance'
  | 'virtual_shifting'
  | 'dropout'
  | 'telemetry'
  | 'other';

export interface TrainerDiagnosticsSnapshot {
  appVersion: string;
  capturedAtIso: string;
  path: string;
  userAgent: string;
  platform: string;
  bleSupported: boolean;
  online: boolean;
  deviceName: string | null;
  protocol: TrainerTelemetry['protocol'];
  connected: boolean;
  controlPointReady: boolean;
  supportedPowerRange: TrainerTelemetry['supportedPowerRange'] | null;
  hrConnected: boolean;
  hrDeviceName: string | null;
  simModeActive: boolean;
  controlMode?: ControlMode;
  lastError: string | null;
}

export interface WaitlistResult {
  ok: boolean;
  saved: boolean;
  emailed: boolean;
  error?: string;
}

export interface TrainerReportPayload {
  trainerModel?: string;
  category: TrainerIssueCategory;
  description: string;
  replyEmail?: string;
  turnstileToken?: string;
  diagnostics: TrainerDiagnosticsSnapshot;
}

export interface TrainerReportResult {
  ok: boolean;
  saved: boolean;
  error?: string;
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

function isDoNotTrackEnabled(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { msDoNotTrack?: string };
  const win = typeof window !== 'undefined' ? (window as Window & { doNotTrack?: string }) : undefined;
  return nav.doNotTrack === '1' || win?.doNotTrack === '1' || nav.msDoNotTrack === '1';
}

export function trackFunnelEvent(
  event: FunnelEventName,
  props?: Record<string, string | number | boolean | null>,
  options?: { oncePerSessionKey?: string; fetchFn?: typeof fetch },
): void {
  if (isDoNotTrackEnabled()) return;
  if (typeof window === 'undefined' && !options?.fetchFn) return;

  if (options?.oncePerSessionKey && typeof sessionStorage !== 'undefined') {
    const key = `velotorq.funnel.${options.oncePerSessionKey}`;
    try {
      if (sessionStorage.getItem(key) === '1') return;
      sessionStorage.setItem(key, '1');
    } catch {
      // Continue without deduplication if storage is unavailable
    }
  }

  const fetchImpl = options?.fetchFn ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) return;

  const body = JSON.stringify({
    event,
    path: typeof window !== 'undefined' ? window.location.pathname : '/',
    bleSupported: isWebBluetoothSupported(),
    ...(props ? { props } : {}),
  });

  try {
    void Promise.resolve(
      fetchImpl('/ops/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }),
    ).catch(() => {
      // Analytics must never interrupt rides or offline usage
    });
  } catch {
    // Swallow synchronous fetch errors
  }
}

export async function submitWaitlistSignup(
  input: {
    email: string;
    source: WaitlistSource;
    bleSupported?: boolean;
    referrer?: string;
    turnstileToken?: string;
  },
  fetchFn: typeof fetch = fetch,
): Promise<WaitlistResult> {
  const email = input.email.trim();
  if (!email) {
    return { ok: false, saved: false, emailed: false, error: 'Please enter an email address.' };
  }

  try {
    const turnstileToken = input.turnstileToken?.trim();
    const res = await fetchFn('/billing/waitlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        source: input.source,
        bleSupported: input.bleSupported ?? isWebBluetoothSupported(),
        referrer:
          input.referrer ??
          (typeof document !== 'undefined' && document.referrer ? document.referrer.slice(0, 250) : ''),
        ...(turnstileToken ? { turnstileToken } : {}),
      }),
    });

    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      saved?: boolean;
      emailed?: boolean;
      error?: string;
    } | null;

    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        saved: false,
        emailed: false,
        error: data?.error || `Unable to save your email right now (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      saved: Boolean(data.saved),
      emailed: Boolean(data.emailed),
    };
  } catch {
    return {
      ok: false,
      saved: false,
      emailed: false,
      error: 'Network error. Please try again or copy the link directly.',
    };
  }
}

export function buildTrainerDiagnostics(
  telemetry: TrainerTelemetry,
  extra?: { controlMode?: ControlMode },
): TrainerDiagnosticsSnapshot {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  return {
    appVersion: '1.2.0',
    capturedAtIso: new Date().toISOString(),
    path: typeof window !== 'undefined' ? window.location.pathname : '/app',
    userAgent: nav?.userAgent ?? 'unknown',
    platform: nav?.platform ?? 'unknown',
    bleSupported: isWebBluetoothSupported(),
    online: nav?.onLine ?? true,
    deviceName: telemetry.deviceName,
    protocol: telemetry.protocol,
    connected: telemetry.connected,
    controlPointReady: telemetry.controlPointReady,
    supportedPowerRange: telemetry.supportedPowerRange ?? null,
    hrConnected: telemetry.hrConnected,
    hrDeviceName: telemetry.hrDeviceName,
    simModeActive: telemetry.simModeActive,
    ...(extra?.controlMode ? { controlMode: extra.controlMode } : {}),
    lastError: telemetry.lastError,
  };
}

export async function submitTrainerIssueReport(
  payload: TrainerReportPayload,
  fetchFn: typeof fetch = fetch,
): Promise<TrainerReportResult> {
  try {
    const turnstileToken = payload.turnstileToken?.trim();
    const bodyPayload: TrainerReportPayload = {
      trainerModel: payload.trainerModel,
      category: payload.category,
      description: payload.description,
      replyEmail: payload.replyEmail,
      diagnostics: payload.diagnostics,
      ...(turnstileToken ? { turnstileToken } : {}),
    };
    const res = await fetchFn('/ops/trainer-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
    });

    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      saved?: boolean;
      error?: string;
    } | null;

    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        saved: false,
        error: data?.error || `Failed to submit report (HTTP ${res.status}).`,
      };
    }

    trackFunnelEvent(
      'trainer_issue_report',
      {
        category: payload.category,
        protocol: payload.diagnostics.protocol ?? 'none',
      },
      { fetchFn },
    );

    return { ok: true, saved: Boolean(data.saved) };
  } catch {
    return {
      ok: false,
      saved: false,
      error: 'Network error. You can copy diagnostics or email support@velotorq.com.',
    };
  }
}
