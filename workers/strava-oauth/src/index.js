const STRAVA_TOKEN_URL = 'https://www.strava.com/oauth/token';
const STRAVA_DEAUTHORIZE_URL = 'https://www.strava.com/oauth/deauthorize';
const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const WAITLIST_COOLDOWN_MS = 10 * 60 * 1000;
const WAITLIST_RAW_IP_WINDOW_MS = 10 * 60 * 1000;
const WAITLIST_RAW_IP_MAX = 15;
const WAITLIST_IP_WINDOW_MS = 10 * 60 * 1000;
const WAITLIST_IP_MAX = 5;
const MAX_WAITLIST_EMAILS_PER_HOUR = 25;

const EVENT_IP_WINDOW_MS = 60 * 1000;
const EVENT_IP_MAX = 30;

const TRAINER_REPORT_RAW_IP_WINDOW_MS = 10 * 60 * 1000;
const TRAINER_REPORT_RAW_IP_MAX = 15;
const TRAINER_REPORT_COOLDOWN_MS = 60 * 1000;
const TRAINER_REPORT_HOURLY_IP_WINDOW_MS = 60 * 60 * 1000;
const TRAINER_REPORT_HOURLY_IP_MAX = 5;
const TRAINER_REPORT_REPLY_EMAIL_COOLDOWN_MS = 5 * 60 * 1000;
const MAX_TRAINER_REPORT_EMAILS_PER_HOUR = 10;

const MAX_RATE_BUCKETS = 2048;
const rateBuckets = new Map();

export function resetWorkerRateLimitsForTests() {
  rateBuckets.clear();
}

function getClientIp(request) {
  return request.headers.get('CF-Connecting-IP')?.trim() || 'unknown';
}

function pruneRateBuckets(nowMs) {
  for (const [key, entry] of rateBuckets) {
    if (!entry || entry.expiresAt <= nowMs) {
      rateBuckets.delete(key);
    }
  }
  while (rateBuckets.size >= MAX_RATE_BUCKETS) {
    const oldestKey = rateBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    rateBuckets.delete(oldestKey);
  }
}

function checkSlidingWindow(bucketKey, maxCount, windowMs, nowMs, { commit = true } = {}) {
  const existing = rateBuckets.get(bucketKey);
  const cutoff = nowMs - windowMs;
  const timestamps = existing
    ? existing.timestamps.filter((ts) => ts > cutoff)
    : [];

  if (timestamps.length >= maxCount) {
    const retryAfterMs = Math.max(1000, timestamps[0] + windowMs - nowMs);
    if (existing) {
      existing.timestamps = timestamps;
      existing.expiresAt = timestamps[timestamps.length - 1] + windowMs;
    }
    return { allowed: false, retryAfterMs };
  }

  if (commit) {
    if (!existing && rateBuckets.size >= MAX_RATE_BUCKETS) {
      pruneRateBuckets(nowMs);
    }
    timestamps.push(nowMs);
    rateBuckets.set(bucketKey, {
      timestamps,
      expiresAt: nowMs + windowMs,
    });
  } else if (existing) {
    if (timestamps.length === 0) {
      rateBuckets.delete(bucketKey);
    } else {
      existing.timestamps = timestamps;
      existing.expiresAt = timestamps[timestamps.length - 1] + windowMs;
    }
  }

  return { allowed: true, retryAfterMs: 0 };
}

