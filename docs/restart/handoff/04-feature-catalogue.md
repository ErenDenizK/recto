# 04. Feature catalogue

Chapter of the handoff for the redesign restart. It lists what Recto does today, from the user's point of view, so the new lead can pick a port order and the owner can pick what to drop. Paths are under `apps/web/src/` unless they start with `packages/` or `docs/`. Engine paths are under `packages/engine/src/`.

How to read it:

- **Maturity** is a guess from the unit tests (about 400 `*.test.ts(x)` files in `apps/web/src`, 45 engine tests in `packages/engine/test`) and the 111 Playwright specs in `apps/web/e2e/` (counts below are `test(` calls per spec). "Solid" means shipped, covered by an e2e spec and unit tests. "Partial" means shipped with known gaps or thin e2e. "Experimental" means behind a Labs flag (`labs/flags.ts`) or without an e2e spec.
- **Port weight** is the work to rebuild the UI and its glue against the new shell, not the engine: S (about a day), M (a few days), L (a week or more, or many surfaces).
- The engine (`packages/engine`, PDFium plus pdf-lib plus qpdf in workers) and the document model (`packages/document-model`) are assumed to stay. The "Engine" line names what each feature calls. The three main interfaces are in `packages/engine/src/types.ts`: `PdfRenderer` (open, render, text, search), `PdfEditor` (annotations, form fields, redaction, save), `PdfAssembler` (assemble, inspect, post-pass), `PdfPlumber` (qpdf), plus `PdfTextEditor`, `PdfParagraphEditor`, `PdfImageEditor`, `PdfRedactor`, `PdfOcrLayer`. The app reaches the engine only through `@pdf-editor/engine/client` (worker proxies) and lazy `await import()` of the barrel; the gate is `tools/qa/bundle-budget.ts`.
- Cross-cutting rules the port must keep (they shape many features): the **change guard** (`state/guard.ts`, ADR-0030: every act asks `canChange`, a locked or signed document refuses), **one history step per act** (`history/`, ADR-0032), **Lock** per document (`state/lock-store.ts`, reasons user, signed, restricted, default), and **commands as the single source** of every act (`commands/registry.ts`: title, shortcut, availability and reason). Specs live in `docs/specs/`, decisions in `docs/process/decisions.md`.

The app has two editions chosen at load by `shell/frame/edition.ts` and `size-class.ts`: the **full** edition (desktop and tablet, `shell/AppShell.tsx`) and the **compact** edition (phone, `shell/compact/CompactApp.tsx`, its own chunk, ADR-0033 and ADR-0034). Section 15 covers the phone.

---

## 1. Home and library

What the user can do: see where they left off, open or combine files, start a scan or a signature, reopen recent documents as cover cards, search them, and try the sample PDF. First visit shows a heading, the Open / Combine / Sign row and a sample cover.

- Entry: the "0" key, the Library button in the top strip (`shell/frame/LibraryButton.tsx`), closing the last tab. The place is `destination === 'home'`; `home/LibraryView.tsx` renders only `home/Desk.tsx`.
- Parts: Continue hero (`ContinueCard`, `DeskContinue`), action panel (`DeskPanel`: Open, Combine, Sign, Scan, All commands), Open shelf (open documents as live covers), Recent shelf (`RecentShelf`, covers stored as images by `home/covers.ts`), selection bar for multi-select (`SelectionBar`), home search (`HomeSearch`, flag `?home=search`, status "soon"), drag overlay (`DropOverlay`), the WebGL aura and beam behind (`Aura`, `Beam`).
- Recents are kept in IndexedDB (`files/recents.ts`), with file handles where the browser gives them; "Clear recents" lives in Settings and the privacy popover.
- Folders: `home/`, `files/recents.ts`, `sample/`.
- Engine: none on first paint (covers are stored images); live pages of open documents use `PdfRenderer.renderPage`.
- Maturity: solid (`library.spec` 12, `desk.spec` 3, `sample.spec` 9, `open-light.spec` 4).
- Port weight: L. It is the most composed screen (desk, shelves, covers, morph from card to reader in `home/library-morph.ts` and `open-motion.ts`). A plain list of recents and an Open button is S.

## 2. Open and import

What the user can do: open PDFs by picker, drag and drop (including folders), Open With from the OS, or paste a link-less file launch; turn images, text, Markdown and Office files into PDFs; scan paper with the camera; open the sample.

| Input | How | Where |
| --- | --- | --- |
| PDF | picker (Mod+O), drop, folder drop, installed-app "Open with" | `files/open-files.ts`, `files/file-filters.ts`, `files/launch-queue.ts` |
| Encrypted PDF | password sheet (full) or sheet (phone) | `shell/PasswordDialog.tsx`, `document/PasswordSheet.tsx`, `shell/compact/CompactPassword.tsx`, `state/password-store.ts` |
| Images (PNG, JPEG, WebP) | open as pages, or Images to PDF | `files/images.ts`, `pages-sheets/InsertImagesSheet.tsx`, command `file.imagesToPdf` |
| Text `.txt` | Text to PDF, opens as a new unsaved document | `convert/convert-commands.ts`, `files/text-files.ts`, engine `text-to-pdf/` |
| Markdown `.md` | Markdown to PDF (built-in parser: headings, lists, emphasis, code, links) | same, engine `text-to-pdf/markdown-parse.ts` |
| Word, Excel, PowerPoint (`.docx .xlsx .pptx`) | on-device conversion, flag `?office=1` (status prototype), needs a downloadable package | `office/` (intake, converter, isolation, package-store), `OfficeSheet.tsx`, engine `office/data-rewrite.ts`, ADR-0035 |
| Camera scan | Scan sheet, edge detection in a worker, corner editor, filters, one new document | `scan/`, flag `?scan=1` (prototype), `shell/compact/scan/` for the phone |
| Sample PDF | `file.sample`, Home hero | `sample/`, `home/use-sample-available.ts` |
| Damaged PDF | opens with a repair notice; "Save repaired copy" through qpdf | `tools/repair.ts`, `document/Diagnostics.tsx`, `packages/engine/src/structure/` |

