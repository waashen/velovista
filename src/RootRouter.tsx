import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './pages/LandingPage';
import { LegalPage } from './pages/LegalPages';
import './pages/pages.css';

const LazyApp = lazy(() => import('./App'));

export type ResolvedRoute =
  | { view: 'landing' }
  | { view: 'app'; forwardToAppUrl?: string }
  | { view: 'privacy' }
  | { view: 'terms' };

/**
 * Pure route matcher for single-origin routing (zero external router dependencies).
 * Legacy Strava OAuth callbacks landing on `/` with code/error + state are forwarded to `/app`.
 */
export function resolveAppRoute(pathname: string, search: string = ''): ResolvedRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';

  if (cleanPath === '/app' || cleanPath.startsWith('/app/')) {
    return { view: 'app' };
  }

  if (cleanPath === '/privacy') {
    return { view: 'privacy' };
  }

  if (cleanPath === '/terms') {
    return { view: 'terms' };
  }

  if (cleanPath === '/' && search) {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    if ((params.has('code') || params.has('error')) && params.has('state')) {
      return {
        view: 'app',
        forwardToAppUrl: `/app${search.startsWith('?') ? search : `?${search}`}`,
      };
    }
  }

  return { view: 'landing' };
}

function AppLoadingScreen() {
  return (
    <div className="vt-loading-screen" role="status" aria-live="polite">
      <div className="vt-loading-card">
        <div className="vt-spinner" />
        <strong style={{ fontSize: 16 }}>Loading VeloTorq Cockpit…</strong>
        <span style={{ fontSize: 13, color: '#94a3b8' }}>
          Initializing 3D stage &amp; Bluetooth trainer engine
        </span>
      </div>
    </div>
  );
}

export function RootRouter() {
  const [locationState, setLocationState] = useState(() => ({
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
    search: typeof window !== 'undefined' ? window.location.search : '',
  }));

  useEffect(() => {
    const onPopState = () => {
      setLocationState({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const route = resolveAppRoute(locationState.pathname, locationState.search);

  useEffect(() => {
    if (route.view === 'app' && route.forwardToAppUrl && typeof window !== 'undefined') {
      const target = `${route.forwardToAppUrl}${window.location.hash}`;
      window.history.replaceState({}, document.title, target);
      setLocationState({
        pathname: '/app',
        search: window.location.search,
      });
    }
  }, [route]);

  const navigate = useCallback((to: string) => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname + window.location.search === to) return;
    window.history.pushState({}, document.title, to);
    const url = new URL(to, window.location.origin);
    setLocationState({
      pathname: url.pathname,
      search: url.search,
    });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  if (route.view === 'app') {
    return (
      <ErrorBoundary variant="app" onNavigateHome={() => navigate('/')}>
        <Suspense fallback={<AppLoadingScreen />}>
          <LazyApp />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (route.view === 'privacy') {
    return <LegalPage kind="privacy" onNavigate={navigate} />;
  }

  if (route.view === 'terms') {
    return <LegalPage kind="terms" onNavigate={navigate} />;
  }

  return <LandingPage onNavigate={navigate} />;
}
