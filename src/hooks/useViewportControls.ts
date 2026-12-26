import { useCallback, useEffect, useState } from 'react';
import type { CameraViewMode, GhostVisualStyle } from '../types/ride';
import type { RideToast, RouteOverlayMode } from '../types/ui';

interface BeforeInstallPromptEvent {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface UseViewportControlsOptions {
  onNotify?: (title: string, subtitle: string, type?: RideToast['type']) => void;
}

const CAMERA_ORDER: CameraViewMode[] = ['chase', 'pov', 'side', 'drone'];
const CAMERA_LABELS: Record<CameraViewMode, string> = {
  chase: '3rd-Person Chase Cam',
  pov: '1st-Person POV Cam',
  side: 'Side Moto Tracking Cam',
  drone: 'Aerial Drone Cam',
};

export function useViewportControls(options: UseViewportControlsOptions = {}) {
  const { onNotify } = options;

  const [cinemaHud, setCinemaHud] = useState<boolean>(false);
  const [routeOverlayMode, setRouteOverlayMode] = useState<RouteOverlayMode>('mini');
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [cameraMode, setCameraMode] = useState<CameraViewMode>('chase');
  const [ghostStyle, setGhostStyle] = useState<GhostVisualStyle>('holoreplay');
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as unknown as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  useEffect(() => {
    const syncFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      if (document.fullscreenElement || doc.webkitFullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else await doc.webkitExitFullscreen?.();
      } else {
        if (root.requestFullscreen) await root.requestFullscreen();
        else await root.webkitRequestFullscreen?.();
      }
    } catch {
      // ignore user-cancelled or unsupported fullscreen errors
    }
  }, []);

  const cycleCamera = useCallback(() => {
    setCameraMode((prev) => {
      const next = CAMERA_ORDER[(CAMERA_ORDER.indexOf(prev) + 1) % CAMERA_ORDER.length];
      onNotify?.('Camera View', CAMERA_LABELS[next], 'info');
      return next;
    });
  }, [onNotify]);

  const cycleRouteOverlay = useCallback(() => {
    setRouteOverlayMode((m) => (m === 'mini' ? 'expanded' : m === 'expanded' ? 'hidden' : 'mini'));
  }, []);

  const toggleRouteOverlayButton = useCallback(() => {
    setRouteOverlayMode((m) => (m === 'hidden' ? 'mini' : m === 'expanded' ? 'mini' : 'hidden'));
  }, []);

  const promptInstall = useCallback(() => {
    if (!installPrompt) return;
    void installPrompt.prompt().then(() =>
      installPrompt.userChoice.then((choice) => {
        if (choice.outcome === 'accepted') setInstallPrompt(null);
      }),
    );
  }, [installPrompt]);

  return {
    cinemaHud,
    setCinemaHud,
    routeOverlayMode,
    setRouteOverlayMode,
    isMuted,
    setIsMuted,
    isFullscreen,
    cameraMode,
    setCameraMode,
    ghostStyle,
    setGhostStyle,
    installPrompt,
    toggleFullscreen,
    cycleCamera,
    cycleRouteOverlay,
    toggleRouteOverlayButton,
    promptInstall,
  };
}