- Entry points: Mod+O, Home Open, title menu File section (`shell/frame/TitleMenuItems.ts`), dock Tools menu, command palette, drop anywhere.
- Files opened from a PDF handle can be saved in place (section 14).
- Engine: `PdfRenderer.open`, `PdfAssembler.inspect` (`inspectSource`), `PdfPlumber` for repair, `convert`/`text-to-pdf` for conversions, `rasterize/` and `images/` helpers (JPEG orientation in `images/jpeg-orientation.ts`).
- Maturity: PDF open, images, text solid (`smoke`, `open-with`, `images-to-pdf`, `text-to-pdf` 6, `repair`, `error-states` 8, `navigator-safety`). Office: experimental (`office.spec` 1, flag off by default, roadmap item with phase-2 plan). Scan: experimental (`scan.spec` 3, `compact-scan` 5, flag off).
- Port weight: S for open and drop and password; M for image/text/Markdown; L for Office (package download, isolation, worker); M for scan.

## 3. Reading

What the user can do: scroll a continuous page view, zoom (pinch, Mod+wheel, buttons, fit width, fit page, actual size), jump to pages, follow links, use the outline, select and copy text, search, and read in a focus mode.

- Entry: Read mode is key "1"; page pill in the strip (`shell/frame/PagePill.tsx`, with `PagePillMenu`); dock; keyboard (section 17).
- Folders: `viewer/` (read-controller, zoom-controller, search, links, text layer), `stage/ReadView.tsx`, `pages/` (tiled page canvas), `shell/Stage.tsx`, `shell/frame/PagePill*.tsx`, `stage/PageScrubber.tsx`.
- Features:
  - **Zoom**: `viewer/zoom-controller.ts` (smart zoom at 2.5x, momentum), commands `zoom.in/out/fit/fitPage/actual`, canvas pinch (`stage/use-canvas-zoom.ts`, `canvas-zoom.spec` 5).
  - **Page navigation**: Mod+G go to page (page labels honoured), `[` `]`, PageUp/Down, Space, Home/End, page scrubber, jump landing with prefetch (`viewer/jump*.ts`).
  - **Links**: internal and external link layer (`viewer/LinkLayer.tsx`); named destinations resolved in the engine (`pdflib/named-destinations.ts`).
  - **Outline (bookmarks)**: Contents section (`shell/OutlinePanel.tsx`, `outline/`), with edit (add bookmark at the current view, rename, move, indent, delete, remove dead links) and "Outline from headings" (`outline/headings-outline.ts`). `outline.spec`, `outline-from-headings.spec`, `outline-i18n.spec`.
  - **Text selection and copy**: `viewer/TextLayer.tsx`, `ReadSelectionBar.tsx` (selection bar: highlight, underline, strikeout, redact, copy).
  - **Search**: Mod+F (`FindEntry` in the strip, `shell/sidebar/FindSection.tsx` with result thumbnails and snippets), F3/Shift+F3, match ticks on the scroll bar (`viewer/search-ticks.ts`), highlight layer, and Replace popover for edit text (`shell/frame/ReplacePopover.tsx`). The "find map" hover card on ticks is behind `?findmap=1` (`find-map.spec` 4).
  - **Focus mode**: F hides chrome; Esc leaves (`shell/frame/focus-mode.ts`).
  - **See original**: toggle that hides markup, with a "Markup hidden" pill (`shell/frame/see-original.ts`, `OriginalPill.tsx`).
  - **Dim pages** setting for dark mode, background glow (Settings).
  - **Margin map** (marks of the document drawn along the scroll bar) behind `?margin=1`; **page strip** (thumbnail strip) behind `?strip=1` (`shell/frame/margin/`, `strip/`).
  - **Text view (reflowed reading)**: phone only today, Labs `textview` (`textview/`).
- Engine: `PdfRenderer.renderPage` (tiled above 16 MP), `getPageText`, `search`; `PdfAssembler.inspect` for labels, outline facts and encryption facts.
- Maturity: solid (`viewer` 12, `smoke`, `canvas-zoom`, `outline` family, `find-marks`, `sidebar` 6, `modes` 8). Margin map, page strip and find map: experimental.
- Port weight: L for the reading core (virtualised tiled canvas, zoom physics, text layer, search ticks); S each for links, outline view, focus mode.

## 4. Pages (organise)

What the user can do: see all pages as a grid, select (click, shift, marquee), drag to reorder, between documents too; rotate, delete, duplicate, extract, cut/copy/paste pages; insert blank pages, images or pages from another file; merge, split, interleave, reverse; crop; resize page size; rename documents and sections.

- Entry: Arrange mode, key "3" (`mode.arrange`); pages from the sidebar (`shell/sidebar/PagesSection.tsx`, thumbnail menu); right-click on a page (`stage/PageContextMenu.tsx`); the Pages bar (`stage/grid/PagesBar.tsx`); title menu Pages section; Home Combine.
- Folders: `stage/` (ArrangeView, grid cells, commands, section operations), `stage/grid/` (motion, drag, pinch), `dnd/` (geometry, hit test, drag store), `pages-sheets/` (Combine, Extract, InsertImages, Interleave, Split), `crop/`, `stage/ResizeDialog.tsx`, `shell/frame/DocumentTabs.tsx` (multi-document tabs, reorder, overflow, tab drop).
- Operations and sheets:
  - Grid with sections per open document ("All open" or "This document"), adjustable thumbnail size (`arrange.larger/smaller/showAll`), keyboard model (arrows, Space, Alt+Arrows, Alt+Shift+Arrows to row start or end, start, end).
  - Rotate left/right (Shift+R, Shift+Alt+R), delete, duplicate (Mod+D), select all (Mod+A), cut, copy, paste, paste as copy, extract (Mod+Shift+E), copy to new document, reverse selection, insert blank, insert from file.
  - **Merge**: drag pages between sections, "Merge all open documents" (`documents.mergeAll`) with reorderable list, merge into another document (`CombineSheet`).
  - **Split**: every N, typed ranges, by top-level bookmarks, before selected pages (`SplitSheet`, `split-preview.ts`). Only top-level bookmarks cut.
  - **Interleave**: odd/even, duplex scans (`InterleaveSheet`).
  - **Crop**: margins, presets, draggable preview, optional "remove content outside crop" via the redaction pipeline (`crop/`; `crop.spec` 2).
  - **Resize page size**: scale, fit, canvas, nine anchors, annotations, widgets and link/outline destinations transformed (`stage/ResizeDialog.tsx`, `resize.spec` 2; engine `pdflib/page-resize.ts`).
  - Rename document or section (F2).
