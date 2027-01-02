import type { RideSummary, RiderSettings, RouteDefinition, UnitSystem } from '../../types/ride';
import { formatClock } from '../../utils/format';
import {
  formatDistance,
  formatElevation,
  formatSpeedValue,
  speedUnitLabel,
} from '../../utils/units';
import { exportRideToFit } from './fitExporter';
import { configureRuntimeTurnstileSiteKey, configureSentryDsn } from '../sentryClient';

export const VELOTORQ_APP_URL = 'https://velotorq.com/';
export const STRAVA_WORKER_ORIGIN = 'https://velotorq.com';

export const STRAVA_SESSION_KEY = 'velotorq.strava.session.v1';
const LEGACY_STRAVA_SESSION_KEY = 'velovista.strava.session.v1';
export const STRAVA_OAUTH_STATE_KEY = 'velotorq.strava.oauth_state.v1';
export const STRAVA_AUTHORIZE_URL = 'https://www.strava.com/oauth/authorize';
export const STRAVA_UPLOADS_URL = 'https://www.strava.com/api/v3/uploads';
export const STRAVA_MANUAL_UPLOAD_URL = 'https://www.strava.com/upload/select';
export const STRAVA_API_SETTINGS_URL = 'https://www.strava.com/settings/api';
export const STRAVA_REFRESH_BUFFER_SEC = 120;

export interface StravaConfig {
  clientId: string;
  proxyUrl: string;
}

export interface StravaAthlete {
  id: number;
  firstname?: string;
  lastname?: string;
  username?: string;
  profile_medium?: string;
}

export interface StravaSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  tokenType?: string;
  athlete?: StravaAthlete | null;
}

export interface StravaProxyHealth {
  ok: boolean;
  service?: string;
  configured: boolean;
  clientId?: string;
  sentryDsn?: string;
  error?: string;
}

export interface StravaCallbackParams {
  code: string | null;
  state: string | null;
  scope: string | null;
  error: string | null;
}

export type StravaUploadPhase = 'exporting' | 'uploading' | 'processing' | 'synced' | 'error';

export interface StravaUploadProgress {
  phase: StravaUploadPhase;
  message: string;
  uploadId?: number;
  activityId?: number;
}

export interface StravaUploadResult {
  uploadId: number;
  activityId: number;
  activityUrl: string;
  duplicate?: boolean;
}

type FetchLike = typeof fetch;

function getViteEnv(key: string): string {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return typeof env?.[key] === 'string' ? env[key]!.trim() : '';
  } catch {
    return '';
  }
}

export function normalizeProxyUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return '';
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function isTrustedStravaProxyUrl(raw: string | undefined | null): boolean {
  const normalized = normalizeProxyUrl(raw);
  if (!normalized) return false;
  try {
    const parsed = new URL(normalized);
    if (parsed.pathname !== '/' || parsed.origin !== normalized) {
      return false;
    }
    if (parsed.origin === STRAVA_WORKER_ORIGIN) {
      return true;
    }
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

export function resolveStravaConfig(
  settings?: Pick<RiderSettings, 'stravaClientId' | 'stravaProxyUrl'>,
  fallback?: Partial<StravaConfig>,
): StravaConfig {
  const rawClientId =
    (settings?.stravaClientId ?? '').trim() ||
    getViteEnv('VITE_STRAVA_CLIENT_ID') ||
    (fallback?.clientId ?? '').trim();
  const envProxyUrl = getViteEnv('VITE_STRAVA_PROXY_URL');
  const fallbackProxyUrl = (fallback?.proxyUrl ?? '').trim();
  const proxyUrl = isTrustedStravaProxyUrl(envProxyUrl)
    ? normalizeProxyUrl(envProxyUrl)
    : isTrustedStravaProxyUrl(fallbackProxyUrl)
      ? normalizeProxyUrl(fallbackProxyUrl)
      : STRAVA_WORKER_ORIGIN;
  return {
    clientId: rawClientId,
    proxyUrl,
  };
}

export function isStravaConfigured(config: StravaConfig): boolean {
  return Boolean(config.clientId && config.proxyUrl);
}

export function loadStravaSession(): StravaSession | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const currentRaw = localStorage.getItem(STRAVA_SESSION_KEY);
    const raw = currentRaw ?? localStorage.getItem(LEGACY_STRAVA_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StravaSession>;
    if (
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken &&
      typeof parsed.refreshToken === 'string' &&
      parsed.refreshToken &&
      typeof parsed.expiresAt === 'number'
    ) {
      if (!currentRaw) {
        try {
          localStorage.setItem(STRAVA_SESSION_KEY, raw);
          localStorage.removeItem(LEGACY_STRAVA_SESSION_KEY);
        } catch {
          // ignore quota errors during cleanup
        }
      }
      return {
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        expiresAt: parsed.expiresAt,
        tokenType: typeof parsed.tokenType === 'string' ? parsed.tokenType : 'Bearer',
        athlete: parsed.athlete ?? null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStravaSession(session: StravaSession): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STRAVA_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota errors
  }
}

export function clearStravaSession(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(STRAVA_SESSION_KEY);
    localStorage.removeItem(LEGACY_STRAVA_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

export function createOAuthState(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(STRAVA_OAUTH_STATE_KEY, nonce);
    } catch {
      // ignore storage errors
    }
  }
  return nonce;
}

export function verifyAndConsumeOAuthState(state: string | null): boolean {
  if (typeof sessionStorage === 'undefined') return Boolean(state);
  try {
    const expected = sessionStorage.getItem(STRAVA_OAUTH_STATE_KEY);
    sessionStorage.removeItem(STRAVA_OAUTH_STATE_KEY);
    if (!expected || !state) return false;
    return expected === state;
  } catch {
    return false;
  }
}

export function buildStravaAuthorizeUrl(
  config: StravaConfig,
  redirectUri: string,
  state?: string,
): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    approval_prompt: 'auto',
    scope: 'activity:write',
  });
  if (state) {
    params.set('state', state);
  }
  return `${STRAVA_AUTHORIZE_URL}?${params.toString()}`;
}

