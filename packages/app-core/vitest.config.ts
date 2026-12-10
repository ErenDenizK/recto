// Unit tests in a real Chromium (Vitest browser mode): the engine code that moves here needs
// real workers and wasm, which Node does not give.
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

import { chromiumLaunchOptions } from '../../tooling/playwright-chromium.ts';

export default defineConfig({
  // Pre-bundled up front: a dependency discovered mid-run reloads the browser.
  optimizeDeps: { include: ['zustand/vanilla'] },
  test: {
    include: ['src/**/*.test.ts'],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({ launchOptions: chromiumLaunchOptions() }),
      instances: [{ browser: 'chromium' }],
    },
  },
});
