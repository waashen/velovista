import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error Build helper is plain ES module JS
import { shouldPrecacheForLanding } from '../../scripts/sw-precache-filter.mjs';
import { resolveAppRoute } from '../RootRouter';
import { buildTrainerDiagnostics, trackFunnelEvent } from '../services/opsClient';
import {
  buildSentryEnvelope,
  captureClientException,
  configureSentryDsn,
  parseSentryDsn,
  resetSentryClientStateForTests,
} from '../services/sentryClient';
import type { TrainerTelemetry } from '../types/ride';
// @ts-expect-error Cloudflare Worker source is plain ES module JS
import worker from '../../workers/strava-oauth/src/index.js';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    key(i: number) {
      return [...map.keys()][i] ?? null;
    },
    removeItem(k: string) {
      map.delete(k);
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
  };
}

function makeMockD1() {
  const waitlist = new Map<string, { id: number; email: string; source: string; ble_supported: number; email_sent_at: string | null }>();
  const events: Array<{ event_name: string; path: string | null; ble_supported: number; props_json: string | null }> = [];
  const reports: Array<{ category: string; description: string; trainer_model: string | null; protocol: string | null }> = [];
  let nextId = 1;

  return {
    waitlist,
    events,
    reports,
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async first() {
              if (sql.includes('FROM waitlist WHERE email = ?1')) {
                return waitlist.get(String(args[0])) ?? null;
              }
              return null;
            },
            async run() {
              if (sql.includes('INSERT INTO waitlist')) {
                const email = String(args[0]);
                const prev = waitlist.get(email);
                waitlist.set(email, {
                  id: prev?.id ?? nextId++,
                  email,
                  source: String(args[1]),
                  ble_supported: Math.max(prev?.ble_supported ?? 0, Number(args[2])),
                  email_sent_at: prev?.email_sent_at ?? null,
                });
                return { success: true };
              }
              if (sql.includes('UPDATE waitlist SET email_sent_at = ?1')) {
                const email = String(args[1]);
                const prev = waitlist.get(email);
                if (prev) prev.email_sent_at = String(args[0]);
                return { success: true };
              }
              if (sql.includes('INSERT INTO funnel_events')) {
                events.push({
                  event_name: String(args[0]),
                  path: args[1] === null ? null : String(args[1]),
                  ble_supported: Number(args[2]),
                  props_json: args[3] === null ? null : String(args[3]),
                });
                return { success: true };
              }
              if (sql.includes('INSERT INTO trainer_reports')) {
                reports.push({
                  trainer_model: args[0] === null ? null : String(args[0]),
                  category: String(args[1]),
                  description: String(args[2]),
                  protocol: args[4] === null ? null : String(args[4]),
                });
                return { success: true };
              }
              return { success: true };
            },
          };
        },
      };
    },
  };
}

describe('Stage 1A routing, manifest & SW precache hygiene', () => {
  it('resolves /, /app, /app/*, /privacy, /terms, and forwards legacy Strava OAuth callbacks', () => {
    expect(resolveAppRoute('/')).toEqual({ view: 'landing' });
    expect(resolveAppRoute('/unknown-page')).toEqual({ view: 'landing' });
    expect(resolveAppRoute('/app')).toEqual({ view: 'app' });
    expect(resolveAppRoute('/app/')).toEqual({ view: 'app' });
    expect(resolveAppRoute('/app/ride')).toEqual({ view: 'app' });
    expect(resolveAppRoute('/privacy')).toEqual({ view: 'privacy' });
    expect(resolveAppRoute('/terms')).toEqual({ view: 'terms' });
    expect(resolveAppRoute('/', '?code=abc&state=xyz&scope=read,activity:write')).toEqual({
      view: 'app',
      forwardToAppUrl: '/app?code=abc&state=xyz&scope=read,activity:write',
    });
    expect(resolveAppRoute('/', '?error=access_denied&state=xyz')).toEqual({
      view: 'app',
      forwardToAppUrl: '/app?error=access_denied&state=xyz',
    });
  });

  it('excludes heavy 3D/GLB/WASM/cockpit chunks from `/` SW precache', () => {
    expect(shouldPrecacheForLanding('/')).toBe(true);
    expect(shouldPrecacheForLanding('/index.html')).toBe(true);
    expect(shouldPrecacheForLanding('/manifest.webmanifest')).toBe(true);
    expect(shouldPrecacheForLanding('/assets/index-abc123.js')).toBe(true);
    expect(shouldPrecacheForLanding('/assets/react-vendor-xyz.js')).toBe(true);

    expect(shouldPrecacheForLanding('/models/cyclist/male-cyclist.glb')).toBe(false);
    expect(shouldPrecacheForLanding('/models/cyclist/female-cyclist.glb')).toBe(false);
    expect(shouldPrecacheForLanding('/images/styles/power-climber.svg')).toBe(false);
    expect(shouldPrecacheForLanding('/images/routes/grimsel-pass.webp')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/three-vendor-DJFZA2-6.js')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/ez-tree.es-C5hTfWSm.js')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/ez-tree-bark-pine-color-abc123.webp')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/GLTFLoader-abc123.js')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/ThreeRoadStage-BOMyM9ry.js')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/terrainEngine-B8EaZfpt.js')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/draco_decoder-C32yEggz.wasm')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/mp4-muxer-DfemXBDT.js')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/GarageModal-D-cLEx4v.js')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/SettingsSummaryModal-DSOqePuY.js')).toBe(false);
    expect(shouldPrecacheForLanding('/assets/App-12345.js')).toBe(false);
  });

  it('removed duplicate workers/strava-oauth/wrangler.toml and configured root-absolute manifest', () => {
    const legacyToml = path.resolve(process.cwd(), 'workers/strava-oauth/wrangler.toml');
    expect(fs.existsSync(legacyToml)).toBe(false);

    const manifestPath = path.resolve(process.cwd(), 'public/manifest.webmanifest');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      start_url: string;
      scope: string;
      icons: Array<{ src: string }>;
    };
    expect(manifest.start_url).toBe('/app');
    expect(manifest.scope).toBe('/');
    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('/')).toBe(true);
    }
  });
});