export function parseStravaCallbackFromSearch(search: string): StravaCallbackParams {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return {
    code: params.get('code'),
    state: params.get('state'),
    scope: params.get('scope'),
    error: params.get('error'),
  };
}

export function formatStravaAthleteName(athlete?: StravaAthlete | null): string {
  if (!athlete) return 'Strava Athlete';
  const full = `${athlete.firstname ?? ''} ${athlete.lastname ?? ''}`.trim();
  if (full) return full;
  if (athlete.username) return `@${athlete.username}`;
  return 'Strava Athlete';
}

export function getStravaActivityUrl(activityId: number): string {
  return `https://www.strava.com/activities/${activityId}`;
}

export function getStravaActivityEditUrl(activityId: number): string {
  return `https://www.strava.com/activities/${activityId}/edit`;
}

export function hasStravaWriteScope(scope: string | null | undefined): boolean {
  if (!scope || typeof scope !== 'string') return false;
  return scope
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .includes('activity:write');
}

export class StravaAuthRevokedError extends Error {
  readonly status: number;

  constructor(message: string, status: number = 401) {
    super(message);
    this.name = 'StravaAuthRevokedError';
    this.status = status;
  }
}

export function isStravaAuthRevokedError(err: unknown): err is StravaAuthRevokedError {
  return err instanceof StravaAuthRevokedError;
}

export function buildStravaActivityDescription(
  summary: RideSummary,
  unitSystem: UnitSystem = 'metric',
): string {
  const lines: string[] = [
    `VeloTorq Indoor Ride — ${summary.routeName}`,
    '',
    `Duration: ${formatClock(summary.durationSec)}`,
    `Distance: ${formatDistance(summary.distanceM, unitSystem, 2)}`,
    `Elevation Gain: ${formatElevation(summary.elevationGainM, unitSystem)}`,
    `Avg Speed: ${formatSpeedValue(summary.avgSpeedKmh, unitSystem, 1)} ${speedUnitLabel(unitSystem).toLowerCase()}`,
    `Avg Power: ${Math.round(summary.avgPowerW)} W (Max: ${Math.round(summary.maxPowerW)} W)`,
    `Avg Cadence: ${Math.round(summary.avgCadenceRpm)} rpm`,
  ];
  if (summary.avgHeartRateBpm != null && summary.avgHeartRateBpm > 0) {
    lines.push(`Avg Heart Rate: ${Math.round(summary.avgHeartRateBpm)} bpm`);
  }
  lines.push(`Energy: ${Math.round(summary.kilojoules)} kJ`);
  if (summary.segmentsCompleted > 0) {
    lines.push(`Segments Completed: ${summary.segmentsCompleted}`);
  }
  return lines.join('\n');
}

