import { trackFunnelEvent } from './opsClient';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export interface PwaInstallSnapshot {
  canInstall: boolean;
  isInstalled: boolean;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let initialized = false;
let isInstalled = false;
const listeners = new Set<() => void>();

let currentSnapshot: PwaInstallSnapshot = {
  canInstall: false,
  isInstalled: false,
};

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const matchStandalone = window.matchMedia?.('(display-mode: standalone)')?.matches ?? false;
  const iosStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone,
  );
  return matchStandalone || iosStandalone;
}

function emit(): void {
  currentSnapshot = {
    canInstall: Boolean(deferredPrompt) && !isInstalled,
    isInstalled,
  };
  for (const listener of listeners) listener();
}

export function initPwaInstallCapture(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  isInstalled = detectStandalone();
  currentSnapshot = {
    canInstall: false,
    isInstalled,
  };

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    isInstalled = true;
    emit();
    trackFunnelEvent('pwa_install');
  });
}

export function subscribePwaInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPwaInstallSnapshot(): PwaInstallSnapshot {
  return currentSnapshot;
}

export async function promptPwaInstall(): Promise<boolean> {
  if (!deferredPrompt) return false;
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  emit();
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      isInstalled = true;
      emit();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
