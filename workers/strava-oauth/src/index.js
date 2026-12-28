const STRAVA_TOKEN_URL = 'https://www.strava.com/oauth/token';
const STRAVA_DEAUTHORIZE_URL = 'https://www.strava.com/oauth/deauthorize';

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

async function readJsonBody(request) {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const allowedOrigins = parseAllowedOrigins(env);
    const requestOrigin = request.headers.get('Origin')?.replace(/\/+$/, '') ?? '';
    const isSameOrigin = Boolean(requestOrigin && requestOrigin === url.origin);
    const originAllowed = !requestOrigin || isSameOrigin || allowedOrigins.includes(requestOrigin);
    const corsHeaders = buildCorsHeaders(requestOrigin, allowedOrigins, isSameOrigin);

    if (request.method === 'OPTIONS') {
      if (!originAllowed) {
        return jsonResponse({ error: 'Origin not allowed' }, 403, corsHeaders);
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method === 'GET' && url.pathname === '/health') {
      const configured = Boolean(env?.STRAVA_CLIENT_ID && env?.STRAVA_CLIENT_SECRET);
      const payload = { ok: true, service: 'velovista-strava-oauth', configured };
      if (env?.STRAVA_CLIENT_ID) {
        payload.client_id = String(env.STRAVA_CLIENT_ID);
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
        return jsonResponse({ error: message }, stravaRes.status >= 400 ? stravaRes.status : 502, corsHeaders);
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
        return jsonResponse({ error: 'Failed to reach Strava deauthorize endpoint.' }, 502, corsHeaders);
      }
    }

    return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
  },
};