async function readResponseJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const data = await res.json();
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function checkStravaProxyHealth(
  proxyUrl: string,
  fetchFn: FetchLike = fetch,
): Promise<StravaProxyHealth> {
  const cleanUrl = normalizeProxyUrl(proxyUrl);
  if (!cleanUrl) {
    return {
      ok: false,
      configured: false,
      error: 'Enter a valid https:// (or localhost) proxy URL.',
    };
  }
  try {
    const res = await fetchFn(`${cleanUrl}/health`, { method: 'GET' });
    const data = await readResponseJson(res);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        configured: false,
        error:
          (typeof data?.error === 'string' && data.error) ||
          `Proxy health check failed (HTTP ${res.status}).`,
      };
    }
    const sentryDsn =
      typeof data.sentry_dsn === 'string' && data.sentry_dsn.trim()
        ? data.sentry_dsn.trim()
        : undefined;
    if (sentryDsn) {
      configureSentryDsn(sentryDsn);
    }
    if (typeof data.turnstile_site_key === 'string' && data.turnstile_site_key.trim()) {
      configureRuntimeTurnstileSiteKey(data.turnstile_site_key);
    }
    return {
      ok: true,
      service: typeof data.service === 'string' ? data.service : undefined,
      configured: Boolean(data.configured),
      clientId: typeof data.client_id === 'string' && data.client_id.trim() ? data.client_id.trim() : undefined,
      ...(sentryDsn ? { sentryDsn } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      configured: false,
      error: err instanceof Error ? err.message : 'Unable to reach Strava proxy.',
    };
  }
}

export async function exchangeStravaCode(
  config: StravaConfig,
  code: string,
  fetchFn: FetchLike = fetch,
): Promise<StravaSession> {
  if (!isStravaConfigured(config)) {
    throw new Error('Strava Client ID and proxy URL are required before connecting.');
  }
  const res = await fetchFn(`${config.proxyUrl}/strava/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  const data = await readResponseJson(res);
  if (!res.ok || typeof data?.access_token !== 'string' || typeof data?.refresh_token !== 'string') {
    const msg =
      (typeof data?.error === 'string' && data.error) ||
      `Strava code exchange failed (HTTP ${res.status}).`;
    throw new Error(msg);
  }
  const session: StravaSession = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: typeof data.expires_at === 'number' ? data.expires_at : Math.floor(Date.now() / 1000) + 21600,
    tokenType: typeof data.token_type === 'string' ? data.token_type : 'Bearer',
    athlete: (data.athlete as StravaAthlete | null | undefined) ?? null,
  };
  saveStravaSession(session);
  return session;
}

export async function refreshStravaToken(
  config: StravaConfig,
  refreshToken: string,
  existingAthlete?: StravaAthlete | null,
  fetchFn: FetchLike = fetch,
): Promise<StravaSession> {
  if (!config.proxyUrl) {
    throw new Error('Strava proxy URL is required to refresh the access token.');
  }
  const res = await fetchFn(`${config.proxyUrl}/strava/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  const data = await readResponseJson(res);
  if (!res.ok || typeof data?.access_token !== 'string' || typeof data?.refresh_token !== 'string') {
    if (res.status === 401 || res.status === 400) {
      clearStravaSession();
      throw new StravaAuthRevokedError(
        'Strava authorization expired or was revoked. Please reconnect Strava.',
        res.status,
      );
    }
    const msg =
      (typeof data?.error === 'string' && data.error) ||
      `Strava token refresh failed (HTTP ${res.status}).`;
    throw new Error(msg);
  }
  const session: StravaSession = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: typeof data.expires_at === 'number' ? data.expires_at : Math.floor(Date.now() / 1000) + 21600,
    tokenType: typeof data.token_type === 'string' ? data.token_type : 'Bearer',
    athlete: existingAthlete ?? null,
  };
  saveStravaSession(session);
  return session;
}

export async function ensureValidStravaSession(
  config: StravaConfig,
  session: StravaSession,
  options?: {
    nowSec?: number;
    bufferSec?: number;
    fetchFn?: FetchLike;
    onRefreshed?: (next: StravaSession) => void;
  },
): Promise<StravaSession> {
  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const bufferSec = options?.bufferSec ?? STRAVA_REFRESH_BUFFER_SEC;
  if (session.expiresAt > nowSec + bufferSec) {
    return session;
  }
  const refreshed = await refreshStravaToken(
    config,
    session.refreshToken,
    session.athlete,
    options?.fetchFn ?? fetch,
  );
  options?.onRefreshed?.(refreshed);
  return refreshed;
}

