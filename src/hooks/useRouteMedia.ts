import { useCallback, useEffect, useRef, useState } from 'react';
import type { RiderGender, RouteDefinition, VideoSourceConfig } from '../types/ride';
import { BUILT_IN_ROUTES } from '../data/presets';
import { listCustomRoutes, putCustomRoute } from '../core/storage/rideDb';

export interface CustomModelAsset {
  url: string;
  fileName: string;
}

export const DEFAULT_MALE_CYCLIST_MODEL: CustomModelAsset = {
  url: '/models/cyclist/male-cyclist.glb',
  fileName: 'male-cyclist.glb',
};

export const DEFAULT_FEMALE_CYCLIST_MODEL: CustomModelAsset = {
  url: '/models/cyclist/female-cyclist.glb',
  fileName: 'female-cyclist.glb',
};

/** Enabled now that public/models/cyclist/female-cyclist.glb is exported and compressed. */
export const HAS_BUILT_IN_FEMALE_GLB = true;

/** Default built-in rider avatar (male). Kept for backward compatibility. */
export const DEFAULT_PRO_CYCLIST_MODEL: CustomModelAsset = DEFAULT_MALE_CYCLIST_MODEL;

export function getDefaultCyclistModel(gender: RiderGender = 'male'): CustomModelAsset | null {
  if (gender === 'female') {
    return HAS_BUILT_IN_FEMALE_GLB ? DEFAULT_FEMALE_CYCLIST_MODEL : null;
  }
  return DEFAULT_MALE_CYCLIST_MODEL;
}

export function isBuiltInCyclistModelUrl(url: string | null | undefined): boolean {
  return (
    url === DEFAULT_MALE_CYCLIST_MODEL.url ||
    url === DEFAULT_FEMALE_CYCLIST_MODEL.url ||
    url === './models/cyclist/male-cyclist.glb' ||
    url === './models/cyclist/female-cyclist.glb' ||
    url === '/models/velovista-quad-cyclist.glb' ||
    url === '/models/velotorq-female-cyclist.glb' ||
    url === './models/velovista-quad-cyclist.glb' ||
    url === './models/velotorq-female-cyclist.glb'
  );
}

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
        const unique = saved
          .filter((r) => !existingIds.has(r.id))
          .map((r) => (r.isCustomGpx ? { ...r, segments: [] } : r));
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
      prev.kind === 'youtube' || prev.kind === 'local'
        ? prev
        : { kind: 'procedural', theme: route.theme },
    );
  }, []);

  const registerGpxRoutes = useCallback((newRoutes: RouteDefinition[]) => {
    if (newRoutes.length === 0) return;
    setRoutes((prev) => {
      const incomingIds = new Set(newRoutes.map((r) => r.id));
      return [...newRoutes, ...prev.filter((r) => !incomingIds.has(r.id))];
    });
    for (const r of newRoutes) {
      void putCustomRoute(r);
    }
  }, []);

  const addGpxRoute = useCallback(
    (newRoute: RouteDefinition) => {
      registerGpxRoutes([newRoute]);
      setActiveRoute(newRoute);
    },
    [registerGpxRoutes, setActiveRoute],
  );

  const fallbackToProcedural = useCallback(() => {
    setVideoSource({ kind: 'procedural', theme: activeRoute.theme });
  }, [activeRoute.theme]);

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
    registerGpxRoutes,
    addGpxRoute,
    videoSource,
    setVideoSource,
    fallbackToProcedural,
    customModel,
    clearCustomModel,
    resetToDefaultModel,
  };
}
