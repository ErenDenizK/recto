// Vite config of the new app: what the open-and-read slice needs, taken from apps/web's.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { ocrAssetsPlugin } from '@pdf-editor/engine/ocr/assets';
import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig, type HtmlTagDescriptor, type Plugin, runnerImport } from 'vite';

import { licenses } from '../../tooling/licenses.ts';

// GitHub Pages serves project sites under `/<repo>/`; CI sets VITE_BASE_PATH accordingly
// (ADR-0004). Every path-dependent setting must derive from `base`.
const base = process.env.VITE_BASE_PATH ?? '/';

/** The build of `develop` or of a branch under trial, by its folder; none is the released app's. */
const slot = /\/(next|preview)\/$/.exec(base)?.[1];

/**
 * What the names of the app's storage start with (`STORAGE_PREFIX` of app-core). The deploy gives
 * `next/` one of its own once there is a released app beside it (PRC-50). A branch under trial
 * always has its own: it may write what the released app cannot read (PRC-52).
 */
const storagePrefix =
  slot === 'preview' ? 'recto2-preview:' : (process.env.RECTO_STORAGE_PREFIX ?? 'recto2:');

/** The app's name on a home screen: a build beside the released app says which one it is. */
const appName = slot === undefined || storagePrefix === 'recto2:' ? 'Recto' : `Recto ${slot}`;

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
const { gather, write } = licenses(`Recto ${appVersion}`);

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
 * What the page says of itself to a search and to whoever shares its address. A link's picture and
 * address are absolute, so they need the host too (`RECTO_SITE_ORIGIN`, from the deploy): a build
 * made without it, for any host, has none. Only the released app's page is for searches; `next/`
 * and `preview/` ask to be left out, and so does `old/` (tools/ci/site.sh).
 */
