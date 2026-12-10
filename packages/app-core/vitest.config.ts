// Unit tests in a real Chromium (Vitest browser mode): the engine code that moves here needs
// real workers and wasm, which Node does not give.
import { createRequire } from 'node:module';

import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

import { chromiumLaunchOptions } from '../../tooling/playwright-chromium.ts';

// The PDFium wasm is the engine's dependency, not this package's: the text-edit tests that
// start the engine (as apps/recto boots it) import it by the engine's own name.
const pdfiumWasm = createRequire(new URL('../engine/package.json', import.meta.url)).resolve(
  '@embedpdf/pdfium/pdfium.wasm',
);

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
  // A pattern, so the `?url` query stays on the resolved path.
  resolve: {
    alias: [{ find: /^@embedpdf\/pdfium\/pdfium\.wasm(?=\?|$)/, replacement: pdfiumWasm }],
  },
  optimizeDeps: { include: ENGINE_DEPS.map((dep) => `@pdf-editor/engine > ${dep}`) },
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
