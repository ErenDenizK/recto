// Unit tests in a real Chromium (Vitest browser mode): the engine code that moves here needs
// real workers and wasm, which Node does not give.
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

import { chromiumLaunchOptions } from '../../tooling/playwright-chromium.ts';

// The engine barrel's dependencies (the text-edit tests import its layout functions), pre-bundled
// up front: discovering them mid-run reloads the browser and fails the files already loading.
const ENGINE_DEPS = [
  '@cantoo/fontkit',
  '@cantoo/pdf-lib',
  '@embedpdf/engines',
  '@embedpdf/engines/pdfium-worker-engine',
  '@embedpdf/models',
  '@embedpdf/pdfium',
  'asn1js',
  'comlink',
  'diff',
  'fflate',
  'linebreak',
  'pixelmatch',
  'pkijs',
  'tesseract.js',
];

export default defineConfig({
  // Pre-bundled up front: a dependency discovered mid-run reloads the browser.
  optimizeDeps: {
    include: ['zustand/vanilla', ...ENGINE_DEPS.map((dep) => `@pdf-editor/engine > ${dep}`)],
  },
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