describe('Stage 1A Worker hardening, waitlist, funnel events & trainer reports', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('redirects www.velotorq.com to apex velotorq.com with 301 preserving path and query', async () => {
    const res = await worker.fetch(
      new Request('https://www.velotorq.com/app?route=grimsel', { method: 'GET' }),
      {},
    );
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe('https://velotorq.com/app?route=grimsel');
  });

  it('rejects POST and OPTIONS requests missing Origin header with 403', async () => {
    const env = {
      ALLOWED_ORIGINS: 'https://velotorq.com',
      DB: makeMockD1(),
    };
    const optRes = await worker.fetch(
      new Request('https://velotorq.com/strava/exchange', { method: 'OPTIONS' }),
      env,
    );
    expect(optRes.status).toBe(403);

    const postRes = await worker.fetch(
      new Request('https://velotorq.com/ops/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'landing_view' }),
      }),
      env,
    );
    expect(postRes.status).toBe(403);

    // GET /health remains accessible without Origin
    const healthRes = await worker.fetch(new Request('https://velotorq.com/health'), env);
    expect(healthRes.status).toBe(200);
    expect((await healthRes.json()).d1_configured).toBe(true);
  });

  it('upserts waitlist emails in D1, sends via Resend with cooldown, and falls back when key unset', async () => {
    const db = makeMockD1();
    const sendSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'em_123' }), { status: 200 }),
    );
    const env = {
      ALLOWED_ORIGINS: 'https://velotorq.com',
      DB: db,
      RESEND_API_KEY: 're_test_key',
    };

    const badRes = await worker.fetch(
      new Request('https://velotorq.com/billing/waitlist', {
        method: 'POST',
        headers: { Origin: 'https://velotorq.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email' }),
      }),
      env,
    );
    expect(badRes.status).toBe(400);

    const first = await worker.fetch(
      new Request('https://velotorq.com/billing/waitlist', {
        method: 'POST',
        headers: { Origin: 'https://velotorq.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'Rider@Example.com',
          source: 'mobile_laptop_link',
          bleSupported: false,
        }),
      }),
      env,
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, saved: true, emailed: true });
    expect(db.waitlist.has('rider@example.com')).toBe(true);
    expect(sendSpy).toHaveBeenCalledTimes(1);

    // Second request within 10-minute cooldown saves cleanly without re-emailing
    const second = await worker.fetch(
      new Request('https://velotorq.com/billing/waitlist', {
        method: 'POST',
        headers: { Origin: 'https://velotorq.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'rider@example.com',
          source: 'beta_waitlist',
          bleSupported: true,
        }),
      }),
      env,
    );
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ ok: true, saved: true, emailed: false });
    expect(sendSpy).toHaveBeenCalledTimes(1);

    // Graceful fallback when RESEND_API_KEY is unset
    const noResend = await worker.fetch(
      new Request('https://velotorq.com/billing/waitlist', {
        method: 'POST',
        headers: { Origin: 'https://velotorq.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'second@example.com', source: 'beta_waitlist' }),
      }),
      { ALLOWED_ORIGINS: 'https://velotorq.com', DB: db },
    );
    expect(noResend.status).toBe(200);
    expect(await noResend.json()).toEqual({ ok: true, saved: true, emailed: false });
  });

  it('persists allowlisted funnel events and trainer reports in D1', async () => {
    const db = makeMockD1();
    const env = { ALLOWED_ORIGINS: 'https://velotorq.com', DB: db };

    const badEvt = await worker.fetch(
      new Request('https://velotorq.com/ops/event', {
        method: 'POST',
        headers: { Origin: 'https://velotorq.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'arbitrary_event' }),
      }),
      env,
    );
    expect(badEvt.status).toBe(400);

    const okEvt = await worker.fetch(
      new Request('https://velotorq.com/ops/event', {
        method: 'POST',
        headers: { Origin: 'https://velotorq.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'landing_view', path: '/', bleSupported: true }),
      }),
      env,
    );
    expect(okEvt.status).toBe(200);
    expect(db.events).toHaveLength(1);

    const badReport = await worker.fetch(
      new Request('https://velotorq.com/ops/trainer-report', {
        method: 'POST',
        headers: { Origin: 'https://velotorq.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'pairing', description: 'hi' }),
      }),
      env,
    );
    expect(badReport.status).toBe(400);

    const okReport = await worker.fetch(
      new Request('https://velotorq.com/ops/trainer-report', {
        method: 'POST',
        headers: { Origin: 'https://velotorq.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'erg_resistance',
          trainerModel: 'Wahoo KICKR Core',
          description: 'ERG target did not settle after shifting back from SIM mode.',
          diagnostics: { protocol: 'FTMS', bleSupported: true, controlPointReady: true },
        }),
      }),
      env,
    );
    expect(okReport.status).toBe(200);
    expect(db.reports).toHaveLength(1);
    expect(db.reports[0].trainer_model).toBe('Wahoo KICKR Core');
  });
});

