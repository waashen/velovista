/// <reference types="vite/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RootRouter } from './RootRouter';
import { initPwaInstallCapture } from './services/pwaInstallStore';
import { initSentryErrorTracking } from './services/sentryClient';

initPwaInstallCapture();
initSentryErrorTracking();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (import.meta.env.PROD) {
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // Ignore registration failures in restricted browser environments
      });
    } else {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          for (const r of regs) void r.unregister();
        })
        .catch(() => {
          // Ignore in restricted environments
        });
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootRouter />
  </StrictMode>,
);
