// Vite config of the new app: what the open-and-read slice needs, taken from apps/web's.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { paraglideVitePlugin } from '@inlang/paraglide-js';
import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// GitHub Pages serves project sites under `/<repo>/`; CI sets VITE_BASE_PATH accordingly
// (ADR-0004). Every path-dependent setting must derive from `base`.
const base = process.env.VITE_BASE_PATH ?? '/';

/**
 * `@embedpdf/engines` declares no `sideEffects`, so importing `PdfiumNative` and `PdfEngine`
 * from its root (the PDFium host, ADR-0011) would keep everything the root re-exports:
 * EmbedPDF's own blob-worker engine (~700 KB, a second copy of the PDFium glue) and its CDN
 * font tables, which the app never uses. Its modules only declare classes and functions, so
 * unused ones can be dropped. Other modules keep their default side-effect handling.
 */
const EMBEDPDF_ENGINES_PURE = [{ test: /[\\/]@embedpdf[\\/]engines[\\/]/, sideEffects: false }];

/** Build identity (ADR-0017 §6), injected as `define` constants. The version is this package's. */
const appVersion = (
  JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

/** Short SHA of the built commit: CI's `GITHUB_SHA`, else the checkout's HEAD, else "unknown". */
function appCommit(): string {
  const fromCi = process.env.GITHUB_SHA?.trim();
  if (fromCi) return fromCi.slice(0, 7);
  try {
    const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return sha === '' ? 'unknown' : sha;
  } catch {
    // Not a git checkout (e.g. a source tarball) or git is not installed.
    return 'unknown';
  }
}

/** ISO 8601 build time. `SOURCE_DATE_EPOCH` (seconds) pins it for reproducible builds. */
function buildDate(): string {
  const epoch = Number(process.env.SOURCE_DATE_EPOCH);
  const date =
    process.env.SOURCE_DATE_EPOCH && Number.isFinite(epoch) ? new Date(epoch * 1000) : new Date();
  return date.toISOString();
}

const commit = appCommit();
const date = buildDate();

/**
 * Writes the build stamp into `<html data-build="<sha> <time>">` (the same value as
 * `BUILD_STAMP` in src/build.ts), so the deployed preview at `<base>` says which build it is
 * before any script runs. A build for the preview slot, served under `preview/` beside `next/`
 * (PRC-43, .github/workflows/deploy.yml), also carries `data-slot="preview"`.
 */
function buildStamp(): Plugin {
  const slot = base.endsWith('/preview/') ? ' data-slot="preview"' : '';
  return {
    name: 'recto-build-stamp',
    transformIndexHtml: (html) =>
      html.replace(/<html\b/, `<html data-build="${commit} ${date}"${slot}`),
  };
}

/**
 * Builds the service worker (`src/offline/worker.ts`, PF-40) as one script of its own, with a name
 * that stays, at the base it serves, and writes the list of the build's files into it. Left out is
 * EmbedPDF's own worker engine: the app always passes its own (ADR-0011), so nothing asks for it.
 * The preview slot gets no worker (`src/offline/register.ts`).
 */
function offlineWorker(): Plugin {
  return {
    name: 'recto-offline-worker',
    apply: (_config, { command }) => command === 'build' && !base.endsWith('/preview/'),
    buildStart() {
      this.emitFile({
        type: 'chunk',
        id: fileURLToPath(new URL('./src/offline/worker.ts', import.meta.url)),
        fileName: 'sw.js',
      });
    },
    generateBundle: {
      // Once the workers and the styles are among the files.
      order: 'post',
      handler(_options, bundle) {
        const worker = bundle['sw.js'];
        if (worker?.type !== 'chunk' || worker.imports.length > 0) {
          throw new Error('recto-offline-worker: sw.js must be one script without imports');
        }
        const files = Object.keys(bundle).filter(
          (file) => file.startsWith('assets/') && !file.startsWith('assets/worker-engine-'),
        );
        worker.code = worker.code.replace('__BUILD_FILES__', JSON.stringify(files));
      },
    },
  };
}

export default defineConfig({
  base,
  // Declared in src/env.d.ts; values are JSON so they replace as string literals.
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_COMMIT__: JSON.stringify(commit),
    __BUILD_DATE__: JSON.stringify(date),
  },
  plugins: [
    buildStamp(),
    offlineWorker(),
    react(),
    // React Compiler (ADR-0003), applied through Babel. Rolldown's filter in the preset
    // limits Babel to files that can contain components or hooks.
    babel({ presets: [reactCompilerPreset()] }),
    // Compiled, typed messages (ADR-0010). Locale resolution is ours (src/i18n/index.ts
    // overwrites getLocale), so the runtime keeps only the base-locale fallback.
    paraglideVitePlugin({
      project: './project.inlang',
      outdir: './src/i18n/paraglide',
      strategy: ['baseLocale'],
      emitReadme: false,
      // Same output as `pnpm i18n` (typecheck and lint run it without Vite).
      emitTsDeclarations: true,
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '#platform': fileURLToPath(new URL('./src/platform/web/index.ts', import.meta.url)),
    },
  },
  worker: {
    format: 'es',
    rolldownOptions: { treeshake: { moduleSideEffects: EMBEDPDF_ENGINES_PURE } },
  },
  build: {
    // Never inline fonts or wasm as data: URLs: the CSP allows `font-src 'self'` only, and
    // a data: font is silently blocked.
    assetsInlineLimit: (filePath) =>
      /\.(woff2?|ttf|otf|wasm)$/.test(filePath) ? false : undefined,
    rolldownOptions: {
      treeshake: { moduleSideEffects: EMBEDPDF_ENGINES_PURE },
    },
  },
});
