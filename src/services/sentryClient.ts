export interface ParsedSentryDsn {
  endpointUrl: string;
  publicKey: string;
  projectId: string;
  rawDsn: string;
}

const MAX_EVENTS_PER_SESSION = 10;

let activeDsn: ParsedSentryDsn | null = null;
let listenersInstalled = false;
let sentEventCount = 0;
const seenMessages = new Set<string>();

export function parseSentryDsn(dsn: string | null | undefined): ParsedSentryDsn | null {
  if (!dsn || typeof dsn !== 'string') return null;
  const trimmed = dsn.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const publicKey = parsed.username;
    const projectId = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (!publicKey || !projectId || !/^\d+$/.test(projectId)) return null;
    return {
      endpointUrl: `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`,
      publicKey,
      projectId,
      rawDsn: trimmed,
    };
  } catch {
    return null;
  }
}

function makeEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
}

function parseStackFrames(stack?: string): Array<{ filename?: string; function?: string; lineno?: number; colno?: number }> {
  if (!stack) return [];
  const frames: Array<{ filename?: string; function?: string; lineno?: number; colno?: number }> = [];
  const lines = stack.split('\n').slice(1, 25);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    const chromeMatch = /^at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?$/.exec(line);
    if (chromeMatch) {
      frames.push({
        function: chromeMatch[1] || '<anonymous>',
        filename: chromeMatch[2],
        lineno: Number(chromeMatch[3]),
        colno: Number(chromeMatch[4]),
      });
      continue;
    }
    const ffMatch = /^(.*?)@(.+?):(\d+):(\d+)$/.exec(line);
    if (ffMatch) {
      frames.push({
        function: ffMatch[1] || '<anonymous>',
        filename: ffMatch[2],
        lineno: Number(ffMatch[3]),
        colno: Number(ffMatch[4]),
      });
    }
  }
  // Sentry expects oldest frame first
  return frames.reverse();
}

export function buildSentryEnvelope(
  dsnInfo: ParsedSentryDsn,
  error: unknown,
  context?: Record<string, unknown>,
): string {
  const errObj =
    error instanceof Error
      ? error
      : new Error(typeof error === 'string' ? error : 'Unknown client exception');
  const eventId = makeEventId();
  const sentAt = new Date().toISOString();
  const frames = parseStackFrames(errObj.stack);

  const isProd =
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';

  const header = JSON.stringify({
    event_id: eventId,
    sent_at: sentAt,
    dsn: dsnInfo.rawDsn,
  });

  const itemHeader = JSON.stringify({ type: 'event' });

  const eventPayload = JSON.stringify({
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: 'javascript',
    level: 'error',
    release: 'velotorq@1.2.0',
    environment: isProd ? 'production' : 'development',
    exception: {
      values: [
        {
          type: errObj.name || 'Error',
          value: errObj.message || 'Unknown error',
          ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
        },
      ],
    },
    ...(typeof window !== 'undefined'
      ? {
          request: {
            url: `${window.location.origin}${window.location.pathname}`,
          },
        }
      : {}),
    tags: {
      bleSupported: String(typeof navigator !== 'undefined' && 'bluetooth' in navigator),
      ...(typeof context?.scope === 'string' ? { scope: context.scope } : {}),
    },
    ...(context ? { extra: context } : {}),
  });

  return `${header}\n${itemHeader}\n${eventPayload}`;
}

export function resetSentryClientStateForTests(): void {
  activeDsn = null;
  sentEventCount = 0;
  seenMessages.clear();
}

export function configureSentryDsn(dsn: string | null | undefined): boolean {
  const parsed = parseSentryDsn(dsn);
  if (!parsed) return false;
  activeDsn = parsed;
  return true;
}

export function captureClientException(
  error: unknown,
  context?: Record<string, unknown>,
  fetchFn?: typeof fetch,
): boolean {
  if (!activeDsn) return false;
  if (sentEventCount >= MAX_EVENTS_PER_SESSION) return false;

  const signature =
    error instanceof Error
      ? `${error.name}:${error.message}`
      : typeof error === 'string'
        ? error
        : 'unknown';
  if (seenMessages.has(signature)) return false;

  const fetchImpl = fetchFn ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) return false;

  seenMessages.add(signature);
  sentEventCount += 1;

  const envelope = buildSentryEnvelope(activeDsn, error, context);
  const url = `${activeDsn.endpointUrl}?sentry_version=7&sentry_key=${encodeURIComponent(activeDsn.publicKey)}`;

  try {
    void Promise.resolve(
      fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-sentry-envelope' },
        body: envelope,
        keepalive: true,
      }),
    ).catch(() => {
      // Never break runtime when telemetry endpoint is unreachable
    });
    return true;
  } catch {
    return false;
  }
}

export function initSentryErrorTracking(): void {
  if (typeof window === 'undefined') return;
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    configureSentryDsn(env?.VITE_SENTRY_DSN);
  } catch {
    // Ignore missing import.meta.env
  }

  if (listenersInstalled) return;
  listenersInstalled = true;

  window.addEventListener('error', (event) => {
    captureClientException(event.error ?? event.message, {
      scope: 'window.error',
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    captureClientException(event.reason, {
      scope: 'window.unhandledrejection',
    });
  });
}