describe('Stage 1A client ops & lightweight Sentry telemetry', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', makeMemoryStorage());
    resetSentryClientStateForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds trainer diagnostics and deduplicates session funnel events', () => {
    const telemetry: TrainerTelemetry = {
      powerW: 200,
      cadenceRpm: 88,
      trainerSpeedKmh: 31,
      heartRateBpm: 145,
      connected: true,
      deviceName: 'KICKR CORE 1234',
      hrConnected: false,
      hrDeviceName: null,
      simModeActive: false,
      controlPointReady: true,
      lastError: null,
      protocol: 'FTMS',
    };
    const diag = buildTrainerDiagnostics(telemetry, { controlMode: 'ERG' });
    expect(diag.deviceName).toBe('KICKR CORE 1234');
    expect(diag.protocol).toBe('FTMS');
    expect(diag.controlMode).toBe('ERG');
    expect(diag.appVersion).toBe('1.2.0');

    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    trackFunnelEvent('landing_view', { bleSupported: true }, { oncePerSessionKey: 'landing', fetchFn: fetchMock });
    trackFunnelEvent('landing_view', { bleSupported: true }, { oncePerSessionKey: 'landing', fetchFn: fetchMock });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('parses Sentry DSN, formats envelopes, deduplicates messages, and no-ops without DSN', () => {
    expect(parseSentryDsn('')).toBeNull();
    expect(parseSentryDsn('not-a-dsn')).toBeNull();

    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    expect(captureClientException(new Error('no dsn'), undefined, fetchMock)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    const parsed = parseSentryDsn('https://abc123@o12345.ingest.us.sentry.io/67890');
    expect(parsed).toEqual({
      endpointUrl: 'https://o12345.ingest.us.sentry.io/api/67890/envelope/',
      publicKey: 'abc123',
      projectId: '67890',
      rawDsn: 'https://abc123@o12345.ingest.us.sentry.io/67890',
    });

    const envText = buildSentryEnvelope(parsed!, new Error('Boom'), { scope: 'test' });
    const lines = envText.split('\n');
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[0]).dsn).toBe(parsed!.rawDsn);
    expect(JSON.parse(lines[2]).exception.values[0].value).toBe('Boom');

    expect(configureSentryDsn(parsed!.rawDsn)).toBe(true);
    expect(captureClientException(new Error('dup'), { scope: 'a' }, fetchMock)).toBe(true);
    expect(captureClientException(new Error('dup'), { scope: 'a' }, fetchMock)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
