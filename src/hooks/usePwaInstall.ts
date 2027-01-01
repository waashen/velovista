import { useCallback, useSyncExternalStore } from 'react';
import {
  getPwaInstallSnapshot,
  promptPwaInstall,
  subscribePwaInstall,
} from '../services/pwaInstallStore';

export function usePwaInstall() {
  const snapshot = useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallSnapshot,
    getPwaInstallSnapshot,
  );

  const promptInstall = useCallback(() => promptPwaInstall(), []);

  return {
    canInstall: snapshot.canInstall,
    isInstalled: snapshot.isInstalled,
    promptInstall,
  };
}
