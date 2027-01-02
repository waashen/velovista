import { useEffect, useRef, useState } from 'react';
import {
  getRuntimeTurnstileSiteKey,
  subscribeRuntimeTurnstileSiteKey,
} from '../services/sentryClient';

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme?: 'dark' | 'light' | 'auto';
      size?: 'normal' | 'compact' | 'flexible';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    },
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptLoadPromise: Promise<TurnstileApi | null> | null = null;

function getBuildTimeSiteKey(): string | null {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    const raw = env?.VITE_TURNSTILE_SITE_KEY?.trim();
    return raw ? raw : null;
  } catch {
    return null;
  }
}

function loadTurnstileScript(): Promise<TurnstileApi | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${TURNSTILE_SCRIPT_SRC}"]`,
    );
    if (existing) {
      if (window.turnstile) {
        resolve(window.turnstile);
        return;
      }
      existing.addEventListener('load', () => resolve(window.turnstile ?? null), { once: true });
      existing.addEventListener('error', () => resolve(null), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', () => resolve(window.turnstile ?? null), { once: true });
    script.addEventListener(
      'error',
      () => {
        scriptLoadPromise = null;
        resolve(null);
      },
      { once: true },
    );
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

interface TurnstileFieldProps {
  action: 'waitlist' | 'trainer_report';
  resetKey: number;
  onTokenChange: (token: string) => void;
}

export function TurnstileField({ action, resetKey, onTokenChange }: TurnstileFieldProps) {
  const [siteKey, setSiteKey] = useState<string | null>(
    () => getBuildTimeSiteKey() ?? getRuntimeTurnstileSiteKey(),
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (getBuildTimeSiteKey()) return undefined;
    return subscribeRuntimeTurnstileSiteKey((next) => {
      setSiteKey(next);
    });
  }, []);

  useEffect(() => {
    if (!siteKey) return undefined;
    let cancelled = false;

    void loadTurnstileScript().then((api) => {
      if (cancelled || !api || !containerRef.current) return;
      if (widgetIdRef.current) {
        try {
          api.remove(widgetIdRef.current);
        } catch {
          // ignore stale widget cleanup errors
        }
        widgetIdRef.current = null;
      }
      widgetIdRef.current = api.render(containerRef.current, {
        sitekey: siteKey,
        action,
        theme: 'dark',
        size: 'flexible',
        callback: (token: string) => onTokenChangeRef.current(token),
        'expired-callback': () => onTokenChangeRef.current(''),
        'error-callback': () => onTokenChangeRef.current(''),
      });
    });

    return () => {
      cancelled = true;
      onTokenChangeRef.current('');
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore cleanup errors
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, action]);

  useEffect(() => {
    if (resetKey === 0) return;
    onTokenChangeRef.current('');
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore reset errors if widget was unmounted
      }
    }
  }, [resetKey]);

  if (!siteKey) return null;

  return <div ref={containerRef} style={{ marginTop: 8, minHeight: 0 }} />;
}