function rateLimitResponse(message, retryAfterMs, corsHeaders) {
  const retryAfterSec = Math.max(1, Math.ceil(retryAfterMs / 1000));
  const headers = new Headers(corsHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('Retry-After', String(retryAfterSec));
  return new Response(JSON.stringify({ error: message, retryAfterSec }), {
    status: 429,
    headers,
  });
}

function resolveHourlyCap(rawValue, fallback) {
  if (rawValue === undefined || rawValue === null || rawValue === '') return fallback;
  const parsed = Number(rawValue);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function resolveExpectedTurnstileHostnames(env, url, allowedOrigins) {
  const explicit = env?.TURNSTILE_HOSTNAMES;
  if (typeof explicit === 'string' && explicit.trim()) {
    return new Set(
      explicit
        .split(',')
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean),
    );
  }
  const hosts = new Set();
  if (url?.hostname) hosts.add(url.hostname.toLowerCase());
  for (const origin of allowedOrigins) {
    try {
      const parsed = new URL(origin);
      if (parsed.hostname) hosts.add(parsed.hostname.toLowerCase());
    } catch {
      // ignore malformed origin entry
    }
  }
  return hosts;
}

async function verifyTurnstileToken({ env, body, expectedAction, clientIp, url, allowedOrigins }) {
  const secret = typeof env?.TURNSTILE_SECRET_KEY === 'string' ? env.TURNSTILE_SECRET_KEY.trim() : '';
  if (!secret) {
    return { ok: true, skipped: true };
  }

  const rawToken = body?.turnstileToken ?? body?.['cf-turnstile-response'];
  if (typeof rawToken !== 'string' || rawToken.length === 0 || rawToken.length > 2048) {
    return {
      ok: false,
      status: 403,
      error: 'Security verification required. Please complete the check and try again.',
    };
  }

  const expectedHostnames = resolveExpectedTurnstileHostnames(env, url, allowedOrigins);
  if (expectedHostnames.size === 0) {
    return {
      ok: false,
      status: 403,
      error: 'Security verification failed. Please try again later.',
    };
  }

  const form = new URLSearchParams({
    secret,
    response: rawToken,
  });
  if (clientIp && clientIp !== 'unknown') {
    form.set('remoteip', clientIp);
  }

  let result;
  try {
    const res = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: form.toString(),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 403,
        error: 'Security verification failed. Please refresh and try again.',
      };
    }
    result = await res.json();
  } catch {
    return {
      ok: false,
      status: 403,
      error: 'Security verification failed. Please try again.',
    };
  }

  const returnedHost = typeof result?.hostname === 'string' ? result.hostname.toLowerCase() : '';
  if (
    !result?.success ||
    result.action !== expectedAction ||
    !expectedHostnames.has(returnedHost)
  ) {
    return {
      ok: false,
      status: 403,
      error: 'Security verification failed. Please complete the check and try again.',
    };
  }

  return { ok: true, skipped: false };
}
const ALLOWED_WAITLIST_SOURCES = new Set(['mobile_laptop_link', 'beta_waitlist', 'app_banner']);
const ALLOWED_FUNNEL_EVENTS = new Set([
  'landing_view',
  'cockpit_launch',
  'email_to_laptop',
  'waitlist_signup',
  'trainer_pair_success',
  'trainer_pair_error',
  'pwa_install',
  'trainer_issue_report',
  'trial_start',
  'upgrade_click',
  'subscription_pause',
]);
const ALLOWED_REPORT_CATEGORIES = new Set([
  'pairing',
  'erg_resistance',
  'virtual_shifting',
  'dropout',
  'telemetry',
  'other',
]);

function parseAllowedOrigins(env) {
  const raw = env?.ALLOWED_ORIGINS ?? '';
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function buildCorsHeaders(requestOrigin, allowedOrigins, isSameOrigin) {
  const headers = new Headers({
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  });
  if (requestOrigin && (isSameOrigin || allowedOrigins.includes(requestOrigin))) {
    headers.set('Access-Control-Allow-Origin', requestOrigin);
  }
  return headers;
}

function jsonResponse(body, status, corsHeaders) {
  const headers = new Headers(corsHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers });
}

function sanitizeAthlete(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: raw.id,
    firstname: typeof raw.firstname === 'string' ? raw.firstname : '',
    lastname: typeof raw.lastname === 'string' ? raw.lastname : '',
    username: typeof raw.username === 'string' ? raw.username : '',
    profile_medium: typeof raw.profile_medium === 'string' ? raw.profile_medium : '',
  };
}

