import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RideSummary, RiderSettings, RouteDefinition } from '../types/ride';
import {
  STRAVA_WORKER_ORIGIN,
  buildStravaAuthorizeUrl,
  checkStravaProxyHealth,
  clearStravaSession,
  createOAuthState,
  deauthorizeStrava,
  exchangeStravaCode,
  formatStravaAthleteName,
  hasStravaWriteScope,
  isStravaAuthRevokedError,
  isStravaConfigured,
  isTrustedStravaProxyUrl,
  loadStravaSession,
  openManualStravaUpload,
  parseStravaCallbackFromSearch,
  resolveStravaConfig,
  uploadRideToStrava,
  verifyAndConsumeOAuthState,
  type StravaProxyHealth,
  type StravaSession,
  type StravaUploadPhase,
} from '../services/exporters/stravaClient';

const STRAVA_PENDING_CONFIG_KEY = 'velotorq.strava.oauth_config.v1';

export interface RideUploadState {
  phase: StravaUploadPhase;
  message: string;
  error?: string;
  activityId?: number;
}

interface UseStravaSyncOptions {
  settings: RiderSettings;
  routes: RouteDefinition[];
  onRideSynced: (rideId: string, activityId: number) => void;
  onNotify: (title: string, subtitle: string, kind?: 'info' | 'pb' | 'segment') => void;
  onOAuthConnected?: () => void;
}

