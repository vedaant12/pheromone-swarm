import { defineConfig, devices } from '@playwright/test';

// The suite runs against its own backend (8788, database under .e2e/) and its
// own Vite (5175), so it never touches a developer's running `npm run dev`.
const API_PORT = 8788;
const WEB_PORT = 5175;

export default defineConfig({
  testDir: 'e2e',
  // Tests read one shared terminal log and restart the backend, so run serially.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: 'npx vite',
    url: `http://localhost:${WEB_PORT}`,
    env: { SWARM_WEB_PORT: String(WEB_PORT), SWARM_API_PORT: String(API_PORT), SWARM_VITE_CACHE: 'node_modules/.vite-e2e' },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
