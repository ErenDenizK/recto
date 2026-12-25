// Component tests in a real Chromium (Vitest browser mode), with the app's own Vite plugins.
import { playwright } from '@vitest/browser-playwright';
import { defineConfig, mergeConfig } from 'vitest/config';

import { chromiumLaunchOptions } from '../../tooling/playwright-chromium.ts';
import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    // Pre-bundled up front: a dependency discovered mid-run reloads the browser.
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        '@testing-library/react',
        '@base-ui/react/popover',
      ],
    },
    test: {
      include: ['src/**/*.test.{ts,tsx}'],
      browser: {
        enabled: true,
        headless: true,
        // English, so the active locale is known whatever the machine's language.
        provider: playwright({
          launchOptions: chromiumLaunchOptions(),
          contextOptions: { locale: 'en-US' },
        }),
        instances: [{ browser: 'chromium' }],
      },
    },
  }),
);