- Engine: virtual document model (`packages/document-model`, ADR-0005), `PdfAssembler.assemble` with the reconciliation of outline, links, page labels and AcroForm (`pdflib/pdflib-assembler.ts`), `pdflib/page-resize.ts`, `export-plan.ts`.
- Maturity: solid (`pages-grid` 14, `pages-export` 7, `page-strip`, `sheets` 14, `tab-strip`, `crop`, `resize`, `close-undo`, engine `merge-golden`, `reconciliation`). Phone has a reduced version (section 15).
- Port weight: L overall. The grid with drag, marquee, make-way animation, and cross-document drop is the heaviest single surface (`stage/grid/`, `dnd/`). Tabs M. Each sheet S to M. Crop M. Resize M.

## 5. Markup

What the user can do: draw, highlight, add shapes, text boxes, notes, images, stamps and signatures, erase, lasso-select and transform; keep pen presets; edit properties of a selection; delete.

- Entry: Edit mode, key "2" or "M" (`mode.edit`); the Markup palette in the dock (`markup/MarkupPalette.tsx`, `MoreTools.tsx`, `InkStrip.tsx`, `PenWell.tsx`); tool keys V select, P pen, H highlighter, Shift+E eraser, Q lasso, R rectangle, O ellipse, L line, A arrow, T text box, N note, I image, Shift+I stamp, G signature, E edit text, X redact; U underline and S strikeout act on a text selection.
- Folders: `annotations/` (store, geometry, ink, stamps, selection chrome, style controls, `AnnotationBar`, `AnnotationProperties`), `annotations/pen/` (ink input, presets, shape recogniser, eraser, highlighter, dry ink layer), `annotations/lasso/`, `markup/` (palette and its layout logic), `image-objects/`, `shell/CommentsPanel.tsx`, `tools/`.
- Tools:
  - **Pen**: freehand variable-width ink (ADR-0018), pen presets saved and editable (`pen/presets.ts`, `PresetEditor.tsx`, `ink-recents.ts`), hold-to-shape recogniser that turns a held stroke into a line, rectangle, ellipse or arrow (`shape-kit.ts`, `shape-hold.ts`), straighten, pen-draws-in-Edit setting for stylus (`state/input-policy-store.ts`), colour eyedropper (`eyedropper.spec`). `ink-latency.spec` guards latency.
  - **Highlighter**: one highlighter that works as a freehand multiply stroke or on a text selection (ADR-0021); also underline, strikeout, squiggly from selection (quad points).
  - **Shapes**: rectangle, ellipse, line, arrow, with colour, width, opacity, fill.
  - **Text box** (free text) and **note** (sticky note with popup), with comments panel by page and author name setting.
  - **Image**: place an image as annotation or edit existing image objects (move, resize, replace, extract; `image-objects/`).
  - **Stamps**: the standard stamp set (`STAMP_NAMES`: Approved, Experimental, NotApproved, AsIs, Expired, NotForPublicRelease, Confidential, Final, Sold, Departmental, ForComment, TopSecret, plus image stamps).
  - **Eraser**: stroke eraser with fade (`pen/eraser.ts`).
  - **Lasso**: draw around ink to select and move, resize with eight handles, rotate, split paths, recolour (`annotations/lasso/`, 49 strings).
  - **Select**: click an annotation to open the contextual bar (colour, opacity, width, font size, comment, delete) with 8 swatches plus custom colour (`ui/colour/`).
- Engine: `PdfEditor.createAnnotation / updateAnnotation / deleteAnnotation / listAnnotations`, `annotations/finalize.ts` (post-pass on save), `annotations/ink-appearance.ts`, `annotations/free-text-appearance.ts`, `annotations/stamp-appearance.ts`, `annotations/conformance.ts`, `edits/` (replayable edit payloads), `image-objects/editor.ts`.
- Maturity: solid (`markup` 5, `annotations` 7, `pen` 15, `ink-latency`, `edit-matrix` 10, `input-rules` 22, `bar-audit`, `eyedropper`, `image-objects` 3, engine `annotations`, `conformance`). Free text is limited to the bundled fonts (WinAnsi path plus Unicode via `free-text-unicode.test`). Lasso: partial (no dedicated e2e; unit tests only).
- Port weight: L. Ink input and rendering, the palette morph, selection chrome and style bars are several weeks. Shapes, stamps, notes each M.

## 6. Text editing

What the user can do: edit existing text in place, by word run or by paragraph; change wording, move a paragraph frame; replace across the document; see an honest note when the font cannot be matched.

- Entry: tool "E" (`tool.edit-text`), the Edit text chip in the palette, double-click text in Edit mode; phone has its own flow (section 15).
- Folders: `text-edit/` (TextEditLayer, ParagraphEditor, models, mirror-dom), `shell/frame/ReplacePopover.tsx`, engine `text-edit/`, `edits/text-edit.ts`.
- Behaviour: tier 2 (same font reused, verified by a dry-run read-back) and tier 1 (bundled subset font fallback with honesty text); paragraph reflow with line breaking (`text-edit/linebreak.ts`), paragraph move, paragraph frame and outlines under flags (`?paraframe=1`, `?paraoutlines=1`); fit options keep, shrink to 75%, overflow; Type3, vertical and invisible text refused. Undo replays edits.
- Engine: `PdfTextEditor.locateRuns / analyzeRun / analyzeParagraphs / glyphPaths / checkEditability / applyTextEdit`, `PdfParagraphEditor.analyzeParagraphLayout / applyParagraphEdit / renderParagraphPreview`, struct-tree repair, font substitution (`fonts/`).
- Maturity: solid for run editing (`text-edit` 5, `keyboard-text` 11, `edit-matrix` 10, `paragraph-edit` 3, `paragraph-mirror` 8, `paragraph-move` 5, `fonts` 3; engine `edit-matrix.test`, `corpus-goldens`, `robustness`). Paragraph frame and outlines: experimental.
- Port weight: L. Needs the overlay editor, caret and selection mirroring (`mirror-dom.ts`), and careful failure messaging.