function clampString(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function normalizeEmail(raw) {
  const email = clampString(raw, 254).toLowerCase();
  if (!email || !EMAIL_RE.test(email)) return null;
  return email;
}

function escapeHtml(raw) {
  return String(raw)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function readJsonBody(request, maxBytes = 32768) {
  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }
  try {
    const text = await request.text();
    if (!text || text.length > maxBytes) {
      return null;
    }
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function sendResendEmail(env, payload) {
  const apiKey = env?.RESEND_API_KEY;
  if (!apiKey) return { ok: false, skipped: true };
  try {
    const res = await fetch(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.error(JSON.stringify({ event: 'resend_send_failed', status: res.status }));
      return { ok: false, status: res.status };
    }
    return { ok: true, status: res.status };
  } catch {
    console.error(JSON.stringify({ event: 'resend_send_error' }));
    return { ok: false, error: 'network' };
  }
}

function buildWaitlistEmailMessage(env, email, source) {
  const from = env?.RESEND_FROM_EMAIL || 'VeloTorq <support@velotorq.com>';
  if (source === 'mobile_laptop_link') {
    return {
      from,
      reply_to: 'support@velotorq.com',
      to: [email],
      subject: 'Your VeloTorq Cockpit Link (Open in Desktop Chrome or Edge)',
      text: [
        'Ready to ride?',
        '',
        'Open VeloTorq on your pain-cave laptop in desktop Chrome, Edge, or Brave to pair your Bluetooth FTMS smart trainer:',
        'https://velotorq.com/app',
        '',
        'Grimsel Pass is free forever during beta — no massive downloads, no proprietary shifting hardware.',
        '',
        'Questions or trainer pairing feedback? Just reply to this email (support@velotorq.com).',
      ].join('\n'),
      html:
        '<div style="font-family:Inter,Arial,sans-serif;line-height:1.5;color:#0f172a;max-width:540px">' +
        '<h2 style="margin:0 0 12px">Your VeloTorq Cockpit Link</h2>' +
        '<p>Open this link on your pain-cave laptop in desktop <strong>Chrome, Edge, or Brave</strong> to pair your Bluetooth FTMS smart trainer:</p>' +
        '<p style="margin:18px 0"><a href="https://velotorq.com/app" style="background:#0284c7;color:#ffffff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:700">Launch VeloTorq Cockpit &rarr;</a></p>' +
        '<p style="color:#475569;font-size:13px">Grimsel Pass is free forever during beta &mdash; zero multi-gigabyte updates and native 24-speed virtual shifting.</p>' +
        '<p style="color:#475569;font-size:13px">Questions or trainer feedback? Reply to <a href="mailto:support@velotorq.com">support@velotorq.com</a>.</p>' +
        '</div>',
    };
  }

  return {
    from,
    reply_to: 'support@velotorq.com',
    to: [email],
    subject: "You're on the VeloTorq Beta & Founding Rider List",
    text: [
      'Thanks for joining the VeloTorq beta list!',
      '',
      'You can ride Grimsel Pass right now in desktop Chrome, Edge, or Brave (free forever):',
      'https://velotorq.com/app',
      '',
      "We'll email you when new curated routes, Slim Watch & Train ERG mode, and early Founding Rider Pass access open up.",
      '',
      'Questions or trainer feedback? Reply directly to support@velotorq.com.',
    ].join('\n'),
    html:
      '<div style="font-family:Inter,Arial,sans-serif;line-height:1.5;color:#0f172a;max-width:540px">' +
      "<h2 style=\"margin:0 0 12px\">You're on the VeloTorq Beta List</h2>" +
      '<p>Thanks for signing up! You can ride <strong>Grimsel Pass</strong> right now in desktop Chrome, Edge, or Brave (free forever):</p>' +
      '<p style="margin:18px 0"><a href="https://velotorq.com/app" style="background:#0284c7;color:#ffffff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:700">Open VeloTorq Cockpit &rarr;</a></p>' +
      "<p style=\"color:#475569;font-size:13px\">We'll notify you as soon as new curated routes, Slim Watch &amp; Train mode, and Founding Rider Pass early access open up.</p>" +
      '<p style="color:#475569;font-size:13px">Have trainer feedback? Reply to <a href="mailto:support@velotorq.com">support@velotorq.com</a>.</p>' +
      '</div>',
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Canonical host redirect: www.velotorq.com -> velotorq.com (301)
    if (url.hostname === 'www.velotorq.com') {
      const target = `https://velotorq.com${url.pathname}${url.search}`;
      return Response.redirect(target, 301);
    }

    const allowedOrigins = parseAllowedOrigins(env);
    const requestOrigin = request.headers.get('Origin')?.replace(/\/+$/, '') ?? '';
    const isSameOrigin = Boolean(requestOrigin && requestOrigin === url.origin);
    const originAllowed =
      Boolean(requestOrigin) && (isSameOrigin || allowedOrigins.includes(requestOrigin));
    const corsHeaders = buildCorsHeaders(requestOrigin, allowedOrigins, isSameOrigin);

    if (request.method === 'OPTIONS') {
      if (!originAllowed) {
        return jsonResponse({ error: 'Origin not allowed' }, 403, corsHeaders);
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method === 'GET' && url.pathname === '/health') {
      const configured = Boolean(env?.STRAVA_CLIENT_ID && env?.STRAVA_CLIENT_SECRET);
      const payload = {
        ok: true,
        service: 'velotorq-strava-oauth',
        configured,
        d1_configured: Boolean(env?.DB),
      };
      if (env?.STRAVA_CLIENT_ID) {
        payload.client_id = String(env.STRAVA_CLIENT_ID);
      }
      if (env?.SENTRY_DSN) {
        payload.sentry_dsn = String(env.SENTRY_DSN);
      }
      if (env?.TURNSTILE_SITE_KEY) {
        payload.turnstile_site_key = String(env.TURNSTILE_SITE_KEY);
      }
      return jsonResponse(payload, 200, corsHeaders);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
    }

    if (!originAllowed) {
      return jsonResponse({ error: 'Origin not allowed' }, 403, corsHeaders);
    }

    if (url.pathname === '/strava/exchange' || url.pathname === '/strava/refresh') {
      const clientId = env?.STRAVA_CLIENT_ID;
      const clientSecret = env?.STRAVA_CLIENT_SECRET;
      if (!clientId || !clientSecret) {
        return jsonResponse(
          { error: 'Strava proxy secrets are not configured on this Worker.' },
          503,
          corsHeaders,
        );
      }

      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }

      const isExchange = url.pathname === '/strava/exchange';
      const tokenField = isExchange ? 'code' : 'refresh_token';
      const tokenValue = typeof body[tokenField] === 'string' ? body[tokenField].trim() : '';
      if (!tokenValue) {
        return jsonResponse(
          { error: `Missing required field: ${tokenField}` },
          400,
          corsHeaders,
        );
      }

      const form = new URLSearchParams({
        client_id: String(clientId),
        client_secret: String(clientSecret),
        grant_type: isExchange ? 'authorization_code' : 'refresh_token',
        [tokenField]: tokenValue,
      });

      let stravaRes;
      try {
        stravaRes = await fetch(STRAVA_TOKEN_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        });
      } catch {
        return jsonResponse({ error: 'Failed to reach Strava token endpoint.' }, 502, corsHeaders);
      }

      let payload = null;
      try {
        payload = await stravaRes.json();
      } catch {
        payload = null;
      }

      if (!stravaRes.ok || !payload?.access_token) {
        const message =
          (payload && (payload.message || payload.error)) || 'Strava token request failed.';
        return jsonResponse(
          { error: message },
          stravaRes.status >= 400 ? stravaRes.status : 502,
          corsHeaders,
        );
      }

      if (isExchange) {
        return jsonResponse(
          {
            access_token: payload.access_token,
            refresh_token: payload.refresh_token,
            expires_at: payload.expires_at,
            token_type: payload.token_type ?? 'Bearer',
            athlete: sanitizeAthlete(payload.athlete),
          },
          200,
          corsHeaders,
        );
      }

      return jsonResponse(
        {
          access_token: payload.access_token,
          refresh_token: payload.refresh_token,
          expires_at: payload.expires_at,
          token_type: payload.token_type ?? 'Bearer',
        },
        200,
        corsHeaders,
      );
    }

    if (url.pathname === '/strava/deauthorize') {
      const body = await readJsonBody(request);
      const accessToken = typeof body?.access_token === 'string' ? body.access_token.trim() : '';
      if (!accessToken) {
        return jsonResponse({ error: 'Missing required field: access_token' }, 400, corsHeaders);
      }

      const form = new URLSearchParams({ access_token: accessToken });
      try {
        const stravaRes = await fetch(STRAVA_DEAUTHORIZE_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        });
        if (!stravaRes.ok) {
          return jsonResponse({ ok: false, status: stravaRes.status }, stravaRes.status, corsHeaders);
        }
        return jsonResponse({ ok: true }, 200, corsHeaders);
      } catch {
        return jsonResponse(
          { error: 'Failed to reach Strava deauthorize endpoint.' },
          502,
          corsHeaders,
        );
      }
    }

    if (url.pathname === '/billing/waitlist' || url.pathname === '/ops/waitlist') {
      const nowMs = Date.now();
      const clientIp = getClientIp(request);
      const rawLimit = checkSlidingWindow(
        `waitlist_raw:${clientIp}`,
        WAITLIST_RAW_IP_MAX,
        WAITLIST_RAW_IP_WINDOW_MS,
        nowMs,
      );
      if (!rawLimit.allowed) {
        return rateLimitResponse(
          'Too many waitlist attempts from this connection. Please try again shortly.',
          rawLimit.retryAfterMs,
          corsHeaders,
        );
      }

      const body = await readJsonBody(request);
      const email = normalizeEmail(body?.email);
      if (!email) {
        return jsonResponse({ error: 'Please enter a valid email address.' }, 400, corsHeaders);
      }
      if (!env?.DB) {
        return jsonResponse({ error: 'Waitlist database is not configured.' }, 503, corsHeaders);
      }

      const ipLimitCheck = checkSlidingWindow(
        `waitlist_ok:${clientIp}`,
        WAITLIST_IP_MAX,
        WAITLIST_IP_WINDOW_MS,
        nowMs,
        { commit: false },
      );
      if (!ipLimitCheck.allowed) {
        return rateLimitResponse(
          'Too many waitlist signups from this connection. Please wait a few minutes and try again.',
          ipLimitCheck.retryAfterMs,
          corsHeaders,
        );
      }

      const turnstile = await verifyTurnstileToken({
        env,
        body,
        expectedAction: 'waitlist',
        clientIp,
        url,
        allowedOrigins,
      });
      if (!turnstile.ok) {
        return jsonResponse({ error: turnstile.error }, turnstile.status, corsHeaders);
      }

      checkSlidingWindow(
        `waitlist_ok:${clientIp}`,
        WAITLIST_IP_MAX,
        WAITLIST_IP_WINDOW_MS,
        nowMs,
      );

      const rawSource = clampString(body?.source, 40);
      const source = ALLOWED_WAITLIST_SOURCES.has(rawSource) ? rawSource : 'beta_waitlist';
      const bleSupported = body?.bleSupported ? 1 : 0;
      const userAgent = clampString(request.headers.get('User-Agent') ?? '', 300) || null;
      const referrer = clampString(body?.referrer, 250) || null;
      const nowIso = new Date(nowMs).toISOString();

      let existing = null;
      try {
        existing = await env.DB.prepare('SELECT id, email_sent_at FROM waitlist WHERE email = ?1')
          .bind(email)
          .first();
      } catch {
        return jsonResponse({ error: 'Failed to query waitlist database.' }, 500, corsHeaders);
      }

      try {
        await env.DB.prepare(
          `INSERT INTO waitlist (email, source, ble_supported, user_agent, referrer, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT(email) DO UPDATE SET
             source = excluded.source,
             ble_supported = MAX(waitlist.ble_supported, excluded.ble_supported),
             updated_at = excluded.updated_at`,
        )
          .bind(email, source, bleSupported, userAgent, referrer, nowIso)
          .run();
      } catch {
        return jsonResponse({ error: 'Failed to save waitlist signup.' }, 500, corsHeaders);
      }

      const lastSentMs = existing?.email_sent_at ? Date.parse(existing.email_sent_at) : 0;
      const withinCooldown = Number.isFinite(lastSentMs) && nowMs - lastSentMs < WAITLIST_COOLDOWN_MS;
      let emailed = false;

      if (env?.RESEND_API_KEY && !withinCooldown) {
        const maxEmailsPerHour = resolveHourlyCap(
          env?.MAX_WAITLIST_EMAILS_PER_HOUR,
          MAX_WAITLIST_EMAILS_PER_HOUR,
        );
        const oneHourAgoIso = new Date(nowMs - 60 * 60 * 1000).toISOString();
        let sentLastHour = 0;
        try {
          const countRow = await env.DB.prepare(
            'SELECT COUNT(*) AS cnt FROM waitlist WHERE email_sent_at >= ?1',
          )
            .bind(oneHourAgoIso)
            .first();
          sentLastHour = Number(countRow?.cnt ?? 0);
        } catch {
          sentLastHour = maxEmailsPerHour;
        }

        if (sentLastHour < maxEmailsPerHour) {
          const message = buildWaitlistEmailMessage(env, email, source);
          const sendResult = await sendResendEmail(env, message);
          if (sendResult.ok) {
            emailed = true;
            try {
              await env.DB.prepare('UPDATE waitlist SET email_sent_at = ?1 WHERE email = ?2')
                .bind(nowIso, email)
                .run();
            } catch {
              // Non-fatal: email was already sent.
            }
          }
        }
      }

      return jsonResponse({ ok: true, saved: true, emailed }, 200, corsHeaders);
    }

    if (url.pathname === '/ops/event') {
      const nowMs = Date.now();
      const clientIp = getClientIp(request);
      const eventLimit = checkSlidingWindow(
        `ops_event:${clientIp}`,
        EVENT_IP_MAX,
        EVENT_IP_WINDOW_MS,
        nowMs,
      );
      if (!eventLimit.allowed) {
        return rateLimitResponse(
          'Rate limit exceeded for analytics events.',
          eventLimit.retryAfterMs,
          corsHeaders,
        );
      }

      const body = await readJsonBody(request, 8192);
      const eventName = clampString(body?.event, 64);
      if (!body || !ALLOWED_FUNNEL_EVENTS.has(eventName)) {
        return jsonResponse({ error: 'Invalid or missing funnel event name.' }, 400, corsHeaders);
      }

      const eventPath = clampString(body?.path, 120) || null;
      const bleSupported = body?.bleSupported ? 1 : 0;
      let propsJson = null;
      if (body.props && typeof body.props === 'object' && !Array.isArray(body.props)) {
        try {
          propsJson = JSON.stringify(body.props).slice(0, 1024);
        } catch {
          propsJson = null;
        }
      }

      if (!env?.DB) {
        return jsonResponse({ ok: true, persisted: false }, 202, corsHeaders);
      }

      try {
        await env.DB.prepare(
          `INSERT INTO funnel_events (event_name, path, ble_supported, props_json)
           VALUES (?1, ?2, ?3, ?4)`,
        )
          .bind(eventName, eventPath, bleSupported, propsJson)
          .run();
        return jsonResponse({ ok: true, persisted: true }, 200, corsHeaders);
      } catch {
        return jsonResponse({ error: 'Failed to persist funnel event.' }, 500, corsHeaders);
      }
    }

    if (url.pathname === '/ops/trainer-report') {
      const nowMs = Date.now();
      const clientIp = getClientIp(request);
      const rawLimit = checkSlidingWindow(
        `trainer_report_raw:${clientIp}`,
        TRAINER_REPORT_RAW_IP_MAX,
        TRAINER_REPORT_RAW_IP_WINDOW_MS,
        nowMs,
      );
      if (!rawLimit.allowed) {
        return rateLimitResponse(
          'Too many report attempts from this connection. Please try again shortly.',
          rawLimit.retryAfterMs,
          corsHeaders,
        );
      }

      const body = await readJsonBody(request, 32768);
      if (!body) {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
      }

      const category = clampString(body.category, 40);
      if (!ALLOWED_REPORT_CATEGORIES.has(category)) {
        return jsonResponse({ error: 'Invalid trainer report category.' }, 400, corsHeaders);
      }

      const description = clampString(body.description, 2000);
      if (description.length < 5) {
        return jsonResponse(
          { error: 'Please include at least a short description of the issue.' },
          400,
          corsHeaders,
        );
      }

      const rawReply = clampString(body.replyEmail, 254);
      let replyEmail = null;
      if (rawReply) {
        replyEmail = normalizeEmail(rawReply);
        if (!replyEmail) {
          return jsonResponse({ error: 'Reply email address is invalid.' }, 400, corsHeaders);
        }
      }

      if (!env?.DB) {
        return jsonResponse({ error: 'Diagnostics database is not configured.' }, 503, corsHeaders);
      }

      const cooldownCheck = checkSlidingWindow(
        `trainer_report_cd:${clientIp}`,
        1,
        TRAINER_REPORT_COOLDOWN_MS,
        nowMs,
        { commit: false },
      );
      if (!cooldownCheck.allowed) {
        return rateLimitResponse(
          'Please wait a moment before submitting another trainer report.',
          cooldownCheck.retryAfterMs,
          corsHeaders,
        );
      }

      const hourlyCheck = checkSlidingWindow(
        `trainer_report_hr:${clientIp}`,
        TRAINER_REPORT_HOURLY_IP_MAX,
        TRAINER_REPORT_HOURLY_IP_WINDOW_MS,
        nowMs,
        { commit: false },
      );
      if (!hourlyCheck.allowed) {
        return rateLimitResponse(
          'Hourly report limit reached for this connection. Please try again later.',
          hourlyCheck.retryAfterMs,
          corsHeaders,
        );
      }

      const turnstile = await verifyTurnstileToken({
        env,
        body,
        expectedAction: 'trainer_report',
        clientIp,
        url,
        allowedOrigins,
      });
      if (!turnstile.ok) {
        return jsonResponse({ error: turnstile.error }, turnstile.status, corsHeaders);
      }

      checkSlidingWindow(
        `trainer_report_cd:${clientIp}`,
        1,
        TRAINER_REPORT_COOLDOWN_MS,
        nowMs,
      );
      checkSlidingWindow(
        `trainer_report_hr:${clientIp}`,
        TRAINER_REPORT_HOURLY_IP_MAX,
        TRAINER_REPORT_HOURLY_IP_WINDOW_MS,
        nowMs,
      );

      const nowIso = new Date(nowMs).toISOString();
      const trainerModel = clampString(body.trainerModel, 120) || null;
      const diagnostics =
        body.diagnostics && typeof body.diagnostics === 'object' && !Array.isArray(body.diagnostics)
          ? body.diagnostics
          : {};
      const protocol = clampString(diagnostics.protocol, 20) || null;
      const deviceName = clampString(diagnostics.deviceName, 120) || null;
      const controlReady = diagnostics.controlPointReady ? 1 : 0;
      const bleSupported = diagnostics.bleSupported ? 1 : 0;
      const lastError = clampString(diagnostics.lastError, 400) || null;
      const userAgent =
        clampString(diagnostics.userAgent, 300) ||
        clampString(request.headers.get('User-Agent') ?? '', 300) ||
        null;
      let diagnosticsJson = null;
      try {
        diagnosticsJson = JSON.stringify(diagnostics).slice(0, 4000);
      } catch {
        diagnosticsJson = null;
      }

      let canSendEmail = Boolean(env?.RESEND_API_KEY);
      if (canSendEmail) {
        const maxEmailsPerHour = resolveHourlyCap(
          env?.MAX_TRAINER_REPORT_EMAILS_PER_HOUR,
          MAX_TRAINER_REPORT_EMAILS_PER_HOUR,
        );
        const oneHourAgoIso = new Date(nowMs - 60 * 60 * 1000).toISOString();
        try {
          const hourlyRow = await env.DB.prepare(
            'SELECT COUNT(*) AS cnt FROM trainer_reports WHERE created_at >= ?1',
          )
            .bind(oneHourAgoIso)
            .first();
          if (Number(hourlyRow?.cnt ?? 0) >= maxEmailsPerHour) {
            canSendEmail = false;
          }
        } catch {
          canSendEmail = false;
        }
      }

      if (canSendEmail && replyEmail) {
        const fiveMinAgoIso = new Date(nowMs - TRAINER_REPORT_REPLY_EMAIL_COOLDOWN_MS).toISOString();
        try {
          const replyRow = await env.DB.prepare(
            'SELECT COUNT(*) AS cnt FROM trainer_reports WHERE reply_email = ?1 AND created_at >= ?2',
          )
            .bind(replyEmail, fiveMinAgoIso)
            .first();
          if (Number(replyRow?.cnt ?? 0) > 0) {
            canSendEmail = false;
          }
        } catch {
          canSendEmail = false;
        }
      }

      try {
        await env.DB.prepare(
          `INSERT INTO trainer_reports (
             trainer_model, category, description, reply_email, protocol,
             device_name, control_ready, ble_supported, last_error, user_agent, diagnostics_json, created_at
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
        )
          .bind(
            trainerModel,
            category,
            description,
            replyEmail,
            protocol,
            deviceName,
            controlReady,
            bleSupported,
            lastError,
            userAgent,
            diagnosticsJson,
            nowIso,
          )
          .run();
      } catch {
        return jsonResponse({ error: 'Failed to save trainer report.' }, 500, corsHeaders);
      }

      let emailed = false;
      if (canSendEmail) {
        const supportTo = env?.SUPPORT_EMAIL || 'support@velotorq.com';
        const from = env?.RESEND_FROM_EMAIL || 'VeloTorq <support@velotorq.com>';
        const summaryLines = [
          `Category: ${category}`,
          `Trainer: ${trainerModel || deviceName || 'Unknown'}`,
          `Protocol: ${protocol || 'None'} (Control Ready: ${controlReady ? 'yes' : 'no'})`,
          `BLE Supported: ${bleSupported ? 'yes' : 'no'}`,
          `Last Error: ${lastError || 'None'}`,
          `Reply Email: ${replyEmail || 'Not provided'}`,
          '',
          description,
          '',
          `User-Agent: ${userAgent || 'Unknown'}`,
        ];
        const sendResult = await sendResendEmail(env, {
          from,
          to: [supportTo],
          ...(replyEmail ? { reply_to: replyEmail } : {}),
          subject: `[VeloTorq Trainer Report] ${category} — ${trainerModel || deviceName || 'Unknown'}`,
          text: summaryLines.join('\n'),
          html: `<pre style="font-family:monospace;white-space:pre-wrap">${escapeHtml(summaryLines.join('\n'))}</pre>`,
        });
        emailed = Boolean(sendResult.ok);
      }

      return jsonResponse({ ok: true, saved: true, emailed }, 200, corsHeaders);
    }

    return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
  },
};
