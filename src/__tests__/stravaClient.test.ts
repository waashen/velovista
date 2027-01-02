import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RideSummary } from '../types/ride';
import {
  STRAVA_OAUTH_STATE_KEY,
  STRAVA_SESSION_KEY,
  STRAVA_UPLOADS_URL,
  STRAVA_WORKER_ORIGIN,
  VELOTORQ_APP_URL,
  buildStravaActivityDescription,
  buildStravaAuthorizeUrl,
  checkStravaProxyHealth,
  clearStravaSession,
  createOAuthState,
  deauthorizeStrava,
  ensureValidStravaSession,
  exchangeStravaCode,
  formatStravaAthleteName,
  getStravaActivityEditUrl,
  hasStravaWriteScope,
  isStravaAuthRevokedError,
  isTrustedStravaProxyUrl,
  loadStravaSession,
  normalizeProxyUrl,
  parseStravaCallbackFromSearch,
  refreshStravaToken,
  resolveStravaConfig,
  saveStravaSession,
  uploadRideToStrava,
  verifyAndConsumeOAuthState,
  type StravaConfig,
  type StravaSession,
} from '../services/exporters/stravaClient';
import { createStravaUploadRideHandler } from '../App';
// @ts-expect-error Cloudflare Worker source is plain ES module JS
import stravaWorker from '../../workers/strava-oauth/src/index.js';

function makeMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeSampleRide(): RideSummary {
  const startMs = Date.parse('2026-12-27T10:00:00.000Z');
  return {
    id: 'ride-strava-test-1',
    routeId: 'alpine-climb',
    routeName: 'Alpine Climb',
    startedAtIso: new Date(startMs).toISOString(),
    endedAtIso: new Date(startMs + 60_000).toISOString(),
    durationSec: 60,
    distanceM: 520,
    elevationGainM: 18,
    avgPowerW: 245,
    maxPowerW: 310,
    avgSpeedKmh: 31.2,
    avgCadenceRpm: 88,
    avgHeartRateBpm: 156,
    kilojoules: 14.7,
    xpEarned: 60,
    segmentsCompleted: 1,
    samples: [
      {
        timestampMs: startMs,
        elapsedSec: 0,
        distanceM: 0,
        elevationM: 500,
        speedKmh: 28,
        powerW: 240,
        cadenceRpm: 86,
        heartRateBpm: 152,
        lat: 45.8,
        lon: 6.9,
      },
      {
        timestampMs: startMs + 30_000,
        elapsedSec: 30,
        distanceM: 260,
        elevationM: 509,
        speedKmh: 31,
        powerW: 250,
        cadenceRpm: 89,
        heartRateBpm: 156,
        lat: 45.802,
        lon: 6.903,
      },
      {
        timestampMs: startMs + 60_000,
        elapsedSec: 60,
        distanceM: 520,
        elevationM: 518,
        speedKmh: 34,
        powerW: 245,
        cadenceRpm: 89,
        heartRateBpm: 160,
        lat: 45.804,
        lon: 6.906,
      },
    ],
  };
}

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const TEST_CONFIG: StravaConfig = {
  clientId: '99887',
  proxyUrl: 'https://velovista-strava-oauth.example.workers.dev',
};

const BASE_SESSION: StravaSession = {
  accessToken: 'acc_initial',
  refreshToken: 'ref_initial',
  expiresAt: 1_800_000_000,
  tokenType: 'Bearer',
  athlete: { id: 42, firstname: 'Mathieu', lastname: 'VDP', username: 'mvdp' },
};