## 7. Forms

What the user can do: fill AcroForm fields (text, checkbox, radio, dropdown, list, signature field), tab through them, highlight fields, clear, flatten on export; autofill from a saved "My info" profile; create new fields (seven kinds), edit their properties and tab order.

- Entry: Edit mode, the Fill and Sign bar (`markup/FillSignBar.tsx`); Review sidebar "Fields" filter; Forms panel (`shell/FormsPanel.tsx`); `forms.design` (Design form) command; `forms.highlight`, `forms.clear`. Phone: forms editing on the page (`compact-forms.spec` 3).
- Folders: `forms/` (FormLayer, FieldEditors, navigation, form-store), `forms/create/` (CreatedFieldLayer, FieldProperties, field-model), `forms/my-info/` (profile store, plan-fill, optional lock), `shell/FormsPanel.tsx`.
- My info (PRD-37): one local profile (14 text fields plus national ID number with checksum), stored in IndexedDB, optionally sealed with a lock; never in snapshots, recents or export metadata.
- Engine: `PdfEditor.listFormFields / setFormFieldValue`, `pdfium/form-finalize.ts`, `pdflib/created-fields.ts` and `created-field-kinds.ts` (adds fields at export), flatten pass in pdf-lib. XFA is detected and warned about.
- Maturity: fill solid (`forms` 5, `form-autofill`, `fill-sign-bar` 5, engine `forms.test`). Create fields: partial (no dedicated e2e; engine `created-fields.test`; `/Tabs` not written, push buttons have no actions).
- Port weight: M for fill; M for create; S for My info.

## 8. Signatures

What the user can do: draw, type or upload a signature, save several, place and move one on a page; sign with a certificate (.p12/.pfx) to add a cryptographic signature; see the status of signatures already in a file.

- Entry: tool "G", the Sign group in the palette (`markup/SignGroup.tsx`), Home Sign, `file.signPdf`, `document.sign` (certificate), `document.signatures` (list), Settings "Saved signatures".
- Folders: `signatures/` (NewSignatureSheet, SignaturesSheet, CertificateSheet, SignaturePlate, SignatureBadge, saved-signatures store in IndexedDB, signing, status), `shell/compact/mark/sign.tsx`.
- Behaviour: visual signature (ink, typed, image) is an annotation and clearly labelled as not cryptographic. Certificate signing runs in a signature worker, reads PKCS#12 (legacy 3DES refused with the re-export command), adds the signature when "Save a copy" writes the verified output; optional visible placement; optional timestamp. Signed files open locked and unlocking warns (ADR-0013, ADR-0029).
- Engine: `signatures/` (`sign.ts`, `pkcs12.ts`, `cms.ts`, `timestamp.ts`, `verify.ts`, `validate.ts`, `revisions.ts`), `createSignatureProxy`.
- Maturity: visual solid (`signatures` 4, `signatures-saved` 3, `signature-move`, `compact-sign` 4). Certificate signing and verification: partial (engine tests `signatures.test`, `signature-worker.test`, `signatures-review.test`; no e2e).
- Port weight: M for visual and saved signatures; M for certificate sheet.

## 9. Redaction

What the user can do: mark text, areas, search hits or sensitive data (e-mail, phone, IBAN, Turkish ID, card numbers, dates) for redaction, review marks one by one, and apply, which really removes the content; the file is re-checked and a receipt shown.

- Entry: tool "X" (and X on a text selection), `redaction.find`, `redaction.markMatches`, Review sidebar "Marks" (`shell/panels/RedactionsPanel.tsx`), pending-marks bar, J/K to step, Apply sheet (`redaction/ApplySheet.tsx`).
- Folders: `redaction/` (marks, patterns, text-index, review, apply, report-text), `shell/panels/`.
- Behaviour: apply runs on private scratch documents, removes text, paths and image pixels in the area, scrubs strings, annotations, structure and metadata, fills the region, runs a forensic self-check, and the export re-checks the final bytes and blocks the download on any finding. Signatures are dropped on export, with a warning.
- Engine: `PdfRedactor.applyRedactionPlan / verifyRedactedOutput`, `PdfEditor.applyRedactions`, `redaction/` (gate, forensic, scrub-*, leak channels), `edits/redaction-apply.ts`.
- Maturity: solid (`redaction` 8 e2e; engine tests `redaction.test`, `leak-channels.test`, `scrub.test`, `later-marks.test`, `pdfium-proxy-redaction.test`).
- Port weight: L (find and mark UI, review list, apply sheet and report). The engine side is the product's trust core and must not change.

## 10. Compare

What the user can do: compare two documents page by page, with matching (by index, page by page or best match), side by side with synchronised scroll, onion-skin overlay, heat map, word-level changes list, jump J/K, and export the changes list or a report.

- Entry: Compare mode, key "4" (`mode.compare`), title menu "Compare with…", `compare.run`, `compare.exportChanges`, `compare.exportReport`; Esc leaves.
- Folders: `compare/` (CompareView, ChangesPanel, layout, runner, change export), engine `analysis/` (align, comparison, text-diff, pixels, scheduler), analysis worker.
- Engine: `compareDocuments`, `createAnalysisProxy`, `pdflib/compare-report.ts`.
- Maturity: partial (`compare.spec` 1 e2e, `compare.test.tsx` and engine unit tests).
- Port weight: L. A whole separate place with its own layout, motion and panel.

## 11. Batch

What the user can do: build a recipe of steps and run it over many files, with a results report and a ZIP download; save and reuse recipes.

