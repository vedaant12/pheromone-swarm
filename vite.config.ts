import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The UI never contains an absolute backend URL: everything under /api
// (including the /api/stream WebSocket) is proxied to the FastAPI backend.
const apiPort = process.env.SWARM_API_PORT ?? '8787';
const webPort = Number(process.env.SWARM_WEB_PORT ?? 5174);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // A second Vite (the e2e suite) uses its own dependency cache: two servers
  // re-bundling into one folder serve each other stale modules.
  cacheDir: process.env.SWARM_VITE_CACHE ?? 'node_modules/.vite',
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: webPort,
    strictPort: true,
    // Vite reloads the page when any watched file changes, even one the app never
    // loads. Ignore everything the browser does not import: files the backend writes
    // while running (logs, database, caches), docs, scripts, tests and build output.
    watch: {
      ignored: [
        '**/logs/**',
        '**/data/**',
        '**/python/**',
        '**/shared/**',
        '**/docs/**',
        '**/design-system/**',
        '**/scripts/**',
        '**/e2e/**',
        '**/.e2e/**',
        '**/dist/**',
        '**/test-results/**',
        '**/playwright-report/**',
        '**/*.md',
      ],
    },
    proxy: {
      '/api': { target: `http://127.0.0.1:${apiPort}`, ws: true },
    },
  },
  preview: { port: Number(process.env.SWARM_PREVIEW_PORT ?? 4173), strictPort: true, proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, ws: true } } },
  test: {
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/sim/testSetup.ts'],
  },
});
