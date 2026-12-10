# 02. Code map

Chapter 2 of the Recto handoff. Facts read from the repository on branch `claude/zealous-pasteur-6mqn1l`
(develop line). Paths are relative to the repo root `/home/user/pdf-editor`. Line counts are `wc -l`
over non-test `.ts`/`.tsx` (and `.css` where stated); tests are excluded unless noted.

Short version for a port: **`packages/document-model` and `packages/engine` are UI-free and can be
reused as they are. `apps/web/src` mixes a large amount of reusable logic (stores, services, geometry,
commands) with a very large presentation layer (`shell/`, `ui/`, `home/`, CSS modules, glass, motion)
that a new design system would replace.** Roughly 57k lines of engine + 9k lines of model sit beside
about 183k lines of web-app TS/TSX and 30k lines of CSS in `apps/web/src` (excluding tests; tests add about 83k lines of
`*.test.*` in the web app alone).

---

## 1. Monorepo layout

pnpm workspace (`pnpm-workspace.yaml`): `apps/*`, `packages/*`, `tools/*`. No Turborepo/Nx; root scripts
call `pnpm -r`. `packageManager: pnpm@10.33.0`; `engines`: node `>=22.12.0`; `.nvmrc` = `22`.
TypeScript 6, strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`
(`tsconfig.base.json`). Licence Apache-2.0. One pnpm patch: `patches/tesseract.js@7.0.0.patch`.
Everything is `"private": true`; versions are all `1.0.0-beta.0` (changesets configured, not published).

| Workspace | Package name | What it is |
| --- | --- | --- |
| `apps/web` | `@pdf-editor/web` | The Vite app (the only shipped product). Also holds `e2e/` (Playwright, 111 specs), `harness/` (glass test harness, own Vite config), `lab/glass/` (glass experiments, built only with `RECTO_LAB=1`), `messages/` (i18n catalogs), `public/` (self-hosted fonts, favicon), `404.html`, `project.inlang/`. |
| `packages/engine` | `@pdf-editor/engine` | Source package (no build step: `build` is an echo; consumed as TS by the app). All PDF work. 56.9k LOC. |
| `packages/document-model` | `@pdf-editor/document-model` | Pure immutable document/workspace/history model. 8.8k LOC, zero dependencies. |
| `tools/*` | `@pdf-editor/*-tool` etc. | Dev/CI tooling, listed below. |
| `tooling/` | not a workspace | `materials.ts` (generates `styles/materials.css`), `playwright-chromium.ts` (launch flags shared by vitest and Playwright). |
| `test/` | not a workspace | Test-only PKI fixtures (`test/fixtures/pki`, .p12 files for signature tests). |

Root scripts (`package.json`): `dev` (vite, `@pdf-editor/web`), `build` (`pnpm -r --workspace-concurrency=1 build`),
`preview`, `typecheck` (`pnpm -r typecheck`), `lint` (runs `i18n` compile first, then `eslint . --max-warnings=0`),
`format` / `format:check` (Biome), `test` (`pnpm -r test`), `test:e2e`, `icons` / `icons:check`,
`changeset`, `ci` (format:check, lint, typecheck, test, build). Git hooks via `lefthook.yml`
(pre-commit: biome format + eslint on staged files; commit-msg: commitlint). Formatter is Biome
(`biome.json`); linter is ESLint 10 flat config (`eslint.config.js`) with react-hooks and jsx-a11y.
`renovate.json` pins dependencies and GitHub Actions digests.

`tools/` workspaces:

- `tools/dev/heavy.sh`: flock-based lock (`$TMPDIR/recto-heavy/slot-N.lock`, `RECTO_HEAVY_SLOTS`) so several
  worktrees on one machine run builds/e2e one at a time. `tools/dev/token-aliases.js`: maps old token names to new.
- `tools/ci/`: `changed-tests.ts` (lists unit tests and e2e specs a PR adds or changes, for burn-in jobs),
  `burn-in-unit.ts`.
- `tools/qa/`: `bundle-budget.ts` + `bundle-budget.json` (size gates), `compact-session.ts` (records the JS a phone
  session loads), `slowest-specs.ts`, annotation cross-viewer matrix (`annotation-matrix.ts`,
  `make-annotation-sample.ts`, uses pdf.js as a second renderer), `decisions-index.ts` (checks `docs/process/decisions.md`).
- `tools/copy-check/`: bans words/phrases in README, message catalogs (EN, TR) and web source (brand/copy rules).
- `tools/icons/`: generates `apps/web/src/ui/icons.generated.tsx` from Phosphor icons named in `manifest.json`.
- `tools/fonts/`: Python font subsetting (`build.py`, `subset.sh`, `SHA256SUMS`) for the self-hosted Inter Recto faces.
- `tools/fixtures/`: PDF fixture generators (demo, edit corpus, M4/M5 fixtures; `generate.ts`).
- `tools/media/`: Playwright scenes + ffmpeg that record README/about-page video and the social image
  (`budgets.json`, `family/` for the owner's other products' media). Run only by the `media` deploy job.
- `tools/perf/baseline.ts`, `tools/colour-audit/` (contrast/CVD/APCA measurement scripts and baselines),
  `tools/ocr-spike/`, `tools/signing-spike/` (research spikes), `tools/portfolio-redirect/` (a tiny static site
  with its own e2e, redirects the owner's old address to this app).

`docs/` is large (ADRs `docs/adr/0001…0035`, `ARCHITECTURE.md`, specs, design, brand, process, company, research,
archive). `docs/process/decisions.md` is the decisions index; the old design rules in it are void for the redesign,
but the technical ADRs (engine stack 0002/0011, model 0005, OCR 0012, signatures 0013, recipes 0014, Office 0035,
hosting 0004) remain the best explanation of why the engine is shaped as it is.

---

## 2. `packages/engine`

### 2.1 What it is

All PDF logic, browser-only, no network. `src/index.ts` is the full barrel (heavy: pulls pdf-lib, fontkit, pkijs,
EmbedPDF); `src/client.ts` is the **light main-thread entry** (`@pdf-editor/engine/client`): worker proxies,
protocol types, `EngineError`, pure helpers. It must not import pdf-lib/fontkit/pkijs/EmbedPDF (the
`engineClient` bundle gate, 120 KB, enforces it). Package `exports` also expose each worker entry
(`./pdfium.worker`, `./assembler.worker`, `./compress.worker`, `./analysis.worker`, `./signature.worker`),
assets (`./qpdf.wasm`, `./ocr/assets`, `./office/assets`, `./office/office.lock.json`) and a few pure helpers
(`./overlay-geometry`, `./ink-outline`, `./images`, `./constants`, `./text-to-pdf`, `./fonts`).

### 2.2 The interfaces (`packages/engine/src/types.ts`, 3,401 lines, the contract)

All geometry is PDF user space (points, unrotated, origin bottom-left). Every call takes
`EngineCallOptions { signal?: AbortSignal }`; abort rejects with `EngineError('aborted')`. Errors are
`EngineError` with an `EngineErrorCode`. Bytes cross the worker boundary as `ArrayBuffer` and are
**transferred** (the caller loses them).

- **`PdfRenderer`** (PDFium): `open(id, bytes, {password})` returns `OpenedDocument` (pages with size/rotation/label/
  CropBox, outline, metadata, flags such as `repaired`/`encrypted`); `close`; `renderPage(id, index, {scale, clip, rotation…})`
  returns an `ImageBitmap`; `getPageText` (glyph runs with rects); `search(id, query, {onProgress})` (streams hits per page).
- **`PdfEditor`** (PDFium + pdf-lib post-pass): annotations (`listAnnotations`, `createAnnotation`, `updateAnnotation`,
  `deleteAnnotation`; kinds highlight/underline/strikeout/squiggly, ink, square/circle, line/polygon/polyline, free-text,
  note, stamp, link), forms (`listFormFields`, `setFormFieldValue`), `applyRedactions`, `save(id, SaveOptions)`
  (flatten annotations/forms, removeSecurity, includeComments), optional `getAnnotationAppearance`, `appendInkPath`.
- **`PdfAssembler`**: `assemble({document, sources, blobs}, options)` turns a `VirtualDocument` into bytes
  (pdf-lib `copyPages`; reconciles outline, links, AcroForm, page labels, XMP, metadata, security, overlays/furniture;
  returns `ReconciliationReport`). **`SourceInspector`** (same worker): `inspect(bytes)` / `getPageLabels` reads labels,
  /Lang, outline open-state, note state, encryption facts that PDFium does not expose. `diagnose()` gives the
  document-info findings.
- **`PdfPlumber`** (qpdf WASM): `process(bytes)` repairs/linearises; `PlumberResult { bytes, repaired, warnings }`.
- **`PdfVerifier`**: `verify(bytes, VerificationExpectation)` re-opens an export and checks page count/sizes/rotation,
  outline, labels, form fields, annotation counts and conformance, OCR words, created fields.
- **`PdfTextEditor` / `PdfParagraphEditor`** (in the PDFium worker, raw PDFium access): `locateRuns`, `analyzeRun`,
  `analyzeParagraphs`, `glyphPaths`, `checkEditability`, `applyTextEdit`, plus paragraph layout/edit/preview calls
  (`analyzeParagraphLayout`, `applyParagraphEdit`, `renderParagraphPreview`). Honest outcomes: `TextEditHonesty`,
  `TextEditBlocker`. Pure `layoutParagraph` / `decideOverflow` run on the main thread per keystroke.
- **`PdfRedactor`**: `applyRedactionPlan` (engine pass in scratch docs, then pdf-lib scrub of content text, metadata, strings,
  structure, annotations), `verifyRedactedOutput` (forensic self-check on final bytes, `ForensicReport`),
  `computeSaveReceipt`. Failure type: `RedactionFailedError`.
- **`PdfImageEditor`**: `locateImages`, `extractImage`, `transformImage`, `removeImage`, `replaceImage`.
- **`PdfOcrLayer`** + **`OcrRecognizer`**: `ocrPageFacts`, `renderForOcr`, `applyOcrLayer` (invisible text layer using a
  glyphless font) on the PDFium side; `ensureLanguages` / `recognize` / `dispose` on the Tesseract side (pool of
  recognizers, language packs from `ocr/lang`, locked by `ocr/langs.lock.json`).
- **Signatures** (not behind one interface; proxy in `worker/signature-proxy.ts`): `validate` (CMS/PKCS#7 via pkijs,
  revisions, chain, timestamps, "what changed after signing"), `sign` (PKCS#12, visual appearance, optional TSA).
- **Compare** (`analysis/`, own worker): page alignment, pixel diff (pixelmatch), text diff (diff), fact diff. **Convert**
  (`convert/`): PDF to Markdown/text/HTML-ish files with layout inference. **Compress** (`compress/`): image resampling,
  dedupe, presets, qpdf. **Rasterize** (`rasterize/`): PDF to images. **text-to-pdf**: text/markdown to PDF with bundled fonts.
- **`EngineCapabilities`**, `EngineError`, `ExportPlan`/`planExport` (`export-plan.ts`: derives the assembler document, label ranges
  and the verification expectation from a workspace).

### 2.3 Worker model

Everything heavy runs in module workers via **Comlink** (`comlink ^4.4.2`), constructed by the app with Vite's `?worker`
imports (the engine never builds workers itself; same-origin so CSP needs only `worker-src 'self'`). Proxies:
`createPdfiumProxy`, `createAssemblerProxy`, `createCompressProxy`, `createAnalysisProxy`, `createSignatureProxy`
(each `src/worker/create-*-proxy.ts` or `*-proxy.ts` with a matching `*-protocol.ts` wire type).

| Worker (src/worker) | Hosts | Lifetime |
| --- | --- | --- |
| `pdfium.worker.ts` | `PdfiumAdapter` (render/edit) on a PDFium engine from `@embedpdf/engines` + `@embedpdf/pdfium` (WASM 2.15.1, single threaded, self-hosted, **no CDN, no COOP/COEP**), plus `PdfTextEditor`, `PdfImageEditor`, `PdfRedactor`, `PdfOcrLayer` with raw PDFium access (`pdfium/host`: `HostedEngine.withRawAccess`, per-source shared/exclusive locks) | Started lazily on first open, kept; app can park/end it when idle |
| `assembler.worker.ts` | `PdfLibAssembler` (`@cantoo/pdf-lib`), inspector, diagnostics, annotation finalize post-pass | Shared with the PDFium worker as its "inspector" through the main thread |
| `compress.worker.ts` | Compress, rasterize, qpdf plumber (qpdf WASM in `packages/engine/qpdf/dist`, built reproducibly by `qpdf-wasm.yml`) | Per job |
| `analysis.worker.ts` | Compare pipeline (own PDFium instance) | Idle timeout |
| `signature.worker.ts` | Validate and sign (pkijs/asn1js), own PDFium for "did pages change" | Idle timeout 5 min (`SIGNATURE_IDLE_MS`) |

The PDFium worker's compiled `WebAssembly.Module` is posted to other workers (`pdfium/wasm-module.ts`, `postableModule`)
to avoid recompiling. Tesseract runs in its own workers from `tesseract.js` (patched). Office conversion
(LibreOffice WASM package, ADR-0035) is fetched at build time (`packages/engine/office/fetch.ts`, locked by
`office.lock.json`, ~79 MB, emitted under `dist/convert/`) and driven from `apps/web/src/office/` and `pwa/office-worker.ts`.

### 2.4 Module folders (`packages/engine/src`, non-test LOC)

| Folder | LOC | Role |
| --- | --- | --- |
| `pdfium/` | 5,319 | `PdfiumAdapter` (renderer+editor+verifier), annotation mapping (EmbedPDF to our types), coordinate fixes for /Rotate, `host/` (hosted engine, doc contexts, locks, memory), form finalize, wasm module sharing |
| `pdflib/` | 6,102 | `PdfLibAssembler`, inspect, metadata (Info+XMP), overlay layout/geometry (headers/footers/watermarks/page numbers/Bates), page labels, page resize, named destinations, strip-scripts, diagnostics |
| `text-edit/` | 12,714 | In-place text editing: content-stream analysis, run/paragraph blocks, line breaking, overflow, editability, fonts (subset/embed), verification, finalize. Largest module |
| `redaction/` | 4,791 | Apply plan, content-stream text removal, scrubs (metadata, strings, structure, annotations), forensic checks, byte grep, save receipt, export hooks |
| `signatures/` | 4,625 | CMS, certificates, PKCS#12, revisions/xref, validate, sign, timestamp, visual appearance |
| `worker/` | 3,017 | The five worker entries, proxies and protocols |
| `ocr/` | 2,652 | Recognizer pool, language packs, quality thresholds, layer building, glyphless font, verify |
| `analysis/` | 2,605 | Compare pipeline (align, pixels, text diff, facts, scheduler) |
| `compress/` | 1,770 | Analyze, resample, dedupe, encode, presets |
| `annotations/` | 1,713 | Conformance checker, finalize post-pass, free-text/ink/stamp appearance streams |
| `text-to-pdf/` | 1,506 | Text and Markdown to PDF |
| `convert/` | 1,503 | PDF to text/Markdown conversion |
| `edits/` | 1,410 | `EngineEdit` log: JSON payloads, `applyEngineEdit` (returns inverse), `replayEngineEdits` |
| `image-objects/` | 1,297 | Locate/extract/transform/replace images via raw PDFium |
| `plumber/`, `structure/`, `rasterize/`, `fonts/`, `images/`, `office/` | 510, 390, 288, 421, 237, 100 | qpdf args, xref check/tail repair, page rasterizing, bundled font catalog (Inter, Noto Serif, JetBrains Mono) and substitutes, JPEG orientation, Office data rewrite |
| top level | 4,062 | `types.ts`, `index.ts`, `client.ts`, `export-plan.ts`, `constants.ts`, `README.md` |

### 2.5 Dependencies

`@pdf-editor/document-model` (workspace), `@embedpdf/{engines,models,pdfium}` 2.15.1 (pinned; PDFium WASM and
its TS wrapper), `@cantoo/pdf-lib` 2.11.1 and `@cantoo/fontkit` 2.0.12 (fork of pdf-lib; fonts), `comlink`,
`fflate` (zip/deflate), `pkijs` + `asn1js` (signatures), `tesseract.js` and `tesseract.js-core` 7.0.0 (OCR),
`diff` (text diff), `pixelmatch` (visual diff), `linebreak` (UAX 14 line breaking). Dev: `pdfjs-dist` 6.3.289 (second renderer
for the cross-viewer annotation matrix). No network access anywhere; fonts, wasm, OCR packs and the Office package are
self-hosted.

### 2.6 How a UI calls it: the engine bridge (`apps/web/src/engine/`, 4.6k LOC)

`engine/engine-service.ts` (1,436 lines) is the app's **single entry point**; `getEngineService()` returns a
module singleton `EngineService`. It imports nothing from stores or UI (only `viewer/geometry` helpers), so it is
portable. It:

- constructs the PDFium worker (`import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker'`), the wasm URL
  (`@embedpdf/pdfium/pdfium.wasm?url`) and wraps with `createPdfiumProxy`;
- exposes `open(file...)`, `close`, `renderPage(request)` (priority queue `render-queue.ts`: Read pages > visible thumbs >
  offscreen thumbs; shared jobs; abort when all requesters leave), `getPageText`, `search`, `saveSource`, `verify`,
  `sourceBytes` (copy of original bytes kept as a Blob), `editor()`, `textEditor()`, `imageEditor()`, `redactor()`,
  `ocrLayer()`, paragraph helpers, `invalidatePage` / `requestClippedRepaint` (re-render only a dirty box), `pageRevision`,
  `park` / `reopenSource` (memory), `setPasswordPrompt`;
- caches `ImageBitmap`s in a byte-budgeted LRU (`bitmap-cache.ts`), scales via `render-scale.ts`, serialises calls with
  `engine-gate.ts` (CallGate), prewarms after first paint (`engine-prewarm.ts`), records start-up marks (`engine-startup.ts`),
  and **never rejects**: every method resolves to `EngineResult<T>` (`engine-result.ts`, `ok`/`fail`).
- `worker-hosts.ts` manages the signature, analysis and OCR workers; `assembler-client.ts` the assembly worker.

Typical UI call: `const r = await getEngineService().renderPage({sourceId, index, rotation, scale, priority, signal})`,
then draw `r.value.bitmap` into a canvas (`pages/PageCanvas.tsx`). A new shell can keep `engine/` untouched.

### 2.7 Reuse verdict

**Reusable unchanged.** The engine has no UI, no store, no DOM-framework dependency. A new UI imports
`@pdf-editor/engine/client` for the proxies/types, constructs the workers with its bundler's `?worker`, and (strongly
recommended) copies/keeps `apps/web/src/engine/` as the main-thread orchestration layer. Caveats: it is a source package
(the consumer must compile TS and handle `?worker`, `?url` imports and wasm assets); it assumes the consumer pins the
EmbedPDF version (`PINNED_EMBEDPDF_VERSION`); WebKit has special handling (`src/webkit.ts`). Dropping it into a new Vite app
beside the old one works because `apps/web/vite.config.ts` plugins `ocrAssetsPlugin` and `officeAssetsPlugin` come
from the engine package (`@pdf-editor/engine/ocr/assets`, `/office/assets`) and a `sharedFontkit` plugin must be copied
(see section 8).

---

## 3. `packages/document-model`

Zero runtime dependencies, no DOM or Node APIs (ADR-0005, ADR-0007). Everything is pure functions over immutable
data; structural sharing makes snapshots cheap. `src/index.ts` re-exports all modules.

- **Types** (`types.ts`): branded ids (`SourceId`, `DocumentId`, `PageId`, `BlobId`), geometry (`Rect`, `Size`, `Rotation`;
  PDF user space), `SourceDocument` (immutable facts about an opened file: pages, sizes, authored labels, fingerprint, flags,
  outline), `VirtualDocument` (ordered pages referencing `{source, index}` or an image blob, rotation/crop/resize per
  page, label ranges, outline, metadata, form-field plan, furniture/overlays, security), `Workspace` (sources +
  documents + order + active id + `engineEdits`), `History`/`HistoryEntry`.
- **Operations** (`workspace.ts`, `pages.ts`, `outline.ts`, `labels.ts`, `metadata.ts`, `resize.ts`, `fields.ts`): `addSource`,
  `newEmptyDocument`, `closeDocument`, move/rotate/delete/duplicate/insert pages, interleave, merge, split, reverse, crop,
  page-label ranges (`deriveLabelRanges`, `needsPageLabels`), outline editing (nodes become `unresolved` when pages leave
  and are restored if they return), metadata, page resize, created form fields. Every operation takes a workspace and returns
  a new one; no-ops return the same object; misuse throws `DocumentModelError` with a code. Page ids are stable across moves;
  new ids come from an injected `IdGenerator` (`ids.ts`, random in the app, sequential in tests).
- **History** (`history.ts`): snapshot stack (`past`/`present`/`future`), limit 200, coalescing by `coalesceKey` inside 800 ms
  (drags, sliders). Content edits executed by the engine (annotations, form values, text/image edits, redactions, OCR) are
  **recorded in `Workspace.engineEdits`** as `EngineEdit` commands, so they undo with the same stack; replay is done by the
  app (`annotations/edit-runner.ts`).
- **Serialization** (`serialize.ts`): `serializeWorkspace` / `deserializeWorkspace`, versioned JSON (`version: 1`),
  hand-written guards, invariants checked on load (`invariants.ts`). Bytes are never in the model. Used by session snapshots.
- **Recipes** (`recipe.ts`, 2,513 lines): the `.pdfrecipe.json` batch format (ADR-0014): typed step kinds (rotate, crop, page
  size, page numbers, header/footer, Bates, watermark, flatten, compress, metadata, security, OCR, export, convert) with
  validation (`RecipeProblem`) and limits. Consumed by `apps/web/src/batch/`.
- `selectors.ts`: read helpers (active document, page lookup, effective labels).

**Reusable: yes, unchanged.** It is the data layer a new shell should keep: it already encodes the undo semantics, page
identity, labels/outline integrity and persistence. The only coupling is conceptual: the app stores a "commands" notion as
pure functions called through `useWorkspaceStore.applyOperation`, not a command class hierarchy.

---

## 4. `apps/web` architecture

### 4.1 Entry point and boot sequence

`apps/web/index.html` (strict CSP: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self';
worker-src 'self'; frame-src blob:`; dark only; OG tags for `https://erendenizk.github.io/recto/`) loads `src/main.tsx` (71 lines):

1. CSS: `styles/fonts.css`, `tokens.css`, `reset.css`, `global.css`.
2. `startServiceWorker()` (`pwa/register.ts`); lab build hook (`__LAB__`).
3. Turkish locale pre-loads the Latin Extended Inter face.
4. `launchEdition()` (`shell/frame/edition.ts`) decides **once** the edition: `compact` iff `(pointer: coarse)` and
   `min(screen.width, screen.height) < 600`; else `full`. `?edition=compact|full` overrides for the session
   (`sessionStorage` key `pdf-editor:edition:v1`). `data-edition` is set on `:root`.
5. The chosen edition is a **lazy chunk**: `shell/compact/CompactApp` (phone) or `app.tsx` (everything else), loaded via
   `pwa/boot-reload.ts` `loadOrReload` (retry, one reload, then a static "Reload" screen). Vite plugin `recto:edition-chunks`
   enforces that the edition chunk is a facade nobody else imports.
6. `<FrameClass/>` (`useSizeClass`) mirrors `data-size` / `data-short` on `:root`.

`app.tsx` (full edition root) registers commands in layout effects keyed by locale (`registerAppCommands`, arrange, document,
outline, signature, sample), starts signature validation (`signatures/signature-store.ts`), `startSession({edition:'full'})`
(`session/session.ts`: restore from OPFS snapshots), prewarms the engine, wires the password prompt
(`engine.setPasswordPrompt(requestPassword)`), installs the app scroll thumbs, and mounts
`<LocaleBoundary><AppShell/><SaveCopyHost/><DocumentSheetsHost/><CertificateSheet/><OperationDialogsHost/></LocaleBoundary>`.
`CompactApp.tsx` does the equivalent for the phone and never mounts `AppShell`.

### 4.2 State: Zustand stores

Zustand 5, no persistence middleware; persistence is by hand (`state/safe-storage.ts` wraps `localStorage`, session
snapshots go to OPFS). About 50 stores. The central ones in `apps/web/src/state/` (6,452 lines):

| Store (hook) | Path | Responsibility |
| --- | --- | --- |
| `useWorkspaceStore` | `state/workspace-store.ts` (930 lines) | **The hub.** Holds `History` (workspace = `history.present.workspace`), per-source file info, document colours, image blobs, `dirtySources`, `editBlobs`. Actions: `openFiles`, `loadSources`, `closeDocument`, `setActive`, `reorderDocuments`, `movePages`/`rotatePages`/`deletePages`/`duplicatePages`, `applyOperation(fn, label)`, `applyComposed(prelude, fn, label)` (async prelude then one history entry), `applyEngineEdit`, `undo`/`redo`/`jumpTo`, `replaceHistory`. Owns engine source lifetime (a source stays open in PDFium while any history entry references it). Guarded by the change guard. |
| `useUiStore` | `state/ui-store.ts` | Panels (persisted `ui:v3`), where the shell is (Library, document, Compare), per-document surface/markup, zoom, grid size, overlays |
| `useViewStore` | `state/view-store.ts` | Current page, pages in view, read layout (`continuous`/`single`/`two-up`), scroll-to-page requests |
| `useSelectionStore` | `state/selection-store.ts` | Page selection, range anchor, grid selecting mode, page clipboard |
| `useLockStore` | `state/lock-store.ts` (+ `lock-check.ts`) | Per-document lock with reasons `user`/`signed`/`restricted`/`default` |
| `guard.ts` | `state/guard.ts` | "Can change" guard: every command declares an `Act`; guard refuses by lock/mode |
| `useSavedStore` | `state/saved-store.ts` | Which history state of each document is "in its file" (drives the dirty dot and Save) |
| `useAppearanceStore` | `state/appearance-store.ts` | Glass (Clear/Tinted/Solid), reduce motion, glow, dim pages |
| `useRenderQualityStore` | `state/render-quality.ts` | Glass start state, the automatic cost ladder (degrades blur/GPU glass on slow frames) |
| `useInputPolicyStore` | `state/input-policy-store.ts` | Pen/finger rules, open-locked, hints; persisted `pdf-editor:input-policy:v1` |
| `usePasswordStore` | `state/password-store.ts` | Password prompt queue the engine calls back into |

Feature stores live with their feature (selected): `annotations/annotation-store.ts`, `viewer/tool-store.ts`,
`viewer/search.ts`, `text-edit/text-edit-store.ts`, `image-objects/image-store.ts`, `forms/form-store.ts`,
`redaction/redaction-store.ts` + `apply-store.ts`, `crop/crop-store.ts`, `compare/compare-store.ts`, `ocr/ocr-store.ts`,
`scan/scan-store.ts`, `signatures/{signature,sign,saved-signatures}`, `furniture/furniture-store.ts`, `export/export-store.ts`,
`files/save.ts` (`useSaveStore`), `files/recents.ts`, `home/library-store.ts`, `session/session-store.ts`,
`jobs/job-store.ts` (background jobs and progress capsules), `ui/Toast/toast-store.ts`, `ui/sheet/sheet-store.ts`,
`outline/outline-view-store.ts`, `batch/batch-store.ts`, `office/office-store.ts`, `history/scrubber-store.ts`,
`shell/frame/frame-store.ts`, `shell/compact/compact-store.ts`, `dnd/drag-store.ts`.

Coupling note: ~200 non-test files import `useWorkspaceStore` and ~59 import `getEngineService`; they are the app's two real singletons.

### 4.3 How a document flows

1. **Open.** Sources: file picker/drag/drop/launch queue/recents/sample (`files/open-files.ts`, `files/launch-queue.ts`,
   `files/recents.ts`, `sample/`). `useWorkspaceStore.openFiles(files)` reads bytes, calls `EngineService.open` (PDFium worker
   `PdfRenderer.open`; password via `usePasswordStore`), receives `OpenedDocument`, and runs `document-model.addSource` through a
   history entry (`applyComposed`). The service keeps a Blob copy of the original bytes. Signature validation starts
   (`signatures/signature-store.ts`); lock reasons are derived (`state/lock-check.ts`).
2. **Render.** `stage/ReadView.tsx` (page view) and `stage/grid/` (Pages light table), `shell/sidebar/ThumbnailList.tsx` lay
   out pages (`@tanstack/react-virtual`); each page is a `pages/PageCanvas.tsx` that asks `EngineService.renderPage` for a bitmap
   at the exact device-pixel scale, draws it, and the service evicts from its LRU freely. `viewer/` adds text layer, link layer,
   search highlights, zoom/jump/navigation controllers; `page-overlays.tsx` mounts annotation, form, crop, redaction, image,
   furniture, OCR layers over each page.
3. **Edit.** Two kinds. *Structural* edits (move/rotate/delete pages, combine, split, outline, labels, metadata, crop,
   resize, furniture) call `applyOperation` with a document-model function: pure, instant, one history entry. *Content* edits
   (annotations, form values, text edit, image edit, redaction, OCR) are executed by the engine, then recorded as `EngineEdit`
   via `applyEngineEdit`; `annotations/edit-runner.ts` keeps one serial queue and, on undo/redo/jump, replays the difference
   (inverse edits; text edits re-open the source from original bytes and replay). Drawing UI: `markup/` (palette),
   `annotations/` (layer, pen, lasso, tools), `text-edit/`, `forms/`, `image-objects/`, `redaction/`, `crop/`, `signatures/`.
4. **Save/export.** `export/export-service.ts` (`prepareExport`): plan (`planExport`), choose per source whether original bytes or
   `PdfEditor.save` (PDFium) is used, finalize text/image edits, assemble in the assembler worker (progress), then **verify** by
   re-opening and comparing (redaction forensic check on the final bytes). `files/save.ts` (`saveDocument`, File System Access
   handle, write then read back and compare) and `export/deliver.ts` (download fallback) deliver; `export/SaveCopy*`, `SaveReceipt`
   are the Save-a-copy UI; `files/revert.ts`. Compress/convert/OCR/batch/compare run through `tools/`, `convert/`, `ocr/`, `batch/`
   (runner executes `Recipe` steps), `compare/`.
5. **Persist.** `session/` writes snapshots (serialized workspace + engine-edit log + original bytes) to OPFS through
   `session/opfs-writer.worker.ts` within 2 s of any change, restores on launch, and guards `beforeunload`.

### 4.4 i18n (Paraglide)

`@inlang/paraglide-js` 2 with `plugin-message-format`; `apps/web/project.inlang/settings.json` (base locale `en`, locales
`en`, `tr`, files `messages/{locale}.json`: 5,422 and 3,737 lines). Compiled output goes to `src/i18n/paraglide/` (generated,
never edited) by `pnpm --filter @pdf-editor/web i18n` (= `paraglide-js compile --project ./project.inlang --outdir
./src/i18n/paraglide --strategy baseLocale …`); `lint` and `typecheck` run it first, and the Vite plugin recompiles in dev.
Usage: `import { m } from '../i18n'; m.some_key({count})`. Never call messages in module constants (the language switches
at runtime). Locale choice and switching: `src/i18n/locale.ts` (browser language or stored choice), `LocaleBoundary.tsx`
remounts the shell on change, `use-locale.ts`, `format.ts` (numbers, percent, dates, sizes). A unit test fails when the two
catalogs differ in keys. Message keys are snake_case grouped by area; the Turkish file must be proper Turkish.

### 4.5 PWA

`vite-plugin-pwa` (`generateSW`, `registerType: 'prompt'`, manifest `Recto`, `display: standalone`, `scope`/`start_url`/`id` =
`base`). `src/pwa/`: `register.ts` (armed after first paint), `service-worker.ts` (status store, update checks on focus,
idle prefetch of the PDFium and qpdf wasm into a CacheFirst runtime cache so the first offline session can open files),
`update-toast.ts` ("Update ready · Reload"), `boot-reload.ts`, `office-worker.ts` (a SW path that adds cross-origin isolation
headers for the Office conversion). Precache ceiling 4 MB per JS chunk; wasm never precached; fonts over 1 MB runtime-cached.
`e2e/offline.spec.ts` and `boot-reload.spec.ts` cover it.

### 4.6 Glass: CSS materials and the GPU layer

Two layers (ADR-0022, ADR-0024, decisions GLS-*):

- **CSS materials.** Tokens in `src/styles/tokens.css` (892 lines, "Recto Glass": layer 1 raw ramps `--n1…--n12`, lime,
  aurora; layer 2 semantic roles; layer 3 control block; blocks for coarse pointer, Glass Tinted/Solid, more contrast, Dim
  pages, forced-colors, P3). `token-registry.ts` names every token; `tokens.test.ts` enforces. `materials.css` (393 lines,
  **generated**) comes from `styles/coverage-registry.ts` + tier tokens via `tooling/materials.ts`
  (`pnpm --filter @pdf-editor/web materials [--check]`); never edit by hand (`materials.test.ts` fails on drift). Surfaces are made
  with `ui/Surface.tsx` (`<Surface tier="chip" sigma={7} as="button">` writes `mat mat-chip s7 c8` classes) or CSS modules
  `composes: mat …`. `styles/material-lens.ts` / `lens-map.ts` add an SVG backdrop-lens. Dark only (the light theme is removed).
  Other style files: `motion.css`, `focus.css`, `controls.css`, `scrollbars.css`, `fonts.css` (Inter Recto, self-hosted in
  `public/fonts/`), `apca.ts` (contrast math), `glass-runtime.ts`.
- **GPU glass** (`src/glass-gpu/`, 1.6k LOC): a single fixed WebGL2 canvas under the chrome. `index.ts` is the small registration
  API (in the compact chunk): a component opts in with the attribute `data-gpu-glass="capsule|circle|rect|edge"` inside a host root
  or `registerGpuGlass(el, {shape, radius, tone})`; the hook `useGpuGlassHost(root, active, paused)` (used by
  `shell/compact/CompactReader.tsx`, the only consumer) lazy-loads `renderer.ts` once idle and only when `gpuGlassEligible`. The
  renderer treats each page canvas under a piece as a texture (blur with mips), reads the piece's own CSS tint/filter so GPU
  and CSS look the same, draws on change only, and falls back silently to CSS on any failure (context lost, slow frames, shader
  error). Debug: `?glassstats=1`. `useGlassTier` and the render-quality ladder in `state/render-quality.ts` decide degradation.

### 4.7 Shell: frame, capsule, dock, sidebar (full edition)

`shell/AppShell.tsx` composes layers (ADR-0031, size-class shell): page scroller (`shell/Stage.tsx`, `main`) + soft scroll edge +
sidebar + **DockBand** (dock + page pill) + **TopStrip** or compact bar + drop overlay; portalled: contextual bars, toasts,
sheets, menus, dialogs, tooltips. Layers report boxes and `useFreeRect` writes `--free-top|right|bottom|left` on `:root`; the stage sits
in the free rect so pages scroll beneath the glass but rest clear of it. Size classes (`shell/frame/size-class.ts`) switch top strip
(medium and up) vs compact bar and dock the sidebar from expanded up. Global shortcut listener, F6 region cycling
(`shell/frame/regions.ts`), file drops, appearance on the root element, focus mode and hide-on-scroll live here.

- `shell/frame/` (7.9k TS + 2.7k CSS): `TopStrip`, `TitleMenu` (+ items), `PagePill` (+ menu), `DockBand`, `Dock`, `DocumentTabs`
  (tab reorder, overflow, motion), `SaveButton`, `UndoRedo`, `ToolsMenu`, `FindEntry`, `LockSwitch`, `OriginalPill/Row`
  (see original), `frame-store.ts`, `frame-insets.ts`, `size-class.ts`, `edition.ts`.
- `shell/capsule/` (1.1k): "the one morphing bottom element" (`Capsule.tsx`, `capsule-content.ts`, `capsule-morph.ts`) with shapes
  dock / palette / locked / pages.
- `shell/sidebar/` (2.7k): Pages thumbnails, Find results, `Sidebar.tsx`. `shell/review/` (831) the Review panel (OCR words, comments,
  checks); `shell/panels/` (Redactions list); `OutlinePanel`, `FormsPanel`, `CommentsPanel`, `CommandPalette`, `ShortcutOverlay`,
  `PasswordDialog`, `announcer.ts` (live region), `focus-opened-page.ts`.
- `markup/` (4.1k): the palette/ink strip around the dock; presets edited in `annotations/pen/PresetEditor`.
- `stage/` (10.6k): `ReadView`, Pages grid (`stage/grid/`, pragmatic-drag-and-drop), page context menus, arrange actions,
  section operations (combine/split/extract plans), resize dialog, canvas zoom.
- `commands/` (8.2k): **command registry** (`registry.ts`: every user action is a command with title, shortcut, `act`, `when`,
  keywords), `keymap.ts`, `shortcuts.ts`, fuzzy search and palette intents (`commands/intent/`), `use-shortcuts.ts`. The registry
  is the seam between UI and behaviour; a new shell can drive the same commands.

### 4.8 Compact (phone) edition

`shell/compact/` (15.6k TS + 4.6k CSS), its own shell, chosen at boot (section 4.1), loaded as a separate chunk; never mounts
`AppShell`. Reuses engine, workspace store, file intake, recents, `PageCanvas`, search, outline, i18n and tokens. Contents:
`CompactApp`, `CompactLibrary`, `CompactReader` (pages, collapsible top bar, bottom `PhoneCapsule`), sheets (`CompactSheets`,
`CompactMoreSheets`, Pages overview, Contents, Go to page, Info, Settings), gestures (`gestures.ts`, `overview-gesture.ts`),
liquid-menu/chrome-spring motion, `compact-store.ts`, `compact-actions.ts`, and editing in `shell/compact/mark/` (6.2k:
edit island, tool drawer/list, touch bar, text tray, keyboard, selection, `bridge.ts` to the full app's annotation logic). Phone
bundle budget: `compact` 320 KB gate, `compactSession` 640 KB cap (`tools/qa/bundle-budget.json`).

### 4.9 Platform seam and flags

`#platform` alias (Vite + tsconfig `paths`) resolves to `src/platform/web/index.ts` (target `web`; `desktop` is a planned second
adapter; `platform/port.ts` defines `Platform { target, connectSources, network }`). Build-time `define`s: `__APP_VERSION__`,
`__APP_COMMIT__`, `__BUILD_DATE__`, `__RENDER_OVERRIDE__` (env `RECTO_RENDER_OVERRIDE=1`, e2e needs it), `__TARGET__`,
`__LAB__` (`RECTO_LAB=1`). `labs/` is the in-app Labs flags section (`labs/flags.ts`).

### 4.10 Parts to replace vs parts to keep

**UI shell (replace with a new design system and shell):** `shell/**` (except pure helpers), `ui/**` (Base UI wrappers, Surface,
sheet host, toast region, icons), `home/**` views (Library, Desk, Beam, Aura), `markup/**` views, `stage/**` views and grid
motion, `settings/**` views, all `*.module.css`, `styles/*` (tokens, materials, controls, focus, motion), `glass-gpu/`, `motion/`,
`brand/`, `privacy/PrivacyShield`, the compact edition views, and per-feature `*Sheet`, `*Dialog`, `*Layer`, `*Panel` components.

**Logic worth keeping (importable by a new shell):** `state/*` (workspace, selection, guard, lock, saved, view; strip UI-only
fields from `ui-store`), `engine/*`, `files/*`, `export/export-service.ts` + `deliver.ts` + `filename.ts` + `summary.ts` + receipt
logic, `session/*` (snapshot, restore, writer, retention), `commands/registry.ts` + `keymap.ts` + `shortcuts.ts`, `viewer/`
geometry/text-model/search/read-controller/zoom-controller/navigation, `annotations/{edit-runner,geometry,quads,ink,tools,
annotation-store,actions,page-text}`, `text-edit/{model,paragraph-model,runs,actions}`, `forms/{form-store,actions,navigation}`,
`redaction/{redaction-store,apply-store}`, `crop/{geometry,plan,crop-store}`, `ocr/{ocr-model,ocr-run,ocr-job,ocr-store}`, `batch/
{runner,steps,recipes-store}`, `compare/{compare-runner,changes}`, `signatures/{signing,status,signature-store,saved-signatures}`,
`outline/outline-actions`, `history/{labels,history-applied,preview}`, `i18n/*`, `pwa/*`, `jobs/job-store.ts`, `office/`
(converter, package-store, flow), `dnd/{geometry,drop}`, `errors/present.ts`.

---

## 5. Feature to folder table (`apps/web/src`)

LOC = non-test TS/TSX; CSS = CSS and CSS modules; Kind: L logic, P presentation, M mixed. "Reuse" = what a new shell can take.

| Folder | Purpose | TS LOC | CSS | Kind | Reuse for a new shell |
| --- | --- | --- | --- | --- | --- |
| `annotations/` | Annotation tools, layer, pen/lasso/stamps, edit runner, store | 18,146 | 1,087 | M | `edit-runner`, `annotation-store`, `geometry`, `quads`, `ink`, `tools`, `actions`; rebuild `*Layer`/`*Bar`/`pen/*` views |
| `batch/` | Batch/recipe sheet and runner | 5,717 | 410 | M | `runner`, `steps`, `recipes-store`, `zip`, `deliver`; rebuild sheet/editor |
| `brand/` | Brand mark | 114 | 11 | P | Nothing (new brand) |
| `commands/` | Command registry, keymap, palette fuzzy/intent | 8,206 | 0 | L | All (registry, shortcuts, keymap data, fuzzy, intents) |
| `compare/` | Compare view, changes list, runner | 3,144 | 509 | M | `compare-runner`, `compare-store`, `changes*`, `layout`; rebuild views |
| `convert/` | PDF to text/Markdown commands | 248 | 0 | L | All |
| `crop/` | Crop dialog and layer | 1,747 | 130 | M | `geometry`, `plan`, `crop-store`, `actions`; rebuild layer/dialog |
| `dnd/` | Drag state and drop rules | 1,373 | 110 | M | `drag-store`, `drop`, `geometry`, `pointer-drag` |
| `document/` | Info sheet, metadata editor, security, diagnostics | 2,290 | 352 | M | `document-store`, `document-commands`, `diagnostics`, `password-*`, `security-text`, `strip-items` |
| `engine/` | Main-thread engine bridge | 3,048 | 0 | L | All (see 2.6) |
| `errors/` | Error presentation helper | 195 | 0 | L | All |
| `export/` | Export pipeline, Save a copy, receipts, print | 6,083 | 445 | M | `export-service`, `deliver`, `print*`, `filename`, `summary`, `receipt*`, `save-copy-model/run`; rebuild sheet UI |
| `files/` | Open, save, recents, launch queue, revert, text/image intake | 2,846 | 0 | L | All |
| `forms/` | Form fields layer, autofill (My info), create-field tools | 5,423 | 509 | M | `form-store`, `actions`, `navigation`, `my-info`, `create/*store`; rebuild layer/editors |
| `furniture/` | Headers/footers/watermarks/page numbers/Bates | 2,464 | 87 | M | `furniture-model`, `-store`, `-preview`, `-commands`; rebuild dialogs |
| `glass-gpu/` | WebGL2 glass renderer | 1,561 | 0 | P | Technique only (only if the new design keeps glass) |
| `history/` | Undo list, scrubber, labels | 1,185 | 188 | M | `labels`, `history-applied`, `preview`, `actions`, `scrubber-store` |
| `home/` | Library/Desk/Recents/Continue, covers | 7,077 | 2,104 | M | `library-store`, `home-model`, `desk-model`, `covers`, `recent-*`, `home-actions`; replace views |
| `i18n/` | Paraglide wrapper, locale, formatting | 319 | 0 | L | All (and the `messages/` catalogs) |
| `image-objects/` | Image object select/move/resize/replace | 1,172 | 146 | M | `image-store`, `actions`, `handles`, `images` |
| `jobs/` | Background job store | 210 | 0 | L | All |
| `lab/`, `labs/` | Lab hook; Labs flags | 16, 495 | 0 | L | `labs/flags` |
| `markup/` | Markup palette, ink strip, tool buttons | 4,127 | 575 | P | Groups/labels data (`palette-groups`, `task-groups`, `doors`); views replaced |
| `motion/` | Spring/flip/view-transition helpers, no motion library | 3,437 | 0 | M | `springs`, `flip`, `reduced-motion` if keeping this approach; else replace |
| `ocr/` | OCR sheet, layer, run/job/model | 2,403 | 135 | M | `ocr-run`, `ocr-job`, `ocr-model`, `ocr-store`, `ocr-thresholds`, `ocr-deps` |
| `office/` | Office-to-PDF (LibreOffice WASM) sheet and flow | 1,375 | 45 | M | `converter`, `package-store`, `office-flow`, `intake`, `isolation` |
| `outline/` | Bookmarks edit actions, headings to outline | 1,190 | 57 | M | `outline-actions`, `headings-outline`, `outline-view-store`, `outline-commands` |
| `pages/` | `PageCanvas` (bitmap to canvas), tiled page, placeholders | 973 | 31 | M | `PageCanvas` + `page-geometry` (keep behaviour, restyle) |
| `pages-sheets/` | Combine/Split/Extract/Interleave/Insert-images sheets | 1,163 | 251 | M | `combine-files`, `split-preview`, `range-problems` |
| `platform/` | `#platform` port and web adapter | 34 | 0 | L | All |
| `privacy/` | CSP assertions, network-request audit, shield popover | 279 | 234 | M | `csp`, `external-requests` |
| `pwa/` | SW registration, status, update toast, boot reload | 567 | 0 | L | All |
| `redaction/` | Marks layer, apply sheet, stores | 2,878 | 219 | M | `redaction-store`, `apply-store`; rebuild layer/sheet |
| `sample/` | Teaching sample PDF intake | 408 | 0 | L | All |
| `scan/` | Camera scan, corner editor, perspective warp (WebGL) | 2,926 | 350 | M | `core/`, `warp/`, `encode`, `finish`, `scan-store`, `scan.worker.ts` |
| `session/` | OPFS snapshots, restore, retention, resume | 3,680 | 104 | L | All (UI: `KeptOnDevice`) |
| `settings/` | Settings sheet and rows | 2,484 | 330 | P | `search-index`, `open-settings`, commands |
| `shell/` | Frame, capsule, sidebar, review, compact edition, panels | 32,588 | 9,748 | P | `use-command-shortcut`, `announcer`, `frame/{size-class,edition,frame-insets,regions,tab-reorder,see-original}` logic; `compact/{gestures,reader-layout,jump,compact-store}`; everything else replaced |
| `signatures/` | Visual signatures, validation badges, saved signatures | 3,599 | 585 | M | `signing`, `signature-store`, `status`, `saved-signatures`, `smooth-ink`, `pdf-pass`, `image-ink` |
| `stage/` | Read view, Pages grid, arrange, operations | 10,590 | 1,285 | M | `arrange-actions`, `arrange-data`, `operation-plans`, `section-operations`, `stage-bleed`, `use-canvas-zoom`, grid `cells.ts`; replace views |
| `state/` | Core stores and guard | 3,691 | 0 | L | All except UI-only fields of `ui-store` |
| `styles/` | Tokens, generated materials, fonts, motion CSS, contrast tests | 2,135 | 2,389 | P | `apca.ts`, `css-scale`/coverage test ideas; tokens replaced |
| `text-edit/` | Run and paragraph editors | 7,691 | 601 | M | `text-edit-store`, `model`, `paragraph-model`, `runs`, `actions`, `entry`; rebuild editors |
| `textview/` | Reflowable text view of a PDF, reading prefs | 2,248 | 461 | M | `reading-prefs`, text model; rebuild view |
| `tools/` | Compress and file-delivery client calls | 779 | 86 | L | `compress-client`, `compress-math`, `deliver-file`, `engine-access` |
| `ui/` | Component kit over Base UI, toasts, sheets, colour picker, icons | 12,737 | 6,227 | P | `colour-math`, `slider-math`, `toast-store`, `sheet-store`; the kit itself is replaced |
| `viewer/` | Text/link/search layers, read controller, zoom, jump, find map | 5,440 | 344 | M | `geometry`, `text-model`, `search`, `read-controller`, `zoom-controller`, `navigation`, `jump`, `hit-order`, `tool-store` |

(`app.tsx` 71 and `main.tsx` 71 lines are the roots. Totals: 182.6k TS/TSX, 30.1k CSS, 519 unit test files repo-wide, 111 e2e specs.)

---

## 6. Build, test and CI

### 6.1 Vite (`apps/web/vite.config.ts`, Vite 8, Rolldown)

- `base` from `VITE_BASE_PATH` (default `/`; deploy sets `/recto/`). Every path-dependent setting derives from it.
- Plugins: `@vitejs/plugin-react` with the **React Compiler** (`babel-plugin-react-compiler` through `@rolldown/plugin-babel`
  `reactCompilerPreset`), Paraglide Vite plugin, `VitePWA`, `ocrAssetsPlugin` and `officeAssetsPlugin` (from engine), and local
  plugins: a bundle-module report (for budgets), `recto:edition-chunks`, `sharedFontkit` (one fontkit chunk shared with workers,
  referenced as `fontkit.js?v=<commit>`).
- Aliases: `@` to `src`, `#platform` to the target adapter. `worker.format: 'es'`. Fonts and wasm are never inlined.
- Stable shared chunks (`ui-shared`, etc.) and per-edition facades exist to hold the budgets; `EMBEDPDF_ENGINES_PURE` marks
  `@embedpdf/engines` side-effect free to drop its CDN font tables and second worker.
- PWA precache ceiling 4 MB per chunk; `RECTO_RENDER_OVERRIDE=1` compiles in the test-only render override (needed by glass specs);
  `RECTO_OFFICE_REQUIRED=1` fails the build when the Office package is missing.

### 6.2 Vitest (v5): browser mode everywhere

`apps/web/vitest.config.ts` merges the Vite config; tests run in **real Chromium** (`@vitest/browser-playwright`, headless,
`colorScheme: 'dark'`), two instances: `chromium` and `chromium-touch` (the files that emulate touch over CDP are isolated in the
second so a touch emulation never leaks `pointer: fine` loss). `test/setup.ts`, `test/fine-pointer.ts` (fails files that start without
a fine pointer), `test/settled.ts` (`settled(el)` for animated entrances). A long `optimizeDeps.include` list prevents mid-run
reloads. `packages/engine/vitest.config.ts` also uses browser mode so PDFium WASM, workers and OPFS match production; OCR tests
run in Firefox/WebKit too when `ENGINE_OCR_BROWSERS=firefox,webkit`; wall-clock tests (`TIMED_TESTS`) run last on their own;
signature tests shell out to `openssl cms -verify` when available. Commands: `cd apps/web && pnpm exec vitest run --maxWorkers=1 <files>`.
`document-model` has plain `vitest run`.

### 6.3 Playwright (`apps/web/playwright.config.ts`, `@playwright/test ~1.63`)

`webServer`: `pnpm build && pnpm preview --port N` (skipped with `E2E_SKIP_BUILD=1`; port `E2E_PORT`), plus the glass `harness`
server. `fullyParallel`, CI `retries: 2, workers: 1`. Projects: `chromium`, `firefox`, `webkit` (desktop, ignore phone-only specs),
`phone` and `phone-land` (Pixel 7 emulation, touch, run `PHONE_SPECS` and compact specs), `tablet` (Galaxy Tab S4 touch, full edition
specs), `ipad` (iPad Pro 11, Office spec only), `chromium-nogpu` (rendered glass pixels without GPU, `@pixels` specs). 111 specs under
`apps/web/e2e/` (plus `surfaces.visual.spec.ts` snapshots, `e2e/support/`, `helpers.ts`). Only Chromium is installed in local sandboxes.

### 6.4 GitHub workflows (`.github/workflows`)

- **`ci.yml`** (push to `develop`/`main`, all PRs; cancel-in-progress). Jobs, all `ubuntu-24.04`, Playwright container image
  `mcr.microsoft.com/playwright:v1.63.0-noble`:
  - `verify` (timeout 20 min): install, `format:check`, `lint`, `typecheck`, `pnpm test` (all unit and browser-mode tests), annotation
    cross-viewer matrix (PDFium vs pdf.js), "committed sample current" check, OCR lock check, restore/fetch Office package, **build** (with
    `RECTO_RENDER_OVERRIDE=1`), compact-session JS record, bundle budgets, upload `web-dist` and `office-package` artifacts.
  - `ocr-engines` (timeout 20 min): OCR tests on Firefox and WebKit (matrix).
  - `e2e` (needs verify; timeout 25 min each): matrix chromium/firefox/webkit x 3 shards, plus `chromium-nogpu`, `phone`, `phone-land`,
    `tablet` single shards = 13 jobs; uploads timings and reports. Comments note shard 1 of Chromium at 19 min (glass pixel spec alone 6.7 min).
  - `e2e-office` (timeout 25): Office conversion on desktop projects and iPad.
  - `burn-in-unit` (30 min) and `burn-in-e2e` (35 min): re-run only changed tests 5x and 3x.
  - `docs` (10 min): copy check, decisions index, `lychee` link check of docs and research snapshots.
- **`deploy.yml`** (push to `main`, manual dispatch; concurrency group `pages`): `build` (15 min; builds with
  `VITE_BASE_PATH=/<repo>/` or `/` when repo variable `CUSTOM_DOMAIN` is set, `RECTO_OFFICE_REQUIRED=1`), `media` (30 min: records
  README/about video with Playwright+ffmpeg), `pages` (assembles the Pages artifact, carrying over previously published media), `deploy` to
  **GitHub Pages**, live at `https://erendenizk.github.io/recto/`. Note: deploys run from `main` (the owner's manual release step), while
  day-to-day work lands on `develop`.
- **`release.yml`**: versioning, dist zip, media zip, tag and GitHub Release with checksums. **`qpdf-wasm.yml`**: rebuilds qpdf.wasm from
  pinned upstream with Emscripten 6.0.10 and fails if it differs from the committed `packages/engine/qpdf/dist` (also weekly cron).

Observed cost: a full CI cycle in a busy queue is **about 40 minutes** (`docs/process/lessons.md` L15), dominated by 13 e2e jobs on
three engines and the 79 MB Office package handling. Do not run build/typecheck/lint concurrently with vitest locally (Paraglide
regenerates files); use `tools/dev/heavy.sh` for builds and e2e.

### 6.5 Budgets and link checks

`tools/qa/bundle-budget.json` gates (bytes): `firstPaint` 120 KB, `editor` 900 KB, `compact` 320 KB, `compactSession` 640 KB,
`engineClient` 120 KB, `intentBar` 20 KB, `intentPreview` 10 KB, `pdfiumWorker` 1.6 MB, `precache` 14 MB; plus a 1% growth cap over the stored
`baseline` per wave, and every chunk must be precached. Baseline now: firstPaint 74 KB, editor 825 KB, compact 286 KB, compactSession
419 KB, pdfiumWorker 1.55 MB, precache 13.1 MB. `lychee.toml` (lychee 0.24: retries, 30 s timeout, accepts 403/429, excludes localhost and
the CI-absent `dist/media`) is used by the `docs` job.

### 6.6 What a contributor runs

```
CI=true pnpm install --frozen-lockfile --offline   # fresh worktree (never symlink node_modules)
pnpm dev                                           # vite
pnpm format:check && pnpm lint && pnpm typecheck   # root
cd apps/web && pnpm exec vitest run --maxWorkers=1 <files>
tools/dev/heavy.sh pnpm build
RECTO_RENDER_OVERRIDE=1 tools/dev/heavy.sh pnpm build; E2E_SKIP_BUILD=1 E2E_PORT=<p> pnpm exec playwright test <spec> --project=chromium --workers=1
pnpm --filter @pdf-editor/web i18n                 # regenerate paraglide
pnpm --filter @pdf-editor/web materials            # regenerate materials.css
pnpm icons / icons:check
```

Project rules to know: Conventional Commits (header at most 100 chars, lower-case subject; scopes engine, model, ui, light-table, viewer,
export, docs, build, ci, deps, fixtures), no AI model names in code/docs, user strings in both `en.json` and `tr.json`. These are the old
project's rules; the redesign may relax them (new dependencies are now allowed).

---

## 7. Dependencies (every one)

**Root (dev):** `@biomejs/biome` (formatter), `@changesets/cli` (versioning), `@commitlint/{cli,config-conventional}` (commit
rules), `@eslint/js`, `eslint`, `eslint-plugin-jsx-a11y`, `eslint-plugin-react-hooks`, `typescript-eslint`, `globals` (lint),
`@playwright/test` (e2e), `@vitest/browser-playwright` + `vitest` (unit/browser tests), `lefthook` (git hooks), `typescript` 6, `vite` 8,
`@types/node`.

**`apps/web` runtime:**
- `react`, `react-dom` 19.3: UI (with the React Compiler).
- `zustand` 5: all state.
- `@base-ui/react` 1.8: headless primitives (alert-dialog, avatar, button, checkbox, context-menu, dialog, drawer, menu, number-field,
  popover, progress, radio, scroll-area, select, slider, switch, tabs, tooltip) wrapped by `src/ui/`.
- `@tanstack/react-virtual`: virtualised page lists/thumbnails.
- `@atlaskit/pragmatic-drag-and-drop` (+ `-auto-scroll`, `-hitbox`): page, tab and outline drag and drop.
- `workbox-window`: service-worker lifecycle in the page.
- `@embedpdf/pdfium` 2.15.1: wasm URL imported by the app (engine uses the rest).
- `@pdf-editor/document-model`, `@pdf-editor/engine` (workspace).

**`apps/web` dev:** `@vitejs/plugin-react`, `@rolldown/plugin-babel`, `@babel/core`, `babel-plugin-react-compiler`, `vite-plugin-pwa`,
`@inlang/paraglide-js`, `@inlang/plugin-message-format`, `@testing-library/{react,dom,jest-dom}`, `axe-core` (a11y tests), `@cantoo/pdf-lib`
(tests), `@types/react`, `@types/react-dom`.

**`packages/engine`:** see 2.5 (`@cantoo/fontkit`, `@cantoo/pdf-lib`, `@embedpdf/{engines,models,pdfium}`, `asn1js`, `comlink`, `diff`, `fflate`,
`linebreak`, `pixelmatch`, `pkijs`, `tesseract.js`, `tesseract.js-core`; dev `pdfjs-dist`). **`packages/document-model`:** none.

**Tool workspaces:** Phosphor icons (`tools/icons`), `pdfjs-dist` (`tools/qa`), ffmpeg (system, `tools/media`), Python + fonttools (`tools/fonts`),
openssl (system, signature tests), lychee (CI only), Emscripten (qpdf build, CI only).

Heavy non-npm assets: Office conversion package (~79 MB, fetched, sha512-checked, patched, gzipped; `packages/engine/office/office.lock.json`),
OCR language packs (`packages/engine/ocr/lang`, locked), qpdf.wasm (committed), Inter Recto / Noto Serif / JetBrains Mono subsets.

---

## 8. Risks for a port

1. **Logic tangled into presentation.** Many feature folders mix a store with its views, and views import stores directly (about
   200 files import `useWorkspaceStore`). Components such as `annotations/AnnotationLayer.tsx`, `forms/FormLayer.tsx`,
   `text-edit/TextEditor.tsx` / `ParagraphEditor.tsx`, `stage/ReadView.tsx` and `stage/page-overlays.tsx` hold interaction logic
   (hit testing, pointer streams, drafts, focus return) alongside markup; extracting them is real work. `shell/compact/mark/bridge.ts`
   shows the pattern the phone edition used to reuse annotation logic.
2. **Global singletons.** `getEngineService()`, `useWorkspaceStore`, `commandRegistry`, `useUiStore`, the toast and sheet stores, the signature
   and OCR workers, the module-level "applied edits" map in `annotations/edit-runner.ts`, and the save-handle maps in `files/save.ts` are
   process-wide; tests reset them through `test/store-harness.ts`. Two apps in one page would share them.
3. **Change guard and `act`s.** Every command must declare an `Act` (`registry.test.ts` fails otherwise) and consults `state/guard.ts` and the lock
   store; a new shell must route all mutations through `commandRegistry`/`applyOperation` or it will bypass locks, history labels and read-only
   rules.
4. **Engine edit/undo coupling.** Workspace history is snapshots, but the PDFium document has one live state. `annotations/edit-runner.ts` replays
   differences, and text edits require reopening from original bytes (`EngineService.reopenSource`). Do not apply engine edits except through
   `applyEngineEdit` + the runner's serial queue. Export refuses if the engine's applied edits differ from the history's.
5. **Source lifetimes and memory.** Sources stay open in PDFium while any history entry references them; blobs likewise. Bytes are transferred to the
   worker, so the service keeps a Blob copy. `park`/`reopenSource` exist for memory. Anything that opens sources outside `useWorkspaceStore`
   (work-in-progress sources) needs a protection lease (`withLease`).
6. **Build wiring is load-bearing.** The edition-chunk facade rule, `sharedFontkit`, `EMBEDPDF_ENGINES_PURE`, the Paraglide plugin, the Office
   and OCR asset plugins, the PWA config, and the CSP in `index.html` are all needed for a new app to run. Copy them or reuse the config.
   `index.html` CSP forbids third-party scripts/fonts/connections and `data:` fonts; a new design system loading fonts or analytics from a CDN
   breaks it (and the privacy promise, which `privacy/external-requests` tests).
7. **Generated and checked files.** `src/i18n/paraglide/` and `styles/materials.css` and `ui/icons.generated.tsx` are generated; CI fails when
   they drift. A new design system should drop the materials generator and token registry tests, or keep them deliberately.
8. **Heavy tests and CI.** The unit suite is browser-mode and large (519 files; about 83k test lines in the web app); e2e is 111 specs over three
   engines; many tests assert old design facts (token names, materials, motion, focus rings, `css-scale`, `focus-scan`, text contrast, glass pixels,
   `surfaces.visual` snapshots). A new shell will need its own test selection; the repo-gate skills (`repo-gates`) check the old tokens.
9. **Surprises.** (a) Dark only, no light theme. (b) The phone edition is a separate shell, chosen once per device (not responsive), so there are two
   shells to replace. (c) No CDN and no cross-origin isolation: the PDFium build is single threaded, and the Office converter needs isolation via a
   service-worker header trick (`pwa/office-worker.ts`), so it does not work until the SW controls the page. (d) Save always re-assembles the file
   (no incremental or byte-preserving save), by design for redaction safety. (e) Editing text needs honest "fell back / blocked" outcomes
   (`TextEditHonesty`); the UI must show them. (f) Commands titles are translated and re-registered on locale change (`registerAppCommands` runs
   in a layout effect keyed by locale). (g) Large message catalogs (EN 5.4k lines) tie copy to the old product voice; `tools/copy-check` enforces banned
   phrases. (h) `docs/process/decisions.md` has 478 decisions, many describing old UI; only the technical ones should survive. (i) Local dev machines
   have only Chromium; WebKit and Firefox differ for OPFS, WebGL, relaxed SIMD (OCR), and file handles.
10. **Recommended seam for the new app.** Build `apps/<new>` depending on `@pdf-editor/engine`, `@pdf-editor/document-model`, and a copy (or a
    shared extraction) of `apps/web/src/{engine,state,files,export,session,commands,viewer,annotations,text-edit,forms,redaction,crop,ocr,batch,
    compare,signatures,outline,history,i18n,pwa,jobs,platform}` logic with views removed; keep the workers, wasm and CSP wiring identical; replace
    `shell/`, `ui/`, `home/`, `styles/`, `glass-gpu/`, `motion/`, `brand/` wholesale.