- Steps (`batch/step-defaults.ts`, 16 kinds): rotate, delete pages, crop, page size, page numbers, header/footer, Bates, watermark, flatten, strip metadata, set metadata, compress, security (set password), remove password, OCR, export (PDF, images, Markdown/text).
- Entry: `document.batch` command, Tools menu; the Batch sheet (`batch/BatchSheet.tsx`, `RecipeEditor.tsx`, `StepForm.tsx`). Recipes stored locally (`recipes-store.ts`, ADR-0014 recipe format in `packages/document-model`).
- Behaviour: each file is opened privately (never a tab), steps apply as model operations, output goes through the normal export pipeline with verification, failures are isolated per file, cancel supported, passwords kept in memory only (`runner.ts`).
- Engine: assembler and export pipeline, OCR recognizer (lease), compress, rasterize/convert.
- Maturity: partial (`batch.spec` 3; many unit tests; 248 strings, the biggest namespace).
- Port weight: L. Large sheet, long form UI, 16 step forms. Strong candidate to defer.

## 12. OCR

What the user can do: make scanned pages searchable by recognising text and writing an invisible text layer; pick pages, languages (English and Turkish by default, downloadable packs, import your own `.traineddata`) and quality; review low-confidence words (J/K); run on a phone via the batch or scan flow.

- Entry: `document.ocr`, `document.ocrLanguages`, Tools menu, the text-view OCR offer (`textview/ocr-offer.ts`), Review sidebar "Words to check" (`shell/review/WordsToCheck.tsx`).
- Folders: `ocr/` (OcrSheet, OcrLanguages, OcrLayer, job, run, review, store), engine `ocr/` (recognizer pool over tesseract.js, packs in OPFS, `apply.ts`, `verify.ts`, `glyphless-font.ts`).
- Engine: `PdfOcrLayer.ocrPageFacts / renderForOcr / ensureLanguages / recognize / applyOcrLayer`, `createOcrRecognizer`, `OcrPackStore`.
- Maturity: partial (`ocr.spec` 2; engine `layer.test`, `verify.test`, `sample-scan.test`, `ocr-verification.test`). Language packs download from the app's own origin (no third party).
- Port weight: M to L (sheet, language manager, review list, live word overlay).

## 13. Compress, convert and other document tools

- **Compress**: lossless pass (qpdf, object streams, dedupe), image downsample and JPEG re-encode with presets Smaller (150 dpi q75), Smallest (96 dpi q60), Print and Custom; instant estimate per preset. Now folded into Save a copy "Size"; also `document.compress` command and a batch step. Folders `tools/compress-*.ts`, `tools/export-compression.ts`, engine `compress/` and `compress.worker`. Maturity solid in engine (`compress.test`, `compress-encoding.test`), thin in UI e2e (`tools` 1, `tools-entry` 1). Weight M.
- **PDF to images** (PNG, JPEG, WebP at DPI, ZIP): `file.pdfToImages`, `document.exportImages`, `tools/rasterize.ts`, engine `rasterize/`. Weight S.
- **Export as Markdown or text** (whole, page or range, preview of first 40 lines): in Save a copy, `document.exportMarkdown`, engine `convert/`. Weight S.
- **Page furniture**: page numbers, header and footer with templates, Bates numbering, watermark (text or image, opacity, tiling), live preview on the pages, one history step, each removable. `furniture/`, `furniture.spec` 2, engine `pdflib/overlay-*.ts`, embedded fonts. Weight M.
- **Document info and metadata**: facts, edit title, author, language, custom keys, view security info, strip metadata checklist (Info, XMP, attachments, scripts), diagnostics. `document/`, `document.info`, `document.stripMetadata`. `document-tools.spec` 3. Weight M.
- **Passwords and permissions**: set user and owner password (AES-256) with strength meter, remove password. `document/PasswordSheet.tsx`, `document.setPassword`, `document.removePassword`. Weight S.
- **Save repaired copy** through qpdf. Weight S.
- Engine for all: `PdfAssembler.assemble`, `pdflib/*`, `PdfPlumber.process` (qpdf), `compress/`.

## 14. Export, save and print

What the user can do: Save in place where the browser allows it; Save a copy (PDF, images or text; size, security, metadata, flatten, name); share on touch devices; print; revert; see a receipt of what was written and what was verified.

- Entry: Mod+S (`file.save`, Save button in the strip, `shell/frame/SaveButton.tsx`), Mod+Shift+S (`file.export`: Save a copy), Mod+P (`file.print`), `file.revert`; the "Replace report.pdf?" popover on first save over a file.
- Folders: `files/` (save, revert, save-commands), `export/` (SaveCopySheet, run, deliver, receipt, summary, print), `tools/deliver-file.ts`.
- Behaviour: in place (File System Access, with permission prompt, Chromium), picker, download or share (Web Share where files can be shared), pre-assembly of the copy; verification pass before delivery (annotation conformance, redaction re-check, reconciliation); engine warnings in a summary and a Save receipt (flag `?receipt`, status soon); print through a hidden frame or the browser (`export/print-method.ts`); optional flatten annotations and include comments.
- Engine: `PdfEditor.save`, `PdfAssembler.assemble`, `PdfVerifier.verify`, `PdfRedactor.computeSaveReceipt`, `planExport`.
- Maturity: solid (`save` 4, `save-copy` 13, `pages-export` 7, `print` 2; engine `reconciliation`, `save-receipt`, `conformance`).
- Port weight: L. Save semantics (in place vs copy, locked, unchanged) are subtle; the sheet itself is M.

## 15. Session, recovery and autosave

What the user can do: close the tab or crash and come back to the same documents with changes, undo history and position; see "Kept on this device"; clear what is kept; open several documents in tabs; undo and redo without a limit that the user sees; scrub history.

- Entry: automatic at launch; Settings "Kept documents" (`session/KeptOnDevice.tsx`); privacy popover; history scrubber (long press or right-click on undo, `edit.history`, `history/HistoryScrubber.tsx`, list on fine pointers, slider on touch).
- Folders: `session/` (snapshot, restore, retention, OPFS writer worker, web lock per tab), `history/`, `state/saved-store.ts`, `state/workspace-store.ts`, `jobs/` (background jobs and their toasts, `jobs.spec` 14).
- Behaviour: snapshots in the origin-private file system, one session per tab via Web Locks, orphaned sessions become "kept" records; private windows say "Changes are not kept in this window" and `beforeunload` asks instead; phone restores only the active document. Update toast "Update ready · Reload · Later" keeps session state across reload (`pwa/update-toast.ts`).
- Engine: replayable edit log (`edits/replayEngineEdits`), the document model's history.
- Maturity: solid (`session` 6, `history` 4, `boot-reload` 4, `close-undo`, `startup` 3, `toasts` 5).
- Port weight: M (mostly headless; the UI is the restore toast, kept list and scrubber).

