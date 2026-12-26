/**
 * Creates a background-tab-safe tick clock using an inline Blob Web Worker.
 * Falls back cleanly to setInterval when Worker/URL.createObjectURL are unavailable (e.g., Node/Vitest).
 */
export function createTickClock(
  intervalMs: number,
  onTick: (dtSec: number) => void,
): () => void {
  const safeInterval = Math.max(20, Math.round(intervalMs));
  let lastMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let stopped = false;

  const fire = () => {
    if (stopped) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dtSec = Math.min(2.0, Math.max(0.001, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    onTick(dtSec);
  };

  if (
    typeof Worker !== 'undefined' &&
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    try {
      const code = `const id = setInterval(() => postMessage(0), ${safeInterval}); self.onmessage = () => clearInterval(id);`;
      const blob = new Blob([code], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      worker.onmessage = fire;
      return () => {
        stopped = true;
        worker.postMessage(1);
        worker.terminate();
        URL.revokeObjectURL(url);
      };
    } catch {
      // Fallback to setInterval below
    }
  }

  const timer = setInterval(fire, safeInterval);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