export function useStravaSync({
  settings,
  routes,
  onRideSynced,
  onNotify,
  onOAuthConnected,
}: UseStravaSyncOptions) {
  const [session, setSession] = useState<StravaSession | null>(() => loadStravaSession());
  const [connecting, setConnecting] = useState(false);
  const [uploadStateByRideId, setUploadStateByRideId] = useState<Record<string, RideUploadState>>({});
  const [proxyHealth, setProxyHealth] = useState<StravaProxyHealth | null>(null);
  const [testingProxy, setTestingProxy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [autoConfig, setAutoConfig] = useState<{ clientId?: string; proxyUrl?: string } | null>(
    null,
  );
  const callbackHandledRef = useRef(false);

  const config = useMemo(
    () =>
      resolveStravaConfig(settings, {
        clientId: autoConfig?.clientId,
        proxyUrl: autoConfig?.proxyUrl,
      }),
    [settings.stravaClientId, autoConfig],
  );
  const isConfigured = isStravaConfigured(config);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    const probeOrigin = isTrustedStravaProxyUrl(window.location.origin)
      ? window.location.origin
      : STRAVA_WORKER_ORIGIN;
    const probeUrl = resolveStravaConfig(settings, { proxyUrl: probeOrigin }).proxyUrl;
    void checkStravaProxyHealth(probeUrl).then((health) => {
      if (!active || !health.ok) return;
      setAutoConfig({
        proxyUrl: probeUrl,
        clientId: health.clientId ?? '',
      });
      setProxyHealth(health);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (callbackHandledRef.current || typeof window === 'undefined') return;
    const cb = parseStravaCallbackFromSearch(window.location.search);
    if (!cb.code && !cb.error) return;
    callbackHandledRef.current = true;

    const cleanUrl = `${window.location.origin}${window.location.pathname}${window.location.hash}`;
    window.history.replaceState({}, document.title, cleanUrl);

    // Read and clear any pending config saved right before redirecting to Strava
    let pendingFallback: Partial<{ clientId: string; proxyUrl: string }> = {};
    try {
      const rawPending = sessionStorage.getItem(STRAVA_PENDING_CONFIG_KEY);
      sessionStorage.removeItem(STRAVA_PENDING_CONFIG_KEY);
      if (rawPending) {
        const parsed = JSON.parse(rawPending) as { clientId?: unknown; proxyUrl?: unknown };
        pendingFallback = {
          clientId: typeof parsed.clientId === 'string' ? parsed.clientId : '',
          proxyUrl: typeof parsed.proxyUrl === 'string' ? parsed.proxyUrl : '',
        };
      }
    } catch {
      // ignore storage errors
    }

    if (cb.error) {
      const msg = `Strava authorization cancelled: ${cb.error}`;
      setAuthError(msg);
      onNotify('Strava Connection Cancelled', cb.error, 'info');
      onOAuthConnected?.();
      return;
    }

    if (!verifyAndConsumeOAuthState(cb.state)) {
      const msg = 'OAuth state verification failed. Please click Connect with Strava again.';
      setAuthError(msg);
      onNotify('Strava Connection Failed', msg, 'info');
      onOAuthConnected?.();
      return;
    }

    if (!cb.code) {
      const msg = 'Missing authorization code from Strava callback.';
      setAuthError(msg);
      onNotify('Strava Connection Failed', msg, 'info');
      onOAuthConnected?.();
      return;
    }

    if (!hasStravaWriteScope(cb.scope)) {
      const msg =
        'Strava "Upload your activities" (activity:write) permission is required. Please reconnect and keep activity upload checked.';
      setAuthError(msg);
      onNotify('Strava Permission Missing', 'Keep "Upload your activities" checked on Strava', 'info');
      onOAuthConnected?.();
      return;
    }

    setConnecting(true);
    setAuthError(null);
    void (async () => {
      let resolved = resolveStravaConfig(settings, pendingFallback);
      if (!isStravaConfigured(resolved)) {
        const probeOrigin = isTrustedStravaProxyUrl(window.location.origin)
          ? window.location.origin
          : STRAVA_WORKER_ORIGIN;
        const probeUrl = resolveStravaConfig(settings, { proxyUrl: probeOrigin }).proxyUrl;
        const health = await checkStravaProxyHealth(probeUrl);
        if (health.ok) {
          setAutoConfig({
            proxyUrl: probeUrl,
            clientId: health.clientId ?? '',
          });
          setProxyHealth(health);
          resolved = resolveStravaConfig(settings, {
            proxyUrl: probeUrl,
            clientId: health.clientId ?? pendingFallback.clientId ?? '',
          });
        }
      }

      if (!isStravaConfigured(resolved)) {
        const msg =
          'Strava OAuth is not configured yet. Use Test Proxy in Settings to verify connection status.';
        setAuthError(msg);
        onNotify('Strava Not Configured', msg, 'info');
        onOAuthConnected?.();
        return;
      }

      const nextSession = await exchangeStravaCode(resolved, cb.code!);
      setSession(nextSession);
      setAuthError(null);
      onNotify(
        'Strava Connected',
        `Signed in as ${formatStravaAthleteName(nextSession.athlete)}`,
        'pb',
      );
      onOAuthConnected?.();
    })()
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Unable to exchange Strava auth code.';
        setAuthError(msg);
        onNotify('Strava Connection Failed', msg, 'info');
        onOAuthConnected?.();
      })
      .finally(() => {
        setConnecting(false);
      });
  }, [settings, onNotify, onOAuthConnected]);

  const connect = useCallback(() => {
    if (!isConfigured) {
      onNotify(
        'Strava Not Configured',
        'Strava OAuth is not configured yet. Use Test Proxy in Settings to verify connection status.',
        'info',
      );
      return;
    }
    setAuthError(null);
    try {
      sessionStorage.setItem(
        STRAVA_PENDING_CONFIG_KEY,
        JSON.stringify({ clientId: config.clientId, proxyUrl: config.proxyUrl }),
      );
    } catch {
      // ignore storage errors
    }
    const normalizedPath = window.location.pathname.startsWith('/app')
      ? '/app'
      : window.location.pathname;
    const redirectUri = `${window.location.origin}${normalizedPath}`;
    const state = createOAuthState();
    const authorizeUrl = buildStravaAuthorizeUrl(config, redirectUri, state);
    setConnecting(true);
    window.location.assign(authorizeUrl);
  }, [config, isConfigured, onNotify]);

  const disconnect = useCallback(async () => {
    const active = session;
    setSession(null);
    setAuthError(null);
    await deauthorizeStrava(config, active);
    onNotify('Strava Disconnected', 'Local Strava tokens cleared', 'info');
  }, [config, session, onNotify]);

  const testProxy = useCallback(async () => {
    setTestingProxy(true);
    try {
      const health = await checkStravaProxyHealth(config.proxyUrl);
      setProxyHealth(health);
      if (health.ok && health.configured) {
        onNotify('Strava Proxy Ready', 'Worker is online with Strava secrets configured', 'pb');
      } else if (health.ok) {
        onNotify(
          'Strava Proxy Online',
          'Missing STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET Worker secrets',
          'info',
        );
      } else {
        onNotify('Strava Proxy Error', health.error ?? 'Health check failed', 'info');
      }
      return health;
    } finally {
      setTestingProxy(false);
    }
  }, [config.proxyUrl, onNotify]);

  const uploadRide = useCallback(
    async (summary: RideSummary, overrides?: { title?: string; description?: string }) => {
      if (!session) {
        openManualStravaUpload(summary, routes);
        onNotify(
          'FIT Downloaded for Strava',
          'Drop the downloaded .fit file into strava.com/upload/select',
          'info',
        );
        return null;
      }

      const route = routes.find((r) => r.id === summary.routeId);
      setUploadStateByRideId((prev) => ({
        ...prev,
        [summary.id]: { phase: 'exporting', message: 'Generating .FIT…' },
      }));

      try {
        const result = await uploadRideToStrava({
          config,
          session,
          summary,
          route,
          unitSystem: settings.unitSystem ?? 'metric',
          title: overrides?.title,
          description: overrides?.description,
          onProgress: (progress) => {
            setUploadStateByRideId((prev) => ({
              ...prev,
              [summary.id]: {
                phase: progress.phase,
                message: progress.message,
                activityId: progress.activityId,
              },
            }));
          },
          onSessionRefreshed: (next) => setSession(next),
        });
        onRideSynced(summary.id, result.activityId);
        onNotify(
          result.duplicate ? 'Already on Strava' : 'Uploaded to Strava',
          summary.routeName,
          'pb',
        );
        return result;
      } catch (err) {
        if (isStravaAuthRevokedError(err)) {
          clearStravaSession();
          setSession(null);
          setAuthError(err.message);
        }
        const errorText = err instanceof Error ? err.message : 'Strava upload failed.';
        setUploadStateByRideId((prev) => ({
          ...prev,
          [summary.id]: {
            phase: 'error',
            message: 'Upload failed',
            error: errorText,
          },
        }));
        onNotify('Strava Upload Failed', errorText, 'info');
        return null;
      }
    },
    [config, session, routes, settings.unitSystem, onRideSynced, onNotify],
  );

  const manualUpload = useCallback(
    (summary: RideSummary) => {
      openManualStravaUpload(summary, routes);
      onNotify(
        'FIT Downloaded for Strava',
        'Select the downloaded .fit file on Strava upload page',
        'info',
      );
    },
    [routes, onNotify],
  );

  return {
    config,
    isConfigured,
    session,
    connecting,
    uploadStateByRideId,
    proxyHealth,
    testingProxy,
    authError,
    connect,
    disconnect,
    testProxy,
    uploadRide,
    manualUpload,
  };
}
