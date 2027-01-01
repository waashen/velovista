import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { shouldPrecacheForLanding } from './scripts/sw-precache-filter.mjs';

export { shouldPrecacheForLanding };

function collectRootAbsoluteFiles(rootDir: string, subDir: string): string[] {
  const full = path.join(rootDir, subDir);
  if (!fs.existsSync(full)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const rel = path.posix.join(subDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectRootAbsoluteFiles(rootDir, rel));
    } else if (entry.isFile() && !entry.name.endsWith('.map')) {
      results.push(`/${rel}`);
    }
  }
  return results;
}

function velotorqSwPrecache(): Plugin {
  return {
    name: 'velotorq-sw-precache',
    apply: 'build',
    writeBundle(options) {
      const outDir = options.dir ? path.resolve(options.dir) : path.resolve('dist');
      const swPath = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;

      const urls = new Set<string>(['/', '/index.html']);
      for (const topFile of ['manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png']) {
        if (fs.existsSync(path.join(outDir, topFile))) {
          urls.add(`/${topFile}`);
        }
      }
      for (const file of collectRootAbsoluteFiles(outDir, 'assets')) {
        if (shouldPrecacheForLanding(file)) urls.add(file);
      }
      for (const file of collectRootAbsoluteFiles(outDir, 'icons')) {
        if (shouldPrecacheForLanding(file)) urls.add(file);
      }
      for (const file of collectRootAbsoluteFiles(outDir, 'images')) {
        if (shouldPrecacheForLanding(file)) urls.add(file);
      }

      const sortedUrls = [...urls].sort();
      const hash = createHash('sha256')
        .update(sortedUrls.join('\n'))
        .digest('hex')
        .slice(0, 10);

      let sw = fs.readFileSync(swPath, 'utf8');
      sw = sw.replace(
        /const CACHE_NAME = '[^']*';/,
        `const CACHE_NAME = 'velotorq-${hash}';`,
      );
      sw = sw.replace(
        /const PRECACHE_URLS = \[[^\]]*\];/,
        `const PRECACHE_URLS = ${JSON.stringify(sortedUrls)};`,
      );
      fs.writeFileSync(swPath, sw, 'utf8');
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [react(), velotorqSwPrecache()],
  server: {
    port: 5173,
    strictPort: true,
    host: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three-vendor';
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/__tests__/**/*.test.ts'],
  },
});