export async function deauthorizeStrava(
  config: StravaConfig,
  session: StravaSession | null,
  fetchFn: FetchLike = fetch,
): Promise<void> {
  try {
    if (config.proxyUrl && session?.accessToken) {
      await fetchFn(`${config.proxyUrl}/strava/deauthorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ access_token: session.accessToken }),
      });
    }
  } catch {
    // Best-effort remote revoke; always clear local session.
  } finally {
    clearStravaSession();
  }
}

function parseDuplicateActivityId(errorText: string): number | null {
  const match = /duplicate of activity\s+(\d+)/i.exec(errorText);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function buildUploadFormData(
  summary: RideSummary,
  fitBytes: Uint8Array,
  unitSystem: UnitSystem = 'metric',
  overrides?: { title?: string; description?: string },
): FormData {
  const arrayBuffer =
    fitBytes.byteOffset === 0 && fitBytes.byteLength === fitBytes.buffer.byteLength
      ? (fitBytes.buffer as ArrayBuffer)
      : (fitBytes.slice().buffer as ArrayBuffer);
  const fileName = `velotorq-${summary.routeId}-${summary.startedAtIso.slice(0, 10)}.fit`;
  const fitBlob = new Blob([arrayBuffer], { type: 'application/octet-stream' });

  const title = overrides?.title?.trim() || `VeloTorq: ${summary.routeName}`;
  const description =
    overrides?.description !== undefined
      ? overrides.description
      : buildStravaActivityDescription(summary, unitSystem);

  const form = new FormData();
  form.append('file', fitBlob, fileName);
  form.append('data_type', 'fit');
  form.append('name', title);
  form.append('description', description);
  form.append('external_id', `velotorq-${summary.id}`);
  return form;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function uploadRideToStrava(params: {
  config: StravaConfig;
  session: StravaSession;
  summary: RideSummary;
  route?: RouteDefinition;
  unitSystem?: UnitSystem;
  title?: string;
  description?: string;
  fetchFn?: FetchLike;
  sleepFn?: (ms: number) => Promise<void>;
  pollIntervalMs?: number;
  maxPolls?: number;
  nowSec?: number;
  onProgress?: (progress: StravaUploadProgress) => void;
  onSessionRefreshed?: (session: StravaSession) => void;
}): Promise<StravaUploadResult> {
  const fetchFn = params.fetchFn ?? fetch;
  const sleepFn = params.sleepFn ?? defaultSleep;
  const pollIntervalMs = params.pollIntervalMs ?? 2000;
  const maxPolls = params.maxPolls ?? 20;
  const overrides = { title: params.title, description: params.description };

  params.onProgress?.({ phase: 'exporting', message: 'Generating VirtualRide .FIT file…' });
  const fitBytes = exportRideToFit(params.summary, params.route);

  let activeSession = await ensureValidStravaSession(params.config, params.session, {
    nowSec: params.nowSec,
    fetchFn,
    onRefreshed: params.onSessionRefreshed,
  });

  params.onProgress?.({ phase: 'uploading', message: 'Uploading to Strava…' });
  let uploadRes = await fetchFn(STRAVA_UPLOADS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${activeSession.accessToken}` },
    body: buildUploadFormData(params.summary, fitBytes, params.unitSystem ?? 'metric', overrides),
  });

  if (uploadRes.status === 401) {
    activeSession = await refreshStravaToken(
      params.config,
      activeSession.refreshToken,
      activeSession.athlete,
      fetchFn,
    );
    params.onSessionRefreshed?.(activeSession);
    uploadRes = await fetchFn(STRAVA_UPLOADS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${activeSession.accessToken}` },
      body: buildUploadFormData(params.summary, fitBytes, params.unitSystem ?? 'metric', overrides),
    });
    if (uploadRes.status === 401) {
      clearStravaSession();
      throw new StravaAuthRevokedError(
        'Strava session was revoked (HTTP 401). Please reconnect Strava.',
        401,
      );
    }
  }

  let payload = await readResponseJson(uploadRes);
  if (!uploadRes.ok || !payload) {
    const errText =
      (typeof payload?.error === 'string' && payload.error) ||
      (typeof payload?.message === 'string' && payload.message) ||
      `Strava upload failed (HTTP ${uploadRes.status}).`;
    const dupId = parseDuplicateActivityId(errText);
    if (dupId) {
      const result: StravaUploadResult = {
        uploadId: typeof payload?.id === 'number' ? payload.id : 0,
        activityId: dupId,
        activityUrl: getStravaActivityUrl(dupId),
        duplicate: true,
      };
      params.onProgress?.({
        phase: 'synced',
        message: 'Already on Strava',
        uploadId: result.uploadId,
        activityId: dupId,
      });
      return result;
    }
    throw new Error(errText);
  }

  const uploadId = typeof payload.id === 'number' ? payload.id : 0;
  let activityId = typeof payload.activity_id === 'number' ? payload.activity_id : null;
  let uploadError = typeof payload.error === 'string' ? payload.error : '';

  for (let attempt = 0; attempt < maxPolls && !activityId; attempt += 1) {
    if (uploadError) {
      const dupId = parseDuplicateActivityId(uploadError);
      if (dupId) {
        const result: StravaUploadResult = {
          uploadId,
          activityId: dupId,
          activityUrl: getStravaActivityUrl(dupId),
          duplicate: true,
        };
        params.onProgress?.({
          phase: 'synced',
          message: 'Already on Strava',
          uploadId,
          activityId: dupId,
        });
        return result;
      }
      throw new Error(uploadError);
    }

    params.onProgress?.({
      phase: 'processing',
      message: 'Processing activity on Strava…',
      uploadId,
    });

    await sleepFn(pollIntervalMs);
    const pollRes = await fetchFn(`${STRAVA_UPLOADS_URL}/${uploadId}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${activeSession.accessToken}` },
    });
    if (pollRes.status === 401) {
      clearStravaSession();
      throw new StravaAuthRevokedError(
        'Strava session was revoked (HTTP 401). Please reconnect Strava.',
        401,
      );
    }
    const pollPayload = await readResponseJson(pollRes);
    if (!pollRes.ok || !pollPayload) {
      const pollMsg =
        (typeof pollPayload?.error === 'string' && pollPayload.error) ||
        (typeof pollPayload?.message === 'string' && pollPayload.message) ||
        `Failed checking Strava upload status (HTTP ${pollRes.status}).`;
      throw new Error(pollMsg);
    }
    activityId = typeof pollPayload.activity_id === 'number' ? pollPayload.activity_id : null;
    uploadError = typeof pollPayload.error === 'string' ? pollPayload.error : '';
  }

  if (uploadError) {
    const dupId = parseDuplicateActivityId(uploadError);
    if (dupId) {
      const result: StravaUploadResult = {
        uploadId,
        activityId: dupId,
        activityUrl: getStravaActivityUrl(dupId),
        duplicate: true,
      };
      params.onProgress?.({
        phase: 'synced',
        message: 'Already on Strava',
        uploadId,
        activityId: dupId,
      });
      return result;
    }
    throw new Error(uploadError);
  }

  if (!activityId) {
    throw new Error('Strava is still processing this upload. Check your Strava profile shortly.');
  }

  const result: StravaUploadResult = {
    uploadId,
    activityId,
    activityUrl: getStravaActivityUrl(activityId),
  };
  params.onProgress?.({
    phase: 'synced',
    message: 'Uploaded to Strava',
    uploadId,
    activityId,
  });
  return result;
}

export function openManualStravaUpload(
  summary: RideSummary,
  routes?: RouteDefinition[],
): void {
  const matchedRoute = routes?.find((r) => r.id === summary.routeId);
  const fitBytes = exportRideToFit(summary, matchedRoute);
  const arrayBuffer =
    fitBytes.byteOffset === 0 && fitBytes.byteLength === fitBytes.buffer.byteLength
      ? (fitBytes.buffer as ArrayBuffer)
      : (fitBytes.slice().buffer as ArrayBuffer);
  const blob = new Blob([arrayBuffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `velotorq-${summary.routeId}-${summary.startedAtIso.slice(0, 10)}.fit`;
  a.click();
  URL.revokeObjectURL(url);
  window.open(STRAVA_MANUAL_UPLOAD_URL, '_blank', 'noopener,noreferrer');
}