function introduction(): Plugin {
  const description =
    'Edit the whole PDF, down to the text in it. Free, open source, and no server to send your file to.';
  const origin = process.env.RECTO_SITE_ORIGIN;
  const shared = slot === undefined && origin ? new URL(base, origin).href : undefined;
  const picture = 'share.png';
  const meta = (attrs: Record<string, string>): HtmlTagDescriptor => ({ tag: 'meta', attrs });
  const og = (property: string, content: string) => meta({ property: `og:${property}`, content });
  return {
    name: 'recto-introduction',
    apply: 'build',
    buildStart() {
      if (shared === undefined) return;
      // Outside `assets/`: no page of the app shows it, so no device keeps it.
      const source = readFileSync(new URL('./icons/share.png', import.meta.url));
      this.emitFile({ type: 'asset', fileName: picture, source });
    },
    transformIndexHtml: () =>
      [
        meta({ name: 'description', content: description }),
        ...(slot === undefined ? [] : [meta({ name: 'robots', content: 'noindex' })]),
        ...(shared === undefined
          ? []
          : [
              og('type', 'website'),
              og('title', 'Recto'),
              og('description', description),
              og('url', shared),
              og('image', shared + picture),
              og('image:width', '1200'),
              og('image:height', '630'),
              og('image:alt', 'A page open in Recto, its headline being edited.'),
              meta({ name: 'twitter:card', content: 'summary_large_image' }),
            ]),
      ].map((tag) => ({ ...tag, injectTo: 'head' })),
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

/** Every iPhone's screen, CSS px at px for each, from the ones that run iOS 16 on. */
const IPHONES = [
  '375x667@2',
  '375x812@3',
  '390x844@3',
  '393x852@3',
  '402x874@3',
  '414x736@3',
  '414x896@2',
  '414x896@3',
  '420x912@3',
  '428x926@3',
  '430x932@3',
  '440x956@3',
];
/** The windows that get the phone's shell (`onPhone`, src/engine/boot.ts), as media queries. */
const PHONES = ['width', 'height'].map((side) => `(pointer: coarse) and (max-${side}: 599.98px)`);

/** What is read here of the sky's settings (src/design/sky/looks.ts), which are the app's code. */
interface Looks {
  readonly SKY: Record<'day' | 'night', 'a' | 'b'>;
  readonly LOOKS: Record<'day' | 'night', Record<'a' | 'b', { readonly rest: readonly string[] }>>;
}

/** A PNG of `w` × `h` px whose rows go through `colours` from top to bottom. */
function plainSky(w: number, h: number, colours: readonly string[]): Buffer {
  const stops = colours.map((hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)));
  const line = 1 + w * 3;
  // Each row says its first px and then no difference (filter 1), so it packs to almost nothing.
  const rows = Buffer.alloc(line * h);
  for (let y = 0; y < h; y++) {
    const at = (y / (h - 1)) * (stops.length - 1);
    const from = Math.min(Math.floor(at), stops.length - 2);
    const mixed = [0, 1, 2].map((c) => {
      const [a = 0, b = 0] = [stops[from]?.[c], stops[from + 1]?.[c]];
      return Math.round(a + (b - a) * (at - from));
    });
    rows.set([1, ...mixed], y * line);
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head.set([8, 2], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * What lets the app stand on a home screen (PF-42): its manifest and icons, each address its own
 * app (`id`, `scope`), so `next/`, `preview/` and the old app lie side by side. They are hashed
 * files like the others, so the service worker keeps them (`offlineWorker`); one is the browser
 * tab's too. A phone also gets the
 * sky's colours before the first script runs, and an iPhone the picture it launches with, which is
 * the app's own first frame (`Sky.plain`); without one of its screen's exact size it shows white.
 */
function installable(): Plugin {
  const tags: HtmlTagDescriptor[] = [];
  return {
    name: 'recto-installable',
    apply: 'build',
    async buildStart() {
      const looks = fileURLToPath(new URL('./src/design/sky/looks.ts', import.meta.url));
      const { LOOKS, SKY } = (await runnerImport<Looks>(looks)).module;
      const keep = (name: string, source: Buffer | string) => {
        const hash = createHash('sha256').update(source).digest('hex').slice(0, 8);
        const fileName = `assets/${name.replace('.', `-${hash}.`)}`;
        this.emitFile({ type: 'asset', fileName, source });
        return base + fileName;
      };
      const icon = (name: string, size: number, purpose = 'any') => ({
        src: keep(name, readFileSync(new URL(`./icons/${name}`, import.meta.url))),
        sizes: `${size}x${size}`,
        type: 'image/png',
        purpose,
      });
      const skies = { light: LOOKS.day[SKY.day].rest, dark: LOOKS.night[SKY.night].rest };
      const [day = '', night = ''] = [skies.light[0], skies.dark[0]];
      const small = icon('icon-192.png', 192);
      const manifest = {
        id: base,
        name: appName,
        short_name: appName,
        description:
          'A PDF editor that runs entirely in your browser. Files never leave your device.',
        start_url: base,
        scope: base,
        display: 'standalone',
        // "Open with" on a computer (src/app/launch-files.ts), for the released app alone. A file
        // comes to the window there is: a second one would not have the work of the first.
        ...(slot === undefined
          ? {
              file_handlers: [{ action: base, accept: { 'application/pdf': ['.pdf'] } }],
              launch_handler: { client_mode: 'focus-existing' },
            }
          : {}),
        // One colour, not one for each theme; the page takes over with its own.
        theme_color: day,
        background_color: day,
        icons: [small, icon('icon-512.png', 512), icon('icon-maskable-512.png', 512, 'maskable')],
      };
      const href = keep('manifest.webmanifest', JSON.stringify(manifest));
      const dark = '(prefers-color-scheme: dark) and ';
      const paint = (scheme: string, colour: string) =>
        `@media ${PHONES.map((phone) => scheme + phone).join(',')}{html{background:${colour}}}`;
      tags.push(
        { tag: 'link', attrs: { rel: 'icon', href: small.src, type: small.type } },
        { tag: 'link', attrs: { rel: 'manifest', href } },
        { tag: 'style', children: paint('', day) + paint(dark, night) },
      );
      for (const screen of IPHONES) {
        const [w = 0, h = 0, ratio = 0] = screen.split(/[x@]/).map(Number);
        for (const scheme of ['light', 'dark'] as const) {
          // Outside `assets/`: only the iPhone reads it, once, as the app is added.
          const fileName = `launch/${screen}-${scheme}.png`;
          const source = plainSky(w * ratio, h * ratio, skies[scheme]);
          this.emitFile({ type: 'asset', fileName, source });
          const media = `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait) and (prefers-color-scheme: ${scheme})`;
          const attrs = { rel: 'apple-touch-startup-image', media, href: base + fileName };
          tags.push({ tag: 'link', attrs });
        }
      }
    },
    // Last in the head: the page's `charset` has to come in its first KB.
    transformIndexHtml: (html) => ({
      // An iPhone calls the app what the page is called.
      html: html.replace('<title>Recto<', `<title>${appName}<`),
      tags: tags.map((tag) => ({ ...tag, injectTo: 'head' })),
    }),
  };
}

export default defineConfig({
  base,
  // Declared in src/env.d.ts; values are JSON so they replace as string literals.
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_COMMIT__: JSON.stringify(commit),
    __BUILD_DATE__: JSON.stringify(date),
    __STORAGE_PREFIX__: JSON.stringify(storagePrefix),
    __RELEASED__: JSON.stringify(slot === undefined),
  },
  plugins: [
    buildStamp(),
    offlineWorker(),
    introduction(),
    installable(),
    gather(),
    write(),
    // The recogniser, its cores and its languages under `ocr/`, checked against their lock (PF-55).
    ocrAssetsPlugin(),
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
    plugins: () => [gather()],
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