## 16. Settings

One sheet (`settings/SettingsSheet.tsx`, Mod+,), applied at once, no Save button, with a search index (`settings/search-index.ts`).

- **Appearance**: Glass material Clear, Tinted, Solid (forced Solid under reduced transparency); Reduce motion System or On; Background glow; Dim pages. Theme follows the system (`public/theme.js`); there is no manual light/dark switch (the aura and tokens are tied to scheme).
- **Language**: English, Turkish, or follow the browser; applied without reload (`i18n/`, Paraglide, 3,431 keys each, parity checked).
- **Pen and touch**: pen draws in Edit.
- **Documents and storage**: Kept documents, Recents with Clear, Name on comments, Show tips again, Office package row (remove).
- **More pages**: Saved signatures, Privacy, Keyboard shortcuts, About (maker credit, build info).
- **Labs** (revealed by tapping the version five times; `labs/`): 15 flags: margin, strip, palette (row, groups, labels), labels, receipt, office, open-page, home-search, top (phone), drawer (phone), textpre, scan, paragraph-frame, paragraph-outlines, text-view. These are the experimental features to triage first.
- Materials: `styles/materials.css` (generated), `ui/Surface.tsx`, `glass-gpu/` (WebGL2 renderer on main pieces, `glass-*.spec`, `materials.spec` 5).
- Maturity: solid (`settings` 5, `materials` 5, `dim-pages`, `motion` 14). Port weight: M (the sheet is simple; glass and motion are the cost).

## 17. Command palette and keyboard