describe('Strava client config, OAuth & storage', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeMemoryStorage());
    vi.stubGlobal('sessionStorage', makeMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('normalizes proxy URLs and locks resolveStravaConfig to trusted Worker origins', () => {
    expect(normalizeProxyUrl('https://worker.example.dev///')).toBe('https://worker.example.dev');
    expect(normalizeProxyUrl('http://localhost:8787/')).toBe('http://localhost:8787');
    expect(normalizeProxyUrl('http://evil.example.com')).toBe('');
    expect(normalizeProxyUrl('javascript:alert(1)')).toBe('');

    const resolved = resolveStravaConfig({
      stravaClientId: '  12345  ',
      stravaProxyUrl: 'https://proxy.example.dev/ ',
    });
    expect(resolved).toEqual({
      clientId: '12345',
      proxyUrl: STRAVA_WORKER_ORIGIN,
    });

    const untrustedFallback = resolveStravaConfig(
      { stravaClientId: '', stravaProxyUrl: '' },
      { clientId: '67890', proxyUrl: 'https://velovista.example.workers.dev/' },
    );
    expect(untrustedFallback).toEqual({
      clientId: '67890',
      proxyUrl: STRAVA_WORKER_ORIGIN,
    });

    const localFallback = resolveStravaConfig(
      { stravaClientId: '', stravaProxyUrl: '' },
      { clientId: '67890', proxyUrl: 'http://localhost:8787/' },
    );
    expect(localFallback).toEqual({
      clientId: '67890',
      proxyUrl: 'http://localhost:8787',
    });
  });

  it('validates trusted Strava proxy origins strictly', () => {
    expect(isTrustedStravaProxyUrl('https://velotorq.com')).toBe(true);
    expect(isTrustedStravaProxyUrl('https://velotorq.com/')).toBe(true);
    expect(isTrustedStravaProxyUrl('http://localhost:8787/')).toBe(true);
    expect(isTrustedStravaProxyUrl('http://127.0.0.1:8787')).toBe(true);

    expect(isTrustedStravaProxyUrl('https://evil.example.com')).toBe(false);
    expect(isTrustedStravaProxyUrl('https://velotorq.com.evil.com')).toBe(false);
    expect(isTrustedStravaProxyUrl('https://velotorq.com/subpath')).toBe(false);
    expect(isTrustedStravaProxyUrl('https://localhost:8787')).toBe(false);
    expect(isTrustedStravaProxyUrl('http://evil.example.com')).toBe(false);
    expect(isTrustedStravaProxyUrl('')).toBe(false);
  });

  it('forwards editable title/description overrides in App handler and locks Settings proxy input', () => {
    const ride = makeSampleRide();
    const uploadRide = vi.fn();
    const showToast = vi.fn();

    const activeHandler = createStravaUploadRideHandler({
      flythroughActive: false,
      uploadRide,
      showToast,
    });
    activeHandler(ride, { title: 'Custom Title', description: 'Custom Desc' });
    expect(uploadRide).toHaveBeenCalledTimes(1);
    expect(uploadRide).toHaveBeenCalledWith(ride, {
      title: 'Custom Title',
      description: 'Custom Desc',
    });

    activeHandler(ride);
    expect(uploadRide).toHaveBeenCalledTimes(2);
    expect(uploadRide).toHaveBeenLastCalledWith(ride, undefined);
    expect(showToast).not.toHaveBeenCalled();

    const flythroughHandler = createStravaUploadRideHandler({
      flythroughActive: true,
      uploadRide,
      showToast,
    });
    flythroughHandler(ride, { title: 'X', description: 'Y' });
    expect(uploadRide).toHaveBeenCalledTimes(2);
    expect(showToast).toHaveBeenCalledWith(
      'Route Explorer Active',
      'Exit Route Explorer before uploading to Strava',
      'info',
    );

    const modalSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/Modals/SettingsSummaryModal.tsx'),
      'utf8',
    );
    expect(modalSource).not.toContain('settings.stravaProxyUrl');
    expect(modalSource).not.toContain('stravaProxyUrl:');
  });

  it('builds OAuth authorize URL, parses callback params, and validates CSRF state', () => {
    const state = createOAuthState();
    expect(state).toMatch(/^[0-9a-f]{24}$/);
    expect(sessionStorage.getItem(STRAVA_OAUTH_STATE_KEY)).toBe(state);

    const url = new URL(buildStravaAuthorizeUrl(TEST_CONFIG, 'https://waashen.github.io/velovista/', state));
    expect(url.origin + url.pathname).toBe('https://www.strava.com/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('99887');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('activity:write');
    expect(url.searchParams.get('state')).toBe(state);

    const parsed = parseStravaCallbackFromSearch(`?code=abc123&scope=read,activity:write&state=${state}`);
    expect(parsed).toEqual({
      code: 'abc123',
      state,
      scope: 'read,activity:write',
      error: null,
    });

    expect(verifyAndConsumeOAuthState('wrong-state')).toBe(false);
    expect(sessionStorage.getItem(STRAVA_OAUTH_STATE_KEY)).toBeNull();

    const state2 = createOAuthState();
    expect(verifyAndConsumeOAuthState(state2)).toBe(true);
    expect(verifyAndConsumeOAuthState(state2)).toBe(false);
  });

  it('saves, loads, clears session and formats athlete name', () => {
    saveStravaSession(BASE_SESSION);
    expect(loadStravaSession()).toEqual(BASE_SESSION);
    expect(formatStravaAthleteName(BASE_SESSION.athlete)).toBe('Mathieu VDP');
    expect(formatStravaAthleteName({ id: 1, username: 'climber' })).toBe('@climber');
    expect(formatStravaAthleteName(null)).toBe('Strava Athlete');

    clearStravaSession();
    expect(localStorage.getItem(STRAVA_SESSION_KEY)).toBeNull();
    expect(loadStravaSession()).toBeNull();

    // Legacy velovista.strava.session.v1 key promotes to velotorq.strava.session.v1 and removes old key
    localStorage.setItem('velovista.strava.session.v1', JSON.stringify(BASE_SESSION));
    expect(loadStravaSession()).toEqual(BASE_SESSION);
    expect(localStorage.getItem(STRAVA_SESSION_KEY)).toBe(JSON.stringify(BASE_SESSION));
    expect(localStorage.getItem('velovista.strava.session.v1')).toBeNull();
    clearStravaSession();
    expect(localStorage.getItem(STRAVA_SESSION_KEY)).toBeNull();
    expect(loadStravaSession()).toBeNull();
  });

  it('checks proxy health, exchanges code, refreshes expiring tokens, and deauthorizes', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return jsonRes({ ok: true, service: 'velotorq-strava-oauth', configured: true, client_id: '99887' });
      }
      if (url.endsWith('/strava/exchange')) {
        return jsonRes({
          access_token: 'acc_new',
          refresh_token: 'ref_new',
          expires_at: 1_800_010_000,
          token_type: 'Bearer',
          athlete: BASE_SESSION.athlete,
        });
      }
      if (url.endsWith('/strava/refresh')) {
        return jsonRes({
          access_token: 'acc_refreshed',
          refresh_token: 'ref_refreshed',
          expires_at: 1_800_020_000,
          token_type: 'Bearer',
        });
      }
      if (url.endsWith('/strava/deauthorize')) {
        return jsonRes({ ok: true });
      }
      return jsonRes({ error: 'unexpected' }, 404);
    });

    const health = await checkStravaProxyHealth(TEST_CONFIG.proxyUrl, fetchMock);
    expect(health).toEqual({
      ok: true,
      service: 'velotorq-strava-oauth',
      configured: true,
      clientId: '99887',
    });

    const exchanged = await exchangeStravaCode(TEST_CONFIG, 'oauth-code-xyz', fetchMock);
    expect(exchanged.accessToken).toBe('acc_new');
    expect(loadStravaSession()?.accessToken).toBe('acc_new');

    const fresh = await ensureValidStravaSession(TEST_CONFIG, exchanged, {
      nowSec: 1_800_009_000,
      fetchFn: fetchMock,
    });
    expect(fresh.accessToken).toBe('acc_new');

    const refreshed = await ensureValidStravaSession(TEST_CONFIG, exchanged, {
      nowSec: 1_800_009_950,
      fetchFn: fetchMock,
    });
    expect(refreshed.accessToken).toBe('acc_refreshed');
    expect(refreshed.athlete).toEqual(BASE_SESSION.athlete);

    const directRefresh = await refreshStravaToken(
      TEST_CONFIG,
      'ref_refreshed',
      BASE_SESSION.athlete,
      fetchMock,
    );
    expect(directRefresh.accessToken).toBe('acc_refreshed');

    await deauthorizeStrava(TEST_CONFIG, refreshed, fetchMock);
    expect(loadStravaSession()).toBeNull();
  });

  it('uploads valid VirtualRide .FIT FormData and polls until activity_id is ready', async () => {
    const ride = makeSampleRide();
    const phases: string[] = [];
    let pollCount = 0;
    let capturedForm: FormData | null = null;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === STRAVA_UPLOADS_URL && init?.method === 'POST') {
        expect(init.headers).toEqual({ Authorization: 'Bearer acc_initial' });
        capturedForm = init.body as FormData;
        return jsonRes({ id: 7001, activity_id: null, status: 'processing', error: null }, 201);
      }
      if (url === `${STRAVA_UPLOADS_URL}/7001` && init?.method === 'GET') {
        pollCount += 1;
        if (pollCount === 1) {
          return jsonRes({ id: 7001, activity_id: null, status: 'processing', error: null });
        }
        return jsonRes({ id: 7001, activity_id: 555666777, status: 'ready', error: null });
      }
      return jsonRes({ error: 'unexpected' }, 404);
    });

    const result = await uploadRideToStrava({
      config: TEST_CONFIG,
      session: BASE_SESSION,
      summary: ride,
      fetchFn: fetchMock,
      sleepFn: async () => {},
      nowSec: BASE_SESSION.expiresAt - 3600,
      onProgress: (p) => phases.push(p.phase),
    });

    expect(result).toEqual({
      uploadId: 7001,
      activityId: 555666777,
      activityUrl: 'https://www.strava.com/activities/555666777',
    });
    expect(phases).toEqual(['exporting', 'uploading', 'processing', 'processing', 'synced']);
    expect(capturedForm).not.toBeNull();
    expect(capturedForm!.get('data_type')).toBe('fit');
    expect(capturedForm!.get('name')).toBe('VeloTorq: Alpine Climb');
    expect(capturedForm!.get('external_id')).toBe('velotorq-ride-strava-test-1');
    const uploadedDesc = String(capturedForm!.get('description') ?? '');
    expect(uploadedDesc).toContain('Duration: 01:00');
    expect(uploadedDesc).toContain('Avg Power: 245 W (Max: 310 W)');
    expect(uploadedDesc).toContain('Avg Heart Rate: 156 bpm');
    expect(uploadedDesc).not.toContain(VELOTORQ_APP_URL);
    expect(uploadedDesc).not.toContain('velovista');
    const file = capturedForm!.get('file') as File;
    expect(file.size).toBeGreaterThan(100);
    const header = new Uint8Array(await file.slice(8, 12).arrayBuffer());
    expect(new TextDecoder().decode(header)).toBe('.FIT');
  });

  it('refreshes token and retries once on 401, and extracts duplicate activity ID', async () => {
    const ride = makeSampleRide();
    let uploadAttempts = 0;
    const onRefreshed = vi.fn();

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === STRAVA_UPLOADS_URL && init?.method === 'POST') {
        uploadAttempts += 1;
        if (uploadAttempts === 1) {
          return jsonRes({ message: 'Authorization Error' }, 401);
        }
        expect(init.headers).toEqual({ Authorization: 'Bearer acc_after_401' });
        return jsonRes({
          id: 8001,
          activity_id: null,
          error: 'velovista.fit duplicate of activity 123456789',
        }, 400);
      }
      if (url.endsWith('/strava/refresh')) {
        return jsonRes({
          access_token: 'acc_after_401',
          refresh_token: 'ref_after_401',
          expires_at: BASE_SESSION.expiresAt + 21600,
          token_type: 'Bearer',
        });
      }
      return jsonRes({ error: 'unexpected' }, 404);
    });

    const result = await uploadRideToStrava({
      config: TEST_CONFIG,
      session: BASE_SESSION,
      summary: ride,
      fetchFn: fetchMock,
      sleepFn: async () => {},
      nowSec: BASE_SESSION.expiresAt - 3600,
      onSessionRefreshed: onRefreshed,
    });

    expect(uploadAttempts).toBe(2);
    expect(onRefreshed).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      uploadId: 8001,
      activityId: 123456789,
      activityUrl: 'https://www.strava.com/activities/123456789',
      duplicate: true,
    });
  });

  it('formats rich Strava activity description in metric and imperial and builds edit URL', () => {
    const ride = makeSampleRide();
    const metric = buildStravaActivityDescription(ride, 'metric');
    expect(metric).toContain('VeloTorq Indoor Ride — Alpine Climb');
    expect(metric).toContain('Duration: 01:00');
    expect(metric).toContain('Distance: 0.52 km');
    expect(metric).toContain('Elevation Gain: 18 m');
    expect(metric).toContain('Avg Speed: 31.2 km/h');
    expect(metric).toContain('Avg Power: 245 W (Max: 310 W)');
    expect(metric).toContain('Avg Cadence: 88 rpm');
    expect(metric).toContain('Avg Heart Rate: 156 bpm');
    expect(metric).toContain('Energy: 15 kJ');
    expect(metric).toContain('Segments Completed: 1');
    expect(metric).not.toContain(VELOTORQ_APP_URL);
    expect(metric).not.toContain('velovista');

    const imperialNoHr = buildStravaActivityDescription(
      { ...ride, avgHeartRateBpm: null, segmentsCompleted: 0 },
      'imperial',
    );
    expect(imperialNoHr).toContain('mi');
    expect(imperialNoHr).toContain('ft');
    expect(imperialNoHr).toContain('mph');
    expect(imperialNoHr).not.toContain('Avg Heart Rate');
    expect(imperialNoHr).not.toContain('Segments Completed');
    expect(imperialNoHr).not.toContain(VELOTORQ_APP_URL);

    expect(getStravaActivityEditUrl(555666777)).toBe(
      'https://www.strava.com/activities/555666777/edit',
    );
  });

  it('validates activity:write scope, forwards editable title/description, and clears tokens on 401', async () => {
    expect(hasStravaWriteScope('read,activity:write')).toBe(true);
    expect(hasStravaWriteScope('activity:write')).toBe(true);
    expect(hasStravaWriteScope('read')).toBe(false);
    expect(hasStravaWriteScope(null)).toBe(false);

    const ride = makeSampleRide();
    let capturedForm: FormData | null = null;
    const customFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === STRAVA_UPLOADS_URL) {
        capturedForm = init?.body as FormData;
        return jsonRes({ id: 9100, activity_id: 424242, status: 'ready', error: null }, 201);
      }
      return jsonRes({}, 404);
    });
    await uploadRideToStrava({
      config: TEST_CONFIG,
      session: BASE_SESSION,
      summary: ride,
      title: 'My Grimsel Morning',
      description: 'Legs felt great today.',
      fetchFn: customFetch,
      sleepFn: async () => {},
      nowSec: BASE_SESSION.expiresAt - 3600,
    });
    expect(capturedForm!.get('name')).toBe('My Grimsel Morning');
    expect(capturedForm!.get('description')).toBe('Legs felt great today.');

    saveStravaSession(BASE_SESSION);
    const revokedFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === STRAVA_UPLOADS_URL) {
        return jsonRes({ message: 'Authorization Error' }, 401);
      }
      if (url.endsWith('/strava/refresh')) {
        return jsonRes({ message: 'Refresh token revoked' }, 401);
      }
      return jsonRes({}, 404);
    });
    let caught: unknown = null;
    try {
      await uploadRideToStrava({
        config: TEST_CONFIG,
        session: BASE_SESSION,
        summary: ride,
        fetchFn: revokedFetch,
        sleepFn: async () => {},
        nowSec: BASE_SESSION.expiresAt - 3600,
      });
    } catch (err) {
      caught = err;
    }
    expect(isStravaAuthRevokedError(caught)).toBe(true);
    expect(loadStravaSession()).toBeNull();
  });

  it('throws clear errors when Strava upload polling returns an error', async () => {
    const ride = makeSampleRide();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === STRAVA_UPLOADS_URL) {
        return jsonRes({ id: 9001, activity_id: null, error: null }, 201);
      }
      return jsonRes({ id: 9001, activity_id: null, error: 'Malformed FIT file.' });
    });

    await expect(
      uploadRideToStrava({
        config: TEST_CONFIG,
        session: BASE_SESSION,
        summary: ride,
        fetchFn: fetchMock,
        sleepFn: async () => {},
        nowSec: BASE_SESSION.expiresAt - 3600,
      }),
    ).rejects.toThrow('Malformed FIT file.');
  });
});

