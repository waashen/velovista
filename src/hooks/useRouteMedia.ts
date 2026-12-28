import { useCallback, useEffect, useRef, useState } from 'react';
import type { RouteDefinition, VideoSourceConfig } from '../types/ride';
import { BUILT_IN_ROUTES } from '../data/presets';
import { listCustomRoutes, putCustomRoute } from '../core/storage/rideDb';

export interface CustomModelAsset {
  url: string;
  fileName: string;
}

export const DEFAULT_PRO_CYCLIST_MODEL: CustomModelAsset = {
  url: './models/velovista-quad-cyclist.glb',
  fileName: 'velovista-quad-cyclist.glb',
};

function revokeIfBlobUrl(url: string | null | undefined) {
  if (url && url.startsWith('blob:')) {
    URL.revokeObjectURL(url);
  }
}

export function useRouteMedia() {
  const [routes, setRoutes] = useState<RouteDefinition[]>(BUILT_IN_ROUTES);
  const [activeRoute, setActiveRouteState] = useState<RouteDefinition>(BUILT_IN_ROUTES[0]);
  const [videoSource, setVideoSource] = useState<VideoSourceConfig>({
    kind: 'procedural',
    theme: 'alpine',
  });
  const [customModel, setCustomModel] = useState<CustomModelAsset | null>(
    DEFAULT_PRO_CYCLIST_MODEL,
  );

  const videoBlobUrlRef = useRef<string | null>(null);
  const customModelUrlRef = useRef<string | null>(null);

  // Hydrate persisted custom GPX routes from IndexedDB
  useEffect(() => {
    let active = true;
    void listCustomRoutes().then((saved) => {
      if (!active || saved.length === 0) return;
      setRoutes((prev) => {
        const existingIds = new Set(prev.map((r) => r.id));
        const unique = saved.filter((r) => !existingIds.has(r.id));
        return unique.length > 0 ? [...unique, ...prev] : prev;
      });
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const nextUrl = videoSource.kind === 'local' ? videoSource.objectUrl : null;
    const prevUrl = videoBlobUrlRef.current;
    if (prevUrl && prevUrl !== nextUrl) {
      revokeIfBlobUrl(prevUrl);
    }
    videoBlobUrlRef.current = nextUrl;
  }, [videoSource]);

  useEffect(() => {
    const nextUrl = customModel?.url ?? null;
    const prevUrl = customModelUrlRef.current;
    if (prevUrl && prevUrl !== nextUrl) {
      revokeIfBlobUrl(prevUrl);
    }
    customModelUrlRef.current = nextUrl;
  }, [customModel]);

  useEffect(() => {
    return () => {
      revokeIfBlobUrl(videoBlobUrlRef.current);
      videoBlobUrlRef.current = null;
      revokeIfBlobUrl(customModelUrlRef.current);
      customModelUrlRef.current = null;
    };
  }, []);

  const setActiveRoute = useCallback((route: RouteDefinition) => {
    setActiveRouteState(route);
    setVideoSource((prev) =>
      prev.kind === 'procedural' ? { kind: 'procedural', theme: route.theme } : prev,
    );
  }, []);

  const addGpxRoute = useCallback(
    (newRoute: RouteDefinition) => {
      setRoutes((prev) => [newRoute, ...prev.filter((r) => r.id !== newRoute.id)]);
      setActiveRoute(newRoute);
      void putCustomRoute(newRoute);
    },
    [setActiveRoute],
  );

  const fallbackToProcedural = useCallback(() => {
    setVideoSource({ kind: 'procedural', theme: activeRoute.theme });
  }, [activeRoute.theme]);

  const importCustomModel = useCallback((url: string, fileName: string) => {
    setCustomModel({ url, fileName });
  }, []);

  const clearCustomModel = useCallback(() => {
    setCustomModel(null);
  }, []);

  const resetToDefaultModel = useCallback(() => {
    setCustomModel(DEFAULT_PRO_CYCLIST_MODEL);
  }, []);

  return {
    routes,
    activeRoute,
    setActiveRoute,
    addGpxRoute,
    videoSource,
    setVideoSource,
    fallbackToProcedural,
    customModel,
    importCustomModel,
    clearCustomModel,
    resetToDefaultModel,
  };
}