- **Palette**: Mod+K (`shell/CommandPalette.tsx`, `commands/`), fuzzy search over every registered command with keywords (EN and TR), intent rows ("Niyet": natural phrases map to commands, `commands/intent/`, `shell/palette/IntentRows.tsx`, `palette-intents.spec` 9), scoped to the document, open documents list, and the shortcut overlay opened with `?` (`shell/ShortcutOverlay.tsx`, grouped by `commands/keymap.ts`). About 140 registered command ids (see `grep "id: '" ` over `commands/`, `stage/`, `document/`, `furniture/`, `tools/`, `settings/`).
- **Key map** (`commands/keymap.ts`; bindings are in each command's `shortcut`; Mod is Cmd or Ctrl; groups as the overlay shows them):
  - Places: 0 Library, 1 Read, 2 or M Edit, 3 Arrange, 4 Compare.
  - Tools: V select, P pen, H highlighter, Shift+E eraser, Q lasso, R rectangle, O ellipse, L line, A arrow, T text box, N note, I image, Shift+I stamp, G signature, E edit text, X redact. On a text selection: H highlight, U underline, S strikeout, X redact, Mod+C copy.
  - Pages: Mod+A select all, Shift+R and Shift+Alt+R rotate, Delete or Backspace delete, Mod+D duplicate, Alt+Left/Right move, Alt+Shift+Arrows to row or document edges, Mod+X, Mod+C, Mod+V, Mod+Shift+V cut, copy, paste, paste as copy, Mod+Shift+E extract, F2 rename.
  - Files: Mod+O open, Mod+S save, Mod+Shift+S save a copy, Mod+P print, Mod+W close tab.
  - View: Mod+F find, F3 and Shift+F3, Mod+G go to page, `[` `]`, PageUp/PageDown/Space, Home, End, F focus mode, Mod+B sidebar, Mod+= Mod+- Mod+0 zoom.
  - Commands: Mod+K palette, `?` shortcuts, Mod+, settings, Esc ladder (clear selection, leave focus, leave grid, leave compare), F6 and Shift+F6 cycle regions, J and K step through Compare changes, redaction marks and OCR words.
  - History: Mod+Z undo, Mod+Shift+Z or Mod+Y redo.
  - Widget keys (focused lists): tabs and tools arrows, F2 rename, Alt+Arrows reorder, outline expand and move, Enter to open in Read.
- Rules: `commands/keymap.test.tsx` fails on an unlisted binding or a clash outside `SHARED_KEYS` (Escape, Delete, Backspace, J, K). Letter keys stand down when a text field has focus (`letter-stand-down.test.tsx`).
- Maturity: solid (`input-rules` 22, `palette-intents` 9, `palette-labels`, `intent-bar` 9, `menus`). Port weight: M (the registry and key map are headless and should be reused as is; the palette and overlay UI are S each).

## 18. Phone compact edition

What the user can do on a phone (`shell/compact/`, ADR-0033, ADR-0034, editable since EDN-7): open a PDF from the Library or Recents, read with a collapsing top bar and a bottom capsule, find, go to page, open Contents, see Document info, change Settings (reduce motion, dim pages, language, About), organise pages in the overview, mark up, fill forms, sign, edit text, scan with the camera, read as reflowed text (Labs), save a copy or share.

- Reader: `CompactReader.tsx`, `CompactPage.tsx`, `CompactTextLayer.tsx`, gestures (`gestures.ts`), chrome spring (`chrome-spring.ts`), top split or capsule (Labs `top`), find map (`compact-find-map` 2).
- Library: `CompactLibrary.tsx`, `ShelfCovers.tsx`, `ContinueCover.tsx`.
- Sheets (`CompactSheets.tsx`, `CompactMoreSheets.tsx`, lazily loaded): Contents, Go to page, Document info, Settings (About inside), note text, password.
- Overview (`overview/`, `compact-overview` 11, `compact-pages` 7): page grid with select, rotate, delete, duplicate, move, drag, add pages (files, images, blank), extract and split as files, one history step and Undo toast each.
- Editing (`mark/`, EDN-7/8): edit island in the capsule (Undo, Redo, tool chip, Done), tool drawer (tiles or list via Labs `drawer`): Pen (with presets), Highlight, Text, Sign (saved signatures, new signature), Edit text (`edit-text.tsx`), Eraser, selection bar, keyboard handling. Not on the phone: shapes, stamps, lasso, redaction, compare, batch, OCR, compress, crop, resize, furniture, certificate signing, tabs, command palette, Save in place.
- Scan: `compact/scan/` (PhoneScanSheet) behind the scan flag.
- Text view: `textview/` (reading options Aa: size, spacing, theme), Labs `textview`.
- Maturity: solid core (`compact` 25, `compact-overview` 11, `compact-capsule` 14, `compact-edit*`, `compact-ink`, `compact-sign`, `compact-forms`, `phone-smoke`). Text view and scan: experimental.
- Port weight: L for the reader and capsule; L for editing; M for overview. Decision for the redesign: one responsive shell or keep two editions.

## 19. PWA and offline

What the user can do: install the app, use it with no network after first load, open files from the OS ("Open with" for installed Chromium: PDF, Markdown, text, PNG, JPEG, WebP), and get an "Update ready" prompt instead of silent swaps.

- Folders: `pwa/` (register, service-worker lifecycle, update toast, boot reload, office worker), `vite.config.ts` (manifest, `file_handlers`), `public/`, `404.html`.
- Behaviour: prompt-style updates (`registerType: 'prompt'`), update check on window focus, wasm (PDFium, then qpdf on the full edition) prefetched into the runtime cache after first paint (skipped on save-data), session survives reload. Status shown in the privacy popover.
- Maturity: solid (`offline` 2, `boot-reload` 4, `open-with`, `startup`). Port weight: S (the logic is not UI), plus design of the update toast.

## 20. Accessibility

- A tab-order and focus system with visible focus rings only from keyboard (`shell/frame/focus-ring.ts`, `input-modality.ts`), region cycling with F6 (`shell/frame/regions.ts`), initial focus helper (`ui/initial-focus.ts`), focus rescue after unmount (`ui/use-focus-rescue.ts`).
- Live region and announcer for every act, count and selection (`shell/LiveRegion.tsx`, `announcer.ts`; 74 `announce_*` strings).
- Keyboard equivalents for pointer features: page grid arrows, lasso keys, outline move, page cut and paste, "move" menu on tabs.
- Reduced motion (system plus setting, `reducedMotion()`), reduced transparency forces Solid, dim pages, contrast tests (`text-contrast` spec and unit), colour never the only signal (A-19).
- 44 px touch targets (Q-9), roles and names audited by an axe-based spec (`a11y.spec` 30 tests, the largest e2e spec).
- Quality bar Q-1 to Q-14 in `docs/design/redesign-2026-10/`. Maturity solid; port weight is a standing cost on every surface, not a feature.

## 21. Privacy

- Nothing leaves the device: strict CSP with a `connect-src` allowlist (`privacy/csp.ts`), an external-request monitor (`privacy/external-requests.ts`), and the shield in the strip (`privacy/PrivacyShield.tsx`) showing "On this device" or a warning with a count.
- Privacy popover: observed external URLs, CSP summary, offline status, Recents with Clear, kept documents with Clear, app version.
- Private by design: saved signatures and My info only in local stores; certificate passwords in memory; batch passwords in memory; no analytics.
- Metadata and redaction tools for the user's own files (section 9, 13). Settings "Privacy" page.
- Maturity solid (`navigator-safety`, `session`, engine redaction tests). Port weight S to M (the shield and popover); the CSP and monitor must be kept.

---

## 22. Core-flow candidates for the first port

Suggested slice (the owner decides): **open, read, organise pages, markup, export**.

1. **Open**: PDF picker, drop, folder drop, password sheet, recents list, error states, sample. Skip covers, aura, morph (section 1) at first. (S to M)
2. **Read**: continuous canvas, zoom, page navigation and pill, text selection, find with highlights, outline view, links, focus mode. (L, but nothing else works without it)
3. **Organise pages**: grid with select, reorder, rotate, delete, duplicate, extract, insert, tabs with merge by drag. Defer Interleave, Split-by-bookmarks, Crop and Resize to the second wave. (L)
4. **Markup**: pen with presets, highlighter, text selection markups, shapes, text box, note, eraser, select with properties bar, comments panel, undo/redo and history. Defer lasso, stamps, image placement. (L)
5. **Export**: Save in place, Save a copy (PDF only at first), print, verification and the receipt. Add size presets (compress) and flatten in the same sheet next. (M)

Also needed under the slice because everything leans on them: the command registry and key map, change guard and Lock, history and session snapshots, i18n, settings sheet (appearance and language only), the privacy shield. Section 15 and 19 are largely headless.

Likely second wave: forms fill, signatures (visual), text editing, redaction, document info, page furniture, Save a copy images and text, phone edition.

### Niche or heavy, candidates to drop or defer

| Feature | Reason |
| --- | --- |
| Office conversion (`office/`) | Prototype behind a flag, needs a downloaded package and an isolation worker, fidelity unresolved; heavy and rare in a "PDF editor" |
| Camera scan (`scan/`, phone scan) | Flagged prototype, needs camera permission and a warp worker; overlaps with phone camera apps |
| Batch (`batch/`) | Largest string set (248), 16 step forms; power-user only, thin e2e |
| Compare (`compare/`, analysis worker) | A separate place with its own motion and panels; one e2e; valuable but not core |
| Certificate signing and verification | Niche audience, no e2e; keep the engine, defer the sheet |
| OCR | Heavy (tesseract, language packs); useful but separable; keep behind a tool |
| Paragraph frame and outlines, Text view, margin map, page strip, find map, palette variants, labels | Labs prototypes; each is a UI idea, not a capability; decide per idea during the redesign |
| Lasso | Many strings (49) and a distinct transform engine; the stroke eraser and select cover most needs |
| Page furniture (Bates, header/footer, watermark) | Tool sheets with live preview; keep Page numbers and Watermark, defer Bates |
| Form creation | Partial, no e2e, few users |
| WebGL glass (`glass-gpu/`) | A visual layer; the redesign probably replaces it; do not port without a decision |
| Text to PDF and Markdown to PDF | Cheap (S) but off-core |
| Two editions (full and compact shells) | Doubles UI work; decide early whether the new shell is responsive |

---

## 23. UX surfaces inventory

Counts are from the code as it stands; a designer should treat them as the upper bound.

**Places (full-screen modes of the stage)**: Home (desk), Read, Edit (Markup), Pages grid (Arrange), Compare (setup, running, result), Text view (phone), Phone reader, Phone overview. First visit variant of Home. That is 7 to 9 places.

**Persistent frame pieces**: top strip (title menu, tabs with overflow, Library button, page pill, Find entry, undo/redo, Save button, Lock switch, privacy shield, sidebar toggle, local status), dock band and Dock (modes, tools menu, More menu), the capsule (one morphing bottom element with dock, palette, locked and pages shapes), Markup palette with ink strip and More tools bloom, Pages bar (grid), page scrubber, scroll bar ticks, "Markup hidden" pill, crop draw banner, pending-marks bar, selection bar and contextual annotation bar, Fill and Sign bar. Roughly 20 pieces.

**Sidebar**: one panel with 3 sections: Pages (thumbnails with Contents above), Find (results with thumbnails), Review (All, Comments, Marks, Fields, Words to check). Plus Compare's Changes list in the same slot.

**Sheets and dialogs (full edition)**, about 27:
Settings (with pages Kept documents, Saved signatures, Privacy, About, Labs, Language manager), Save a copy, Save receipt, Replace-file popover, Password prompt, Set password, Document info (facts, metadata editor, security, diagnostics), Strip metadata, OCR (with Languages manager), Batch (with Recipe editor and step forms), Office conversion, Scan (camera, review, corner editor), New signature, Saved signatures list, Sign with certificate, Apply redactions, Page numbers, Header and footer, Bates, Watermark, Crop, Resize pages, Split, Extract, Combine (merge), Insert images, Interleave, Compress options (inside Save a copy), Shortcuts overlay, Command palette, History scrubber (list or slider), Comment author prompt, unlock popover, Confirm dialogs (`ui/sheet/Confirm.tsx`), toasts (update, undo, job progress, save, errors).

**Menus**, about 10: title menu (File, Pages, Protect, Add to pages, Convert, Compare, Info), Tools menu, dock More, Library more, tab menu, page context menu, arrange context menu, section menu, thumbnail menu, page pill menu, outline menu, signature menu, colour panel and swatch popovers, pen preset editor popover, Replace popover, Aa reading options popover (phone), privacy popover.

**Phone surfaces**, about 14: Library, reader, top bar (split or capsule), phone capsule, edit island, tool drawer (tiles or list), tool options trays (ink, text, sign), keyboard bar, selection bar, overview and its bar, sheets (Contents, Go to page, Document info, Settings, note, password), scan sheet, text view with Aa, find strip.

**Shared primitives** (`ui/`, 70 files, on Base UI): Button, IconButton, Switch, Segmented, Slider, Select, NumberField, TextField, SearchField, Checkbox, RadioGroup, Chip, Tag, Badge, Notice, Progress, Menu, Popover, Tooltip, Sheet (with header, group, field, footer, result), Toast, ScrollArea, Swatch, colour panel, Keycaps, ListRow, RowButton, Icon (generated set), Surface (the three glass materials).

---

## 24. Strings

`apps/web/messages/en.json` has **3,431 message keys** (plus the `$schema` entry); `tr.json` has the same 3,431 (parity holds, no key missing in Turkish). Keys are `snake_case` with a namespace prefix, imported as `m.<key>()` from `i18n/`; regenerate with `pnpm --filter @pdf-editor/web i18n`. The files have about 3,700 lines.

Main namespaces (key counts, 156 prefixes in all):

| Namespace | Keys | Area |
| --- | --- | --- |
| `batch_` | 248 | Batch sheet, steps, report |
| `cmd_` | 217 | command titles, keywords and reasons |
| `save_` | 124 | Save, Save a copy, receipt |
| `compact_` | 111 | phone edition |
| `forms_` | 110 | form fill and create |
| `signature_` | 104 | signatures (plus `sign_` 34) |
| `redaction_` | 103 | redaction |
| `compare_` | 101 | Compare |
| `settings_` | 100 | Settings |
| `ocr_` | 90 | OCR |
| `history_` | 82 | history scrubber and step labels |
| `frame_` | 82 | top strip, menus |
| `text_` | 79 | text editing (plus `paragraph_` 40) |
| `announce_` | 74 | screen reader announcements |
| `furniture_` | 70 | page numbers, header/footer, Bates, watermark |
| `summary_` | 61 | export and engine warnings |
| `colour_` | 57 | colour panel |
| `scan_` | 53 | camera scan |
| `intent_` | 52 | palette intents |
| `labs_` | 50 | Labs panel |
| `annot_` | 50 | annotation bar |
| `lasso_` | 49 | lasso |
| `resize_` | 49 | page resize |
| `compress_` | 46 | compress |
| `palette_` | 45 | command palette |
| `export_` | 36, `diag_` 36, `outline_` 34, `pages_` 33, `crop_` 32, `image_` 31, `office_` 30, `markup_` 29, `library_` 28, `strip_` 26, `split_` 25, `privacy_` 24, `home_` 24, `shortcuts_` 21 and `keymap_` 19, `pen_` 21, `convert_` 21 | the rest |

Rules for strings: user-facing text goes only in the two catalogs; proper Turkish; command titles in `cmd_*` are the same label wherever the command appears (DSN-52); sentence case; honesty lines for destructive or lossy acts are part of the feature (redaction, text edit tier, OCR, signatures).

---

## 25. What to read next

- `docs/specs/redesign.md` and `docs/design/redesign-2026-10/` (quality bar, component specs S1 to S25), `docs/design/phone-2026-10/`.
- `docs/process/decisions.md` (index) for any decision before changing behaviour.
- `docs/ROADMAP.md` (milestones M0 to M8 and what each feature's known gaps are) and `docs/company/roadmap.md` (current backlog).
- `apps/web/CHANGELOG.md` (first public beta notes).
