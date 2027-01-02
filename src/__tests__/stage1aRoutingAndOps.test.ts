import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error Build helper is plain ES module JS
import { shouldPrecacheForLanding } from '../../scripts/sw-precache-filter.mjs';
import { resolveAppRoute } from '../RootRouter';
import { buildTrainerDiagnostics, trackFunnelEvent } from '../services/opsClient';
import { checkStravaProxyHealth } from '../services/exporters/stravaClient';
import {
  buildSentryEnvelope,
  captureClientException,
  configureSentryDsn,
  getConfiguredSentryDsn,
  getRuntimeTurnstileSiteKey,
  initSentryErrorTracking,
  loadRuntimeSentryDsnFromHealth,
  parseSentryDsn,
  resetSentryClientStateForTests,
} from '../services/sentryClient';
import type { TrainerTelemetry } from '../types/ride';
// @ts-expect-error Cloudflare Worker source is plain ES module JS
import worker, { resetWorkerRateLimitsForTests } from '../../workers/strava-oauth/src/index.js';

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
  const reports: Array<{
    category: string;
    description: string;
    trainer_model: string | null;
    reply_email: string | null;
    protocol: string | null;
    created_at: string;
  }> = [];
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
              if (sql.includes('SELECT COUNT(*) AS cnt FROM waitlist WHERE email_sent_at >= ?1')) {
                const cutoffMs = Date.parse(String(args[0]));
                let cnt = 0;
                for (const row of waitlist.values()) {
                  if (row.email_sent_at && Date.parse(row.email_sent_at) >= cutoffMs) {
                    cnt += 1;
                  }
                }
                return { cnt };
              }
              if (sql.includes('SELECT COUNT(*) AS cnt FROM trainer_reports WHERE created_at >= ?1')) {
                const cutoffMs = Date.parse(String(args[0]));
                const cnt = reports.filter((r) => Date.parse(r.created_at) >= cutoffMs).length;
                return { cnt };
              }
              if (
                sql.includes(
                  'SELECT COUNT(*) AS cnt FROM trainer_reports WHERE reply_email = ?1 AND created_at >= ?2',
                )
              ) {
                const email = String(args[0]).toLowerCase();
                const cutoffMs = Date.parse(String(args[1]));
                const cnt = reports.filter(
                  (r) =>
                    r.reply_email?.toLowerCase() === email &&
                    Date.parse(r.created_at) >= cutoffMs,
                ).length;
                return { cnt };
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
                  reply_email: args[3] === null ? null : String(args[3]),
                  protocol: args[4] === null ? null : String(args[4]),
                  created_at:
                    typeof args[11] === 'string' && args[11]
                      ? args[11]
                      : new Date().toISOString(),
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
  beforeEach(() => {
    resetWorkerRateLimitsForTests();
  });

  afterEach(() => {
    resetWorkerRateLimitsForTests();
    vi.useRealTimers();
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

  it('locks production ALLOWED_ORIGINS in wrangler.jsonc while preserving run_worker_first routes', () => {
    const wranglerPath = path.resolve(process.cwd(), 'wrangler.jsonc');
    const config = JSON.parse(fs.readFileSync(wranglerPath, 'utf8')) as {
      vars: { ALLOWED_ORIGINS: string };
      assets: { run_worker_first: string[] };
    };
    const origins = config.vars.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
    expect(origins).toContain('https://velotorq.com');
    expect(origins).not.toContain('http://localhost:5173');
    expect(origins).not.toContain('http://127.0.0.1:5173');
    expect(origins).not.toContain('https://waashen.github.io');

    for (const route of ['/health', '/strava/*', '/billing/*', '/sync/*', '/ops/*']) {
      expect(config.assets.run_worker_first).toContain(route);
    }
  });

  it('enforces trainer-report cooldowns, hourly IP cap, and D1 Resend burst/replyEmail guards', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T12:00:00.000Z'));

    const db = makeMockD1();
    const resendSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(JSON.stringify({ id: 'em_tr' }), { status: 200 }),
    );
    const env = {
      ALLOWED_ORIGINS: 'https://velotorq.com',
      DB: db,
      RESEND_API_KEY: 're_test_key',
    };

    const makeReportReq = (
      ip: string,
      overrides: Record<string, unknown> = {},
    ) =>
      new Request('https://velotorq.com/ops/trainer-report', {
        method: 'POST',
        headers: {
          Origin: 'https://velotorq.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
        },
        body: JSON.stringify({
          category: 'pairing',
          trainerModel: 'Tacx Flux 2',
          description: 'Trainer dropped ERG connection during warm-up block.',
          diagnostics: { protocol: 'FTMS', bleSupported: true },
          ...overrides,
        }),
      });

    // Validation error (400) must not consume the 60s IP cooldown
    const invalidRes = await worker.fetch(
      makeReportReq('203.0.113.10', { description: 'no' }),
      env,
    );
    expect(invalidRes.status).toBe(400);

    const firstOk = await worker.fetch(makeReportReq('203.0.113.10'), env);
    expect(firstOk.status).toBe(200);
    expect(await firstOk.json()).toEqual({ ok: true, saved: true, emailed: true });
    expect(resendSpy).toHaveBeenCalledTimes(1);

    // Immediate duplicate from same IP hits 60s cooldown without DB insert or Resend call
    const tooSoon = await worker.fetch(makeReportReq('203.0.113.10'), env);
    expect(tooSoon.status).toBe(429);
    expect(Number(tooSoon.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    expect(db.reports).toHaveLength(1);
    expect(resendSpy).toHaveBeenCalledTimes(1);

    // Advance 61s between reports to hit the 5/hour IP cap
    for (let i = 0; i < 4; i += 1) {
      vi.advanceTimersByTime(61_000);
      const res = await worker.fetch(makeReportReq('203.0.113.10'), env);
      expect(res.status).toBe(200);
    }
    vi.advanceTimersByTime(61_000);
    const sixth = await worker.fetch(makeReportReq('203.0.113.10'), env);
    expect(sixth.status).toBe(429);
    expect(db.reports).toHaveLength(5);

    // Duplicate replyEmail across rotated IPs within 5 min saves to D1 but skips Resend
    const replyFirst = await worker.fetch(
      makeReportReq('198.51.100.1', { replyEmail: 'dup@example.com' }),
      env,
    );
    expect(replyFirst.status).toBe(200);
    expect(await replyFirst.json()).toEqual({ ok: true, saved: true, emailed: true });
    const countBeforeDup = resendSpy.mock.calls.length;

    const replyDup = await worker.fetch(
      makeReportReq('198.51.100.2', { replyEmail: 'DUP@example.com' }),
      env,
    );
    expect(replyDup.status).toBe(200);
    expect(await replyDup.json()).toEqual({ ok: true, saved: true, emailed: false });
    expect(resendSpy).toHaveBeenCalledTimes(countBeforeDup);

    // Fill up to 10 reports in the last hour across distinct IPs, then verify D1 hourly Resend cap
    for (let i = 0; i < 3; i += 1) {
      const res = await worker.fetch(makeReportReq(`198.51.100.${10 + i}`), env);
      expect(res.status).toBe(200);
    }
    expect(db.reports).toHaveLength(10);
    const countAtCap = resendSpy.mock.calls.length;

    const overCap = await worker.fetch(makeReportReq('198.51.100.99'), env);
    expect(overCap.status).toBe(200);
    expect(await overCap.json()).toEqual({ ok: true, saved: true, emailed: false });
    expect(db.reports).toHaveLength(11);
    expect(resendSpy).toHaveBeenCalledTimes(countAtCap);
  });

  it('rate-limits waitlist signups per IP and enforces D1 hourly Resend burst cap', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T14:00:00.000Z'));

    const db = makeMockD1();
    const resendSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(JSON.stringify({ id: 'em_wl' }), { status: 200 }),
    );
    const env = {
      ALLOWED_ORIGINS: 'https://velotorq.com',
      DB: db,
      RESEND_API_KEY: 're_test_key',
    };

    const makeWaitlistReq = (ip: string, email: string) =>
      new Request('https://velotorq.com/billing/waitlist', {
        method: 'POST',
        headers: {
          Origin: 'https://velotorq.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
        },
        body: JSON.stringify({ email, source: 'beta_waitlist' }),
      });

    // Single IP can submit up to 5 distinct emails within 10 min; 6th returns 429
    for (let i = 1; i <= 5; i += 1) {
      const res = await worker.fetch(makeWaitlistReq('203.0.113.50', `u${i}@example.com`), env);
      expect(res.status).toBe(200);
    }
    const blocked = await worker.fetch(makeWaitlistReq('203.0.113.50', 'u6@example.com'), env);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    expect(resendSpy).toHaveBeenCalledTimes(5);

    // Recovers after 10 min window passes
    vi.advanceTimersByTime(10 * 60 * 1000 + 1000);
    const recovered = await worker.fetch(makeWaitlistReq('203.0.113.50', 'u6@example.com'), env);
    expect(recovered.status).toBe(200);
    expect(await recovered.json()).toEqual({ ok: true, saved: true, emailed: true });

    // Cross-isolate D1 hourly Resend cap (25 emailed in last hour)
    for (let i = 7; i <= 25; i += 1) {
      const res = await worker.fetch(makeWaitlistReq(`198.51.100.${i}`, `u${i}@example.com`), env);
      expect(res.status).toBe(200);
    }
    expect(resendSpy).toHaveBeenCalledTimes(25);

    const overHourlyCap = await worker.fetch(
      makeWaitlistReq('198.51.100.200', 'u26@example.com'),
      env,
    );
    expect(overHourlyCap.status).toBe(200);
    expect(await overHourlyCap.json()).toEqual({ ok: true, saved: true, emailed: false });
    expect(db.waitlist.has('u26@example.com')).toBe(true);
    expect(resendSpy).toHaveBeenCalledTimes(25);
  });

  it('rate-limits /ops/event floods per IP without affecting other IPs', async () => {
    const db = makeMockD1();
    const env = { ALLOWED_ORIGINS: 'https://velotorq.com', DB: db };

    const makeEvtReq = (ip: string) =>
      new Request('https://velotorq.com/ops/event', {
        method: 'POST',
        headers: {
          Origin: 'https://velotorq.com',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
        },
        body: JSON.stringify({ event: 'landing_view', path: '/' }),
      });

    for (let i = 0; i < 30; i += 1) {
      const res = await worker.fetch(makeEvtReq('203.0.113.77'), env);
      expect(res.status).toBe(200);
    }
    const flooded = await worker.fetch(makeEvtReq('203.0.113.77'), env);
    expect(flooded.status).toBe(429);
    expect(Number(flooded.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    expect(db.events).toHaveLength(30);

    const otherIp = await worker.fetch(makeEvtReq('203.0.113.78'), env);
    expect(otherIp.status).toBe(200);
    expect(db.events).toHaveLength(31);
  });

  it('enforces Turnstile siteverify (action, hostname, fail-closed) when TURNSTILE_SECRET_KEY is set', async () => {
    const db = makeMockD1();
    const env = {
      ALLOWED_ORIGINS: 'https://velotorq.com,https://www.velotorq.com',
      DB: db,
      TURNSTILE_SECRET_KEY: 'ts_secret_test',
      TURNSTILE_SITE_KEY: '0x4AAA_sitekey',
    };

    const healthRes = await worker.fetch(new Request('https://velotorq.com/health'), env);
    expect((await healthRes.json()).turnstile_site_key).toBe('0x4AAA_sitekey');

    const postReport = (ip: string, turnstileToken?: string) =>
      worker.fetch(
        new Request('https://velotorq.com/ops/trainer-report', {
          method: 'POST',
          headers: {
            Origin: 'https://velotorq.com',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': ip,
          },
          body: JSON.stringify({
            category: 'erg_resistance',
            description: 'ERG watts stuck at baseline after sprint.',
            diagnostics: { protocol: 'FTMS' },
            ...(turnstileToken !== undefined ? { turnstileToken } : {}),
          }),
        }),
        env,
      );

    // Missing token -> 403 without calling siteverify
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect((await postReport('203.0.113.1')).status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();

    // success: false -> 403
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false }), { status: 200 }),
    );
    expect((await postReport('203.0.113.1', 'bad-tok')).status).toBe(403);

    // Action mismatch -> 403
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, action: 'waitlist', hostname: 'velotorq.com' }),
        { status: 200 },
      ),
    );
    expect((await postReport('203.0.113.1', 'wrong-action')).status).toBe(403);

    // Disallowed hostname -> 403
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, action: 'trainer_report', hostname: 'localhost' }),
        { status: 200 },
      ),
    );
    expect((await postReport('203.0.113.1', 'wrong-host')).status).toBe(403);

    // Upstream 500 -> fail-closed 403
    fetchSpy.mockResolvedValueOnce(new Response('error', { status: 500 }));
    expect((await postReport('203.0.113.1', 'err-500')).status).toBe(403);

    // Network throw -> fail-closed 403
    fetchSpy.mockRejectedValueOnce(new Error('network down'));
    expect((await postReport('203.0.113.1', 'net-err')).status).toBe(403);

    // Valid token -> 200 and sends remoteip from CF-Connecting-IP
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, action: 'trainer_report', hostname: 'velotorq.com' }),
        { status: 200 },
      ),
    );
    const okRes = await postReport('203.0.113.9', 'valid-tok');
    expect(okRes.status).toBe(200);
    const lastCall = fetchSpy.mock.calls[fetchSpy.mock.calls.length - 1];
    expect(String(lastCall[0])).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(String(lastCall[1]?.body)).toContain('remoteip=203.0.113.9');
    expect(String(lastCall[1]?.body)).toContain('response=valid-tok');
    expect(db.reports).toHaveLength(1);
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

  it('loads runtime sentry_dsn and turnstile_site_key from GET /health and fails gracefully on HTML', async () => {
    const dsn = 'https://rtkey@o99999.ingest.us.sentry.io/12345';

    // SPA HTML fallback (e.g. Vite dev server) safely no-ops
    const htmlFetch = vi.fn(
      async () =>
        new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
    );
    expect(await loadRuntimeSentryDsnFromHealth({ fetchFn: htmlFetch })).toBe(false);
    expect(getConfiguredSentryDsn()).toBeNull();

    // Missing sentry_dsn safely no-ops
    const emptyHealthFetch = vi.fn(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    expect(await loadRuntimeSentryDsnFromHealth({ fetchFn: emptyHealthFetch })).toBe(false);
    expect(getConfiguredSentryDsn()).toBeNull();

    // Valid /health payload configures Sentry DSN and Turnstile sitekey
    const healthFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/health') {
        return new Response(
          JSON.stringify({
            ok: true,
            sentry_dsn: dsn,
            turnstile_site_key: '0x4BBB_runtime_key',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 200 });
    });
    expect(await loadRuntimeSentryDsnFromHealth({ fetchFn: healthFetch })).toBe(true);
    expect(getConfiguredSentryDsn()?.rawDsn).toBe(dsn);
    expect(getRuntimeTurnstileSiteKey()).toBe('0x4BBB_runtime_key');
    expect(captureClientException(new Error('runtime error'), { scope: 'health' }, healthFetch)).toBe(true);
    expect(healthFetch).toHaveBeenCalledTimes(2);
    expect(String(healthFetch.mock.calls[1][0])).toContain(
      'https://o99999.ingest.us.sentry.io/api/12345/envelope/',
    );

    // initSentryErrorTracking() triggers runtime /health lookup when VITE_SENTRY_DSN is unset
    resetSentryClientStateForTests();
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      location: { origin: 'https://velotorq.com', pathname: '/app', hostname: 'velotorq.com' },
    });
    const globalHealthSpy = vi.fn(
      async () => new Response(JSON.stringify({ ok: true, sentry_dsn: dsn }), { status: 200 }),
    );
    vi.stubGlobal('fetch', globalHealthSpy);
    initSentryErrorTracking();
    await vi.waitFor(() => {
      expect(getConfiguredSentryDsn()?.rawDsn).toBe(dsn);
    });
    expect(globalHealthSpy).toHaveBeenCalledWith('/health', expect.objectContaining({ method: 'GET' }));

    // checkStravaProxyHealth() also wires sentry_dsn + turnstile_site_key
    resetSentryClientStateForTests();
    const stravaHealth = await checkStravaProxyHealth(
      'https://velotorq.com',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: true,
              configured: true,
              client_id: '14778',
              sentry_dsn: dsn,
              turnstile_site_key: '0x4CCC_strava_health',
            }),
            { status: 200 },
          ),
      ),
    );
    expect(stravaHealth.sentryDsn).toBe(dsn);
    expect(getConfiguredSentryDsn()?.rawDsn).toBe(dsn);
    expect(getRuntimeTurnstileSiteKey()).toBe('0x4CCC_strava_health');
  });
});
