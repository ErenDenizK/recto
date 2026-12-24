// End-to-end tests of the new app against its production build, served by `vite preview`.
import { defineConfig, devices } from '@playwright/test';

import { CHROMIUM } from './e2e/chromium.ts';

// Served under the same base path that GitHub Pages will use (VITE_BASE_PATH, default `/`).
const basePath = process.env.VITE_BASE_PATH ?? '/';
// Not apps/web's 4173: a local run of each app never reuses the other's server.
const port = Number(process.env.E2E_PORT ?? 4183);
const isCI = Boolean(process.env.CI);
const baseURL = new URL(basePath, `http://localhost:${port}`).href;

/** A tablet in portrait: Chromium with touch, at apps/web's tablet size. */
const TABLET = { width: 820, height: 1180 };

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  ...(isCI ? { workers: 1 } : {}),
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    actionTimeout: 30_000,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // It would answer what a spec routes; only offline.spec.ts lets it in (PF-40).
    serviceWorkers: 'block',
  },
  // `pnpm test:e2e` runs `chromium`; the matrix workflow selects the others by name.
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], launchOptions: CHROMIUM },
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        // It gives a machine without a graphics card no WebGL unless asked: the glass is drawn in it.
        launchOptions: { firefoxUserPrefs: { 'webgl.force-enabled': true } },
      },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    {
      name: 'tablet',
      // What a mouse alone shows (`hover: hover`) is not there on a tablet.
      grepInvert: /with a mouse/,
      use: {
        ...devices['Galaxy Tab S4'],
        viewport: TABLET,
        launchOptions: CHROMIUM,
      },
    },
  ],
  webServer: {
    // E2E_SKIP_BUILD=1 reuses the `dist/` an earlier `pnpm build` produced.
    command: `${process.env.E2E_SKIP_BUILD ? '' : 'pnpm build && '}pnpm preview --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
});