describe('Cloudflare Worker Strava OAuth proxy', () => {
  const env = {
    ALLOWED_ORIGINS: 'https://waashen.github.io,http://localhost:5173',
    STRAVA_CLIENT_ID: '12345',
    STRAVA_CLIENT_SECRET: 'super-secret-value',
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('handles CORS preflight, disallowed origins, and /health', async () => {
    const preflightOk = await stravaWorker.fetch(
      new Request('https://proxy.example.dev/strava/exchange', {
        method: 'OPTIONS',
        headers: { Origin: 'https://waashen.github.io' },
      }),
      env,
    );
    expect(preflightOk.status).toBe(204);
    expect(preflightOk.headers.get('Access-Control-Allow-Origin')).toBe('https://waashen.github.io');

    const denied = await stravaWorker.fetch(
      new Request('https://proxy.example.dev/strava/exchange', {
        method: 'POST',
        headers: { Origin: 'https://malicious.example.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'x' }),
      }),
      env,
    );
    expect(denied.status).toBe(403);
    expect(denied.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const healthRes = await stravaWorker.fetch(
      new Request('https://proxy.example.dev/health', {
        method: 'GET',
        headers: { Origin: 'http://localhost:5173' },
      }),
      env,
    );
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson).toEqual({
      ok: true,
      service: 'velotorq-strava-oauth',
      configured: true,
      d1_configured: false,
      client_id: '12345',
    });
    expect(JSON.stringify(healthJson)).not.toContain('super-secret-value');
  });

  it('allows same-origin POST requests even when Origin is not in ALLOWED_ORIGINS', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonRes({
        access_token: 'same_orig_acc',
        refresh_token: 'same_orig_ref',
        expires_at: 1_800_050_000,
        token_type: 'Bearer',
        athlete: { id: 9, firstname: 'Remco', lastname: 'E', username: 'remco' },
      }),
    );

    const res = await stravaWorker.fetch(
      new Request('https://velovista.custom-sub.workers.dev/strava/exchange', {
        method: 'POST',
        headers: {
          Origin: 'https://velovista.custom-sub.workers.dev',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ code: 'same-origin-code' }),
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://velovista.custom-sub.workers.dev');
  });

  it('returns 503 when Worker secrets are unset', async () => {
    const res = await stravaWorker.fetch(
      new Request('https://proxy.example.dev/strava/exchange', {
        method: 'POST',
        headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'abc' }),
      }),
      { ALLOWED_ORIGINS: 'http://localhost:5173' },
    );
    expect(res.status).toBe(503);
  });

  it('exchanges auth code, refreshes token, and deauthorizes without leaking client_secret', async () => {
    const upstreamSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const bodyText = String(init?.body ?? '');
      if (url === 'https://www.strava.com/oauth/token') {
        expect(bodyText).toContain('client_id=12345');
        expect(bodyText).toContain('client_secret=super-secret-value');
        if (bodyText.includes('grant_type=authorization_code')) {
          return jsonRes({
            access_token: 'w_acc_1',
            refresh_token: 'w_ref_1',
            expires_at: 1_800_050_000,
            token_type: 'Bearer',
            athlete: { id: 7, firstname: 'Tadej', lastname: 'P', username: 'tadej', email: 'private@example.com' },
          });
        }
        return jsonRes({
          access_token: 'w_acc_2',
          refresh_token: 'w_ref_2',
          expires_at: 1_800_070_000,
          token_type: 'Bearer',
        });
      }
      if (url === 'https://www.strava.com/oauth/deauthorize') {
        expect(bodyText).toBe('access_token=w_acc_2');
        return jsonRes({ access_token: 'w_acc_2' });
      }
      return jsonRes({}, 404);
    });

    const exRes = await stravaWorker.fetch(
      new Request('https://proxy.example.dev/strava/exchange', {
        method: 'POST',
        headers: { Origin: 'https://waashen.github.io', 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'code123' }),
      }),
      env,
    );
    expect(exRes.status).toBe(200);
    const exJson = await exRes.json();
    expect(JSON.stringify(exJson)).not.toContain('super-secret-value');
    expect(JSON.stringify(exJson)).not.toContain('private@example.com');
    expect(exJson).toEqual({
      access_token: 'w_acc_1',
      refresh_token: 'w_ref_1',
      expires_at: 1_800_050_000,
      token_type: 'Bearer',
      athlete: { id: 7, firstname: 'Tadej', lastname: 'P', username: 'tadej', profile_medium: '' },
    });

    const refRes = await stravaWorker.fetch(
      new Request('https://proxy.example.dev/strava/refresh', {
        method: 'POST',
        headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: 'w_ref_1' }),
      }),
      env,
    );
    expect(refRes.status).toBe(200);
    expect(await refRes.json()).toEqual({
      access_token: 'w_acc_2',
      refresh_token: 'w_ref_2',
      expires_at: 1_800_070_000,
      token_type: 'Bearer',
    });

    const deauthRes = await stravaWorker.fetch(
      new Request('https://proxy.example.dev/strava/deauthorize', {
        method: 'POST',
        headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
        body: JSON.stringify({ access_token: 'w_acc_2' }),
      }),
      env,
    );
    expect(deauthRes.status).toBe(200);
    expect(await deauthRes.json()).toEqual({ ok: true });
    expect(upstreamSpy).toHaveBeenCalledTimes(3);
  });

  it('recovers same-origin config via /health and exchanges OAuth code when settings and env are empty', async () => {
    const origin = 'https://velotorq.com';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${origin}/health`) {
        return jsonRes({
          ok: true,
          service: 'velotorq-strava-oauth',
          configured: true,
          client_id: '14778',
        });
      }
      if (url === `${origin}/strava/exchange`) {
        return jsonRes({
          access_token: 'recovered_acc',
          refresh_token: 'recovered_ref',
          expires_at: 1_800_090_000,
          token_type: 'Bearer',
          athlete: { id: 101, firstname: 'Chandler', lastname: 'S', username: 'chandler' },
        });
      }
      return jsonRes({ error: 'unexpected' }, 404);
    });

    const health = await checkStravaProxyHealth(origin, fetchMock);
    expect(health.ok).toBe(true);
    expect(health.configured).toBe(true);
    expect(health.clientId).toBe('14778');

    const resolved = resolveStravaConfig(
      { stravaClientId: '', stravaProxyUrl: '' },
      { proxyUrl: origin, clientId: health.clientId },
    );
    expect(resolved).toEqual({ clientId: '14778', proxyUrl: origin });

    const session = await exchangeStravaCode(resolved, 'cb-code-123', fetchMock);
    expect(session.accessToken).toBe('recovered_acc');
    expect(formatStravaAthleteName(session.athlete)).toBe('Chandler S');
  });
});
