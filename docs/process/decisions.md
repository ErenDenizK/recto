# Decisions log

**The restart (2026-12-10).** For the new app (`apps/recto`, `packages/app-core`) the restart
rows take precedence over every older row: PRD-43, PRD-44, DSN-99, DSN-100, GLS-28 and PRC-37
to PRC-39. Start at [`restart/README.md`](../restart/README.md).

One place for every decision the owner or the lead has made, so the work stays consistent when
context resets or an outside brief arrives. Each row names its source. **The source wins over
this log.** If they disagree, fix the log.

**Who decides.** The **owner** decides product scope, V1, releases, taste and defaults. The
**lead** settles open design and process questions inside what the owner has decided, and
records each one here. A proposal is not a decision. PLAN, the feature sheet and the R12
roadmap stay proposals until the owner marks a row.

**Status values.** *In force*: applies now. *Done*: decided and built. *Superseded*: replaced by
the row it names. *Open*: asked, not yet answered. Do not act on an open row; keep its safe
default.

**Ids.** Rows carry a log id (PRD, DSN, MOT, GLS, INK, EDN, PRC, TXT, MOB, PF, RED, ART) so they never clash with the
sources' own ids (R12's D-1 to D-5, PLAN's P-1 to P-8, the feedback's F and G items), which each
row quotes.

**Reading and adding.** This file is the index: one line per decision, grouped by area. Find the
row you need, then open its area file in [`decisions/`](decisions/) for the full row (text, date,
source, status). To add a row, put the full row in the right area file with its date and source,
add its one-line entry (`Id | Decision | Status | Date`, the decision at most 120 characters) to
the matching table here, and mark any row it replaces as superseded in both places. Owner rules
given only in conversation are recorded in the area file, and that file is their source ("owner,
conversation"). `tools/qa/decisions-index.ts` checks that the index and the area files agree.

Sources, by short name:

- **R12**: [`research/innovation-2026-10/ROADMAP.md`](../research/innovation-2026-10/ROADMAP.md),
  §8 and "Owner decisions (2026-10-09)".
- **PLAN**: [`plan/v1/PLAN.md`](../plan/v1/PLAN.md) (R13), §1, §6 and "W0-q findings".
- **Sheet**: [`plan/v1/feature-decisions.md`](../plan/v1/feature-decisions.md).
- **Audit**: [`design/system-audit-2026-10.md`](../design/system-audit-2026-10.md), "Lead's
  resolution".
- **Spec §14**: [`specs/redesign.md`](../specs/redesign.md) §14, the owner's answers of 2026-10-04.
- **R10** / **R11**: the owner's annotated iPad feedback of 2026-10-08 (F1–F5) and 2026-10-09
  (G1–G8), with the lead's decisions. These are session notes outside the repository. Their
  results are cited in the audit, `components/10-ink.md`, `07-sheets.md` and `quality-bar.md`.
- **Workflow**: [`process/agent-workflow.md`](agent-workflow.md).
- **ADR-n**: [`adr/`](../adr/README.md).

---

## Product

Full rows: [`decisions/product.md`](decisions/product.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [PRD-1](decisions/product.md) | Only the owner declares V1 and "beta v1" | In force | 2026-10-04, restated 2026-10-09 |
| [PRD-2](decisions/product.md) | Each extra feature is measured | In force; sheet awaits the owner's marks | 2026-10-09 |
| [PRD-3](decisions/product.md) | VoiceOver and extra accessibility are not V1 requirements | In force; PLAN V1-A7 to be amended to match | 2026-10-09 |
| [PRD-4](decisions/product.md) | The URL stays on github.io | In force | 2026-10-09 |
| [PRD-5](decisions/product.md) | The name is Recto | In force | 2026-10-01, 2026-10-04 |
| [PRD-6](decisions/product.md) | Presentable first | In force | 2026-10-05 |
| [PRD-7](decisions/product.md) | Documents open unlocked | In force | 2026-10-04 |
| [PRD-8](decisions/product.md) | Documents are kept on the device | In force | 2026-10-04 |
| [PRD-9](decisions/product.md) | No on-device model dependency for now | In force | 2026-10-09 |
| [PRD-10](decisions/product.md) | Flashback is on | Superseded on timing by PRD-15 | 2026-10-09 |
| [PRD-11](decisions/product.md) | Paragraph text editing: Tier B is built | In force | 2026-10-03 |
| [PRD-12](decisions/product.md) | Standing promises: no telemetry, no analytics, no account, in every edition | In force | 2026-09-26, restated 2026-10-09 |
| [PRD-13](decisions/product.md) | PLAN §6 questions O-1 to O-9 (edition split, Must list, spice, ◇ candidates, perf runs, concurrency, phone pilot… | Open, except as covered by EDN-1 to EDN-6 and PRC-3 below | 2026-10-09 |
| [PRD-15](decisions/product.md) | Flashback joins V1 only if it is easy | In force | 2026-10-11 |
| [PRD-16](decisions/product.md) | Dictation (voice input) is after V1 | In force | 2026-10-11 |
| [PRD-17](decisions/product.md) | Parked until the owner tests on a large screen: the sidebar covering a fit-width page (scroll a hit or jump clear of… | Open | 2026-10-11 |
| [PRD-18](decisions/product.md) | On-device Office to PDF, desktop and tablet: LibreOffice WASM on consent, the first dependency exception (board) | In force; phase 1 behind a flag | 2026-10-19 |
| [PRD-19](decisions/product.md) | Text (.txt) to PDF: engine layout in Noto Sans with the paragraph line-breaker, UTF-8 or windows-1254, opens as a new document; Office results too (CEO) | In force | 2026-10-20 |
| [PRD-20](decisions/product.md) | Office package r2: fonts trimmed (GPL faces out by default), Recto's substitution table, about 70 MB | In force; BQ-1 to BQ-3 open to the board, defaults applied | 2026-10-21 |
| [PRD-21](decisions/product.md) | Settings removes the Office package; About lists its licences | In force | 2026-10-21 |
| [PRD-22](decisions/product.md) | What must be true before `?office=1` goes on desktop and tablet; then the owner decides | In force; the switch is the owner's | 2026-10-21 |
| [PRD-23](decisions/product.md) | The palette reads a query with a rule grammar (typed intents carrying resolved pages), a score floor and catalog synonyms; no model | In force, amended by PRD-39 (phase 3 in; çıkar shows two readings) | 2026-10-21 |
| [PRD-26](decisions/product.md) | A failed edition chunk is retried in the page (a facade no chunk imports), then the page reloads once, then a static screen offers Reload | In force | 2026-10-22 |
| [PRD-24](decisions/product.md) | Images in as a new PDF: one unsaved document, a page per image fitted to A4/Letter by region, EXIF honoured, 4000 px cap; ships after board question 2 | In force; owner's yes pending | 2026-10-22 |
| [PRD-25](decisions/product.md) | Print… (⌘P, title menu, palette) prints Save a copy's bytes: a blob frame where the browser has a PDF viewer and is not WebKit, else rendered pages | Built; held for board question 2 | 2026-10-22 |
| [PRD-27](decisions/product.md) | The Office converter warms LibreOffice up with a one-word conversion (30 s, fresh worker on a stall, three tries) so a start-up stall never eats a file's 2 minutes; a crash fails the file at once | In force | 2026-10-23 |
| [PRD-28](decisions/product.md) | Markdown (.md) to PDF: small built-in parser on the PRD-19 layout (headings, emphasis, code, lists, quotes, rules, links with annotations), new unsaved document | In force | 2026-10-23 |
| [PRD-29](decisions/product.md) | Palette empty state and scope chip: selection section, suggestions for the document (fields, scans), open documents; Backspace removes the chip | In force; deploys after the owner's yes (PRC-25) | 2026-10-24 |
| [PRD-30](decisions/product.md) | Markdown polish: GFM tables (header, alignment, wrapping, header repeats, kept with the first row), Markdown/text opened from Home now lands on its document, the Library button reads "Open files…"; opening zoom is the normal fit width (DSN-60) | In force | 2026-10-25 |
| [PRD-31](decisions/product.md) | "Open with" from the OS: manifest `file_handlers` plus a feature-detected `launchQueue` consumer into the drop path; installed Chromium only, not core | In force | 2026-10-25 |
| [PRD-32](decisions/product.md) | Browser autofill hints: text-field editors set `autocomplete` from the tooltip/name (EN and TR, small tested matcher); unmatched, other-person and password fields stay `off`; Recto stores nothing | In force | 2026-10-25 |
| [PRD-33](decisions/product.md) | Add bookmarks from headings: the Markdown export's heading detection builds a nested outline for a document without one; one undo step; home is the empty Contents panel and ⌘K (DSN-46) | In force | 2026-10-25 |
| [PRD-35](decisions/product.md) | Text view (big move 2), engine block model (`ConvertOptions.textBlocks`, `AnalysisProxy.textBlocks(pages)`, `textStyle`); UI behind a flag later; owner's order: scan first, then Text view | In force | 2026-10-25 |
| [PRD-36](decisions/product.md) | The phone Text view behind Labs `text-view`: title menu row, a place over the reader, Aa settings, read-only, no tables | In force behind Labs | 2026-10-26 |
| [PRD-34](decisions/product.md) | Camera scan to PDF: live outline, steady-outline auto capture, review (corners, rotate, filter, retake, reorder), Done makes one new unsaved "Scan <date>" document | Prototype behind `?scan=1`; owner taste open | 2026-10-25 |
| [PRD-37](decisions/product.md) | My info keeps one local profile (14 fields, ID number off by default and checksummed) in IndexedDB `pdf-editor:my-info:v1`; never in snapshots, export or network; Forget is final; Labs `my-info` to come | In force behind Labs (UI pending the board) | 2026-10-27 |
| [PRD-38](decisions/product.md) | My info optional lock: PBKDF2-SHA-256 600k + AES-GCM-256, fresh IV per write, key in memory only, wrong passphrase wipes nothing, no recovery | In force behind Labs (UI pending the board) | 2026-10-27 |
| [PRD-39](decisions/product.md) | Intent bar: the palette reads sentences (TR/EN, chained), previews each step, runs only what was shown; no model; an exact command title is never a sentence | In force | 2026-10-31 |
| [PRD-40](decisions/product.md) | Save a copy takes a request from the palette (images, text, size target); the bar never writes a file itself | In force | 2026-10-31 |
| [PRD-41](decisions/product.md) | My info UI: chip plus one-line suggestion, ghost-value preview, one profile with a save chip; a portable module | In force behind Labs | 2026-10-31 |
| [PRD-42](decisions/product.md) | Dark only: the Theme setting, the light theme and `theme.js` are removed; supersedes ADR-0022 §2.4, DSN-83, GLS-27 | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |
| [PRD-14](decisions/product.md) | W0-q findings are assigned to waves: signed fixture opens locked and saves byte-identical (W1-a/W1-b), truncated.pdf… | In force; W1-b and W1-g merged | 2026-10-09 |
| [PF-18](decisions/product.md) | A closed document's source is parked; the engine worker ends when none is open | In force | 2026-10-22 |
| [PF-19](decisions/product.md) | Read mode's whole-page bitmap is capped at 4 MP on every edition; tiles keep the visible page 1:1 | In force | 2026-10-22 |
| [PF-21](decisions/product.md) | Sheets opened from menus load on first use behind a lazy host; commands and stores never import the sheet module | In force | 2026-10-22 |
| [PF-22](decisions/product.md) | In WebKit page renders leave the worker as RGBA pixels and the main thread makes the bitmap (a transferred ImageBitmap can carry a later same-size tile's pixels); other engines keep the transferred bitmap | In force | 2026-10-22 |
| [PF-23](decisions/product.md) | The phone size gate measures a read session (compactSession): baseline 533.6 KB gzip, 1 % growth cap; the static compact closure keeps only its 320 KB ceiling | In force | 2026-10-24 |
| [PF-24](decisions/product.md) | The engine starts when the first screen is idle (full edition), and Read-mode page renders go ahead of the app's other calls to the PDFium worker (a call gate on the main thread; the worker is unchanged) | In force | 2026-11-10 |
| [PF-25](decisions/product.md) | The Smaller save keeps fflate level 9 for its palette and grey candidates: native zlib was tried and taken out because the encoding choice depends on those sizes | Tried, taken out | 2026-11-10 |
| [PF-26](decisions/product.md) | The read-only second PDFium worker (PF-16) was built and measured: pixels identical, thumbnails unchanged, zoom 200 → 184 ms, +68 MB; not built into the app because PF-24 meets every target alone | Measured, not built | 2026-11-10 |
| [PRD-43](decisions/product.md) | The restart: full redesign, simpler product; earlier visual and brand rows void for the new app; old app not developed | In force | 2026-12-10 |
| [PRD-44](decisions/product.md) | New app's features per `docs/restart/features.md`; text editing is core; each behind a switch, off until approved | In force | 2026-12-10 |
| [PRD-45](decisions/product.md) | 1.0 roadmap approved; form filling waits, image editing is in, a phone gets reading only on launch day | In force | 2026-12-10 |
| [PRD-46](decisions/product.md) | 1.0 fills in forms and inserts a blank page; find and replace, notes and saved pens go to 1.1 | In force; the phone edits by PRD-47 | 2026-12-24 |
| [PRD-48](decisions/product.md) | The text view sets a page's text anew; what it cannot set truthfully is a picture of the page, in doubt all of it | In force | 2026-12-26 |
| [PRD-47](decisions/product.md) | The phone edits: draw, highlight, text, forms and pages, in 1.1 | In force | 2026-12-26 |
| [PRD-49](decisions/product.md) | Recognize text in one press, no dialog; photos open as one PDF; not on the phone yet | In force | 2026-12-27 |
| [PF-27](decisions/product.md) | An image's pixels ride inline in its edit, at most 8 MB per image; each session write carries them | In force | 2026-12-10 |
| [PF-28](decisions/product.md) | A page turn, tab switch or save writes only a small view record; the manifest is rewritten only on a content change | In force | 2026-12-10 |
| [PF-29](decisions/product.md) | An edit is refused on a page whose rewrite would drop a text clip (PDFium's writer loses them) | In force | 2026-12-11 |
| [PF-30](decisions/product.md) | The session writes at beforeunload in a transaction opened before any answer; a write begun at pagehide is lost | In force | 2026-12-11 |
| [PF-31](decisions/product.md) | A change to the documents after a quiet spell is written 0.1 s after it; the changes after it wait as before | In force | 2026-12-11 |
| [PF-32](decisions/product.md) | Print renders each page to an image in a print-only document on every browser; no PDF frame | In force | 2026-12-11 |
| [PF-33](decisions/product.md) | A paragraph's colour, synthetic bold and slant change as a whole on its objects; session format 2 | In force | 2026-12-12 |
| [PF-34](decisions/product.md) | A moving thing's renders: page without it, it alone, what lies over an image; one task, bytes unchanged | In force | 2026-12-12 |
| [PF-35](decisions/product.md) | With software WebGL the glass shows each group on its own canvas, copying only those changed; on a GPU, one canvas | In force | 2026-12-18 |
| [PF-36](decisions/product.md) | Several annotations left out of a render together, and drawn alone together, in one task | In force | 2026-12-22 |
| [PF-37](decisions/product.md) | The new app starts the engine before the first open | In force | 2026-12-22 |
| [PF-38](decisions/product.md) | A page whose colours the content writer would turn black is not edited | In force | 2026-12-22 |
| [PF-39](decisions/product.md) | What is under way when the page goes, an open editor's words included, is kept as if done | In force | 2026-12-22 |
| [PF-40](decisions/product.md) | After one visit the new app works offline, by a service worker of its own; releases need no toast | In force | 2026-12-23 |
| [PF-41](decisions/product.md) | A part of the app that does not load is said in one line with Reload, and the document stays | In force | 2026-12-23 |
| [PF-42](decisions/product.md) | The new app installs to a Home Screen, one app for each address, with no banner and no white start | In force | 2026-12-23 |
| [PF-43](decisions/product.md) | At the old app's address the new app's worker takes the old one's place, even with nothing kept | In force | 2026-12-24 |
| [PF-44](decisions/product.md) | A saved file keeps its layers as they were, and its accessibility tags when nothing of it was taken out or rewritten | In force | 2026-12-24 |
| [PF-45](decisions/product.md) | A letter whose font is not in the file is drawn in a face of ours, or the app says that it is not | In force | 2026-12-24 |
| [PF-46](decisions/product.md) | A private window of Safari keeps work as an ordinary one does | In force | 2026-12-24 |
| [PF-47](decisions/product.md) | A form is filled as its file has it: only the filled fields are written, in letters every reader shows | In force | 2026-12-24 |
| [PF-48](decisions/product.md) | In a saved file the ground of a field under a mark is part of the page, so the mark shows in every reader | In force | 2026-12-25 |
| [PF-49](decisions/product.md) | On a page, ink that no text block accounts for is a picture; it is found in the page's own pixels | In force | 2026-12-26 |

## Design

Full rows: [`decisions/design.md`](decisions/design.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [DSN-1](decisions/design.md) | The visual design system comes first | In force | 2026-10-09 |
| [DSN-2](decisions/design.md) | Recto Glass: content is solid, controls are glass, light lives beneath glass | Superseded by DSN-99 for the new app; in `apps/web`: In force; the light theme retired by PRD-42 | 2026-10-04 |
| [DSN-3](decisions/design.md) | Colour roles: one lime #c8fb3d for accent, focus and brand | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-10-04 |
| [DSN-4](decisions/design.md) | Glass: five tiers (M1 chip to M5 sheet) plus lit glass | Superseded by DSN-99 for the new app; in `apps/web`: In force; "no grain" was a misrecording, see DSN-22 | 2026-10-04, amended 2026-10-10 |
| [DSN-5](decisions/design.md) | Light: an in-house aurora that is still by default and answers events | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-10-04 |
| [DSN-6](decisions/design.md) | Type and icons: Inter as 'Inter Recto', sentence case, tabular numbers | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-10-04 |
| [DSN-7](decisions/design.md) | Taste: the concept is approved (labelled dock from medium width up, lime fills, light on the empty Library, Phosphor) | In force | 2026-10-04 |
| [DSN-8](decisions/design.md) | Floating glass pieces | Done | 2026-10-08 |
| [DSN-9](decisions/design.md) | Pop-ups fit | In force | 2026-10-08 |
| [DSN-10](decisions/design.md) | Pages grid selection follows Photos | Done | 2026-10-08 |
| [DSN-11](decisions/design.md) | Brand in the app: the mark on the Library tab, the favicon and the PWA icons (logo a2, 2026-10-25) | Superseded by DSN-99 for the new app; in `apps/web`: Done | 2026-10-08 |
| [DSN-12](decisions/design.md) | One size scale for every floating piece | Done | 2026-10-09 |
| [DSN-13](decisions/design.md) | The Library title | In force | 2026-10-09 |
| [DSN-14](decisions/design.md) | Glass gloss is a hairline | In force | 2026-10-09 |
| [DSN-15](decisions/design.md) | The reader background glow is on by default | Superseded by DSN-99 for the new app; in `apps/web`: In force; supersedes R11's first lead note (default off) | 2026-10-09 |
| [DSN-16](decisions/design.md) | Selection uses the app's lime accent | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-10-09 |
| [DSN-17](decisions/design.md) | Light-theme focus: option A | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-10-09 |
| [DSN-18](decisions/design.md) | Light glass: lower the M1/M2 light tints toward the tokens.test.ts floor | In force | 2026-10-09 |
| [DSN-19](decisions/design.md) | Selected vs current: selected = lime ring and filled badge | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-10-09 |
| [DSN-20](decisions/design.md) | The final system | In force (lane work in progress) | 2026-10-09 |
| [DSN-22](decisions/design.md) | Grain is not banned (option B) | In force | 2026-10-10 |
| [DSN-23](decisions/design.md) | Settings opens in the centre | In force | 2026-10-10 |
| [DSN-24](decisions/design.md) | The background light is always behind the app | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-10-10 |
| [DSN-25](decisions/design.md) | Fewer, flatter controls | In force | 2026-10-10 |
| [DSN-21](decisions/design.md) | Accessibility gates: A-1 to A-24 as CI gates | In force; the extra items of PRD-3 are not V1 | 2026-10-04 |
| [DSN-26](decisions/design.md) | The sidebar is one floating glass panel | In force | 2026-10-10 |
| [DSN-27](decisions/design.md) | The pill's Contents row never does nothing | In force | 2026-10-10 |
| [DSN-28](decisions/design.md) | The maker's credits line at About's foot | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-10-10 |
| [DSN-29](decisions/design.md) | The page pill's menu is small glass | In force | 2026-10-11 |
| [DSN-30](decisions/design.md) | Floating chrome is glass; solid only with a reason | In force | 2026-10-11 |
| [DSN-31](decisions/design.md) | The phone Library is a composed home, not a button on an empty canvas | In force | 2026-10-11 |
| [DSN-32](decisions/design.md) | The phone reader's top bar is a floating glass capsule, not a band | In force | 2026-10-12 |
| [DSN-33](decisions/design.md) | The phone Library scrolls the page itself | In force | 2026-10-12 |
| [DSN-34](decisions/design.md) | A split top for the phone reader, behind ?top=split, beside the capsule top (DSN-32) until the owner chooses | In force (the default since DSN-37; `?top=capsule` keeps DSN-32) | 2026-10-15 |
| [DSN-35](decisions/design.md) | The split top's scroll-edge fade is a tint, softened by a masked blur | In force, amended by DSN-38 (lighter), DSN-40 (superseded) and GLS-21 (the theme's canvas, denser) | 2026-10-15 |
| [DSN-36](decisions/design.md) | The phone's menus grow out of their button | In force | 2026-10-15 |
| [DSN-37](decisions/design.md) | The owner's choices for the phone top (R18 decision page) | In force, amended by GLS-20 (the fade takes the theme, not the page) | 2026-10-15 |
| [DSN-38](decisions/design.md) | The split top's title is centred and cut in its middle; the fade is lighter (DSN-37) | In force | 2026-10-15 |
| [DSN-39](decisions/design.md) | How the phone top's liquid menus and keyboard Find are built (DSN-37) | In force, amended by MOT-13 (the menus grow out on the compositor; no traced mask) | 2026-10-15 |
| [DSN-40](decisions/design.md) | The scroll edge follows the page, not the theme (DSN-37) | Superseded by GLS-20 | 2026-10-15 |
| [DSN-41](decisions/design.md) | The split top's header has the row's box | In force | 2026-10-15 |
| [DSN-42](decisions/design.md) | A liquid body keeps its rim while it moves | Superseded by MOT-13 and MOT-14 (no traced outline left to stroke) | 2026-10-16 |
| [DSN-43](decisions/design.md) | The capsule and ✎ morph as one liquid body (DSN-37's "merge") | In force, amended by MOT-14 (the merge on the compositor) | 2026-10-16 |
| [DSN-44](decisions/design.md) | Find on the phone keeps a found word in sight | In force | 2026-10-16 |
| [DSN-45](decisions/design.md) | The desktop page pill's adaptive look is on; the strip as GLS-9 left it | Superseded by GLS-20 | 2026-10-16 |
| [DSN-46](decisions/design.md) | One place per command, language in Settings (owner, R21 brief B-7, B-8, B-13) | In force (built: DSN-47, DSN-48; inventory `design/audit-2026-10-16-menus.md`) | 2026-10-16 |
| [DSN-47](decisions/design.md) | The title menu and the full edition's other menus under DSN-46 | In force | 2026-10-16 |
| [DSN-48](decisions/design.md) | The phone's menus under DSN-46 | In force; the phone Library's route to settings: DSN-51 | 2026-10-16 |
| [DSN-49](decisions/design.md) | The desktop and tablet top strip in separate glass pieces (owner, R21 brief B-4: "parça parça") | In force | 2026-10-16 |
| [DSN-50](decisions/design.md) | The Library in three tiers for the user tests (owner, R21 brief B-12, B-13, B-16) | In force; the owner's taste: the sample as a card after Recents, and the phone's new order | 2026-10-16 |
| [DSN-51](decisions/design.md) | The phone Library's way to settings (audit 2026-10-16, open question 1; DSN-46, DSN-48) | In force; amended 2026-10-17 (owner, R22 brief C-2: "Ayarlar simgesi dişli olsun"): the circle draws the icon set's gear (`gear-six`…) | 2026-10-16 |
| [DSN-52](decisions/design.md) | The QA read-through's rules (R21 brief B-16: "remove repeated text, everything tidy") | In force (`design/qa-2026-10-16.md`) | 2026-10-16 |
| [DSN-53](decisions/design.md) | One phone panel language: menus for commands, one sheet for everything else (owner, R22 C-11 option A) | Built (DSN-55) | 2026-10-17 |
| [DSN-54](decisions/design.md) | Said once, cancelled as its siblings (owner and lead, R22 brief C-3, C-4) | In force | 2026-10-17 |
| [DSN-55](decisions/design.md) | How the phone's one sheet is built (DSN-53) | In force; taste open: clear glass at rest, the drawer's rise from the edge, no ⋯ circle | 2026-10-17 |
| [DSN-56](decisions/design.md) | On the phone, toasts step aside for a scrim sheet | In force; taste settled by DSN-57 | 2026-10-17 |
| [DSN-57](decisions/design.md) | R22's open taste questions, settled by the lead under the owner's delegation | In force | 2026-10-18 |
| [DSN-58](decisions/design.md) | Modal sheets and dialogs say `aria-modal` (DSN-56's finding); toasts keep off a modal sheet | In force | 2026-10-19 |
| [DSN-59](decisions/design.md) | The grouped Markup palette (four labelled groups) is a prototype behind `?palette=groups` | Prototype; board question 3 | 2026-10-22 |
| [DSN-60](decisions/design.md) | Reading zoom stays uncapped on laptops (the R25 proposal to hold the page near 900 px is declined) | In force | 2026-10-22 |
| [DSN-61](decisions/design.md) | Find outranks the page facts (chunked, paused for a search), shows scan progress, one snippet per result | In force | 2026-10-22 |
| [DSN-62](decisions/design.md) | Find shows where: lime hits that read on a light or a dark page (per-page multiply or screen, darker current hit), and hit ticks on the reader's scroll bar from one canvas | In force | 2026-10-22 |
| [DSN-72](decisions/design.md) | The margin map: the outline as plain text in the empty ground beside the page on wide windows, current section bright, click to go, withdraws when zoomed or narrow; a prototype behind `?margin=1` (duplicates the sidebar Contents, DSN-46) | Prototype; owner taste open | 2026-10-23 |
| [DSN-66](decisions/design.md) | Where you left off: the Continue card, progress on the Library cards and exact resume (page, zoom, offset), behind `?home=continue` | In force (behind a flag) | 2026-10-23 |
| [DSN-68](decisions/design.md) | Save a copy… also sits in the dock's More (second home recorded under DSN-46) | In force | 2026-10-23 |
| [DSN-69](decisions/design.md) | The reading selection bar offers Highlight, as ADR-0029 §2.1 lists it (runs H over the selection) | In force | 2026-10-23 |
| [DSN-73](decisions/design.md) | Form Tab does not wrap or trap (fields, then links); the window title names the open document | In force | 2026-10-24 |
| [DSN-70](decisions/design.md) | Stale Undo toasts collapse: a toast that turns to "Newer changes came after this" dismisses older ones already reading it, so never two identical toasts | In force | 2026-10-23 |
| [DSN-71](decisions/design.md) | Labels that bloom on the Markup palette: the capsule briefly grows by a label line and names every icon (first two sessions, then on press and hold); a prototype behind `?labels=1` | Prototype; owner taste open | 2026-10-23 |
| [DSN-65](decisions/design.md) | The find map: hit ticks that show a card (page, thumbnail, sentence) and jump on click or tap, a phone rail, and thumbnails in the Find results (`?findmap=1` for ticks and phone) | In force | 2026-10-23 |
| [DSN-63](decisions/design.md) | The page strip: hold or slide on the page pill (phone: the capsule's number) opens a glass strip of every page, release jumps; a prototype behind `?strip=1` | Prototype; owner taste open | 2026-10-23 |
| [DSN-64](decisions/design.md) | Opening in light: no Read page is ever bare white (cached bitmap, else a soft quarter-scale render, else paper tone); behind `?open=light` a card's sheet grows on `glide` and the light pulses once per session | In force; flag | 2026-10-23 |
| [DSN-67](decisions/design.md) | The save receipt: Save a copy's sizes show at once (approximate, then exact); behind `?receipt=1` the changed pages, size bars, the page's flight to the tab and the "never left this device" toast | Size fix in force; receipt behind `?receipt=1` | 2026-10-23 |
| [DSN-74](decisions/design.md) | Turkish copy rules: *siz* in sentences, bare imperatives on controls, past passives in history; *karart* means redaction only (Dim pages is "Sayfa parlaklığını azalt"); ’ before suffixes on names and abbreviations | In force | 2026-10-23 |
| [DSN-80](decisions/design.md) | Colour spot fixes: `--sign-hint` at 0.75, Review glyph darkened in light, Dim pages disabled state already exposed | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-10-25 |
| [DSN-76](decisions/design.md) | A visible Tools entry on the dock (no flag): Redact, OCR, Compare, Combine, Split, Compress as doorways to the title menu's own commands (DSN-46) | In force (owner board yes, 25 Oct) | 2026-10-24 |
| [DSN-81](decisions/design.md) | Stamps and signatures are upright to the viewer on rotated pages: content counter-rotated by /Rotate in the appearance (IM-19) | In force; the app's own turn counts too by DSN-159 | 2026-10-26 |
| [DSN-77](decisions/design.md) | A success toast clears that action's earlier errors (same key); Use signature shows a placement hint; the phone's Delete pill keeps off form fields | In force | 2026-10-25 |
| [DSN-75](decisions/design.md) | Fill & sign gets its own short bar (field stepping, Signature, Date, Done) (no flag), replacing the shared palette on that door | In force (owner board yes, 25 Oct) | 2026-10-24 |
| [DSN-79](decisions/design.md) | Dark text ladder lifted for APCA: dark n9/n10/n11 and danger step up, light n10 darker, APCA floor test (colour audit 25 Oct 2026) | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-10-25 |
| [DSN-83](decisions/design.md) | Light theme: lime is a fill with ink on it and a lime-800 edge; accent text is lime-900; amends ADR-0023 §2.3 | Superseded by PRD-42 (no light theme) | 2026-10-26 |
| [DSN-78](decisions/design.md) | Scan lives as a Library launcher button and ⌘K "Scan document…" (one home, not Tools); one overlay sheet holds camera, review and corner editor | Prototype behind `?scan=1`; owner taste open | 2026-10-25 |
| [DSN-82](decisions/design.md) | A Labs panel in Settings (revealed by five taps on the version) toggles every feature flag; address, then Labs toggle, then the flag's own value, then default | In force | 2026-10-26 |
| [DSN-84](decisions/design.md) | The Text view's reading surface: scale, measure, spacing, `--reader-*` themes at 7:1; amends "page never themed" for it | In force behind Labs | 2026-10-26 |
| [DSN-87](decisions/design.md) | Masa: Home becomes a desk (Continue, intents, Recent as covers); lands on Continue at launch | In force behind Labs `desk` | 2026-10-31 |
| [DSN-88](decisions/design.md) | Fener colour system: one theme colour, tinted-glass controls, gradient only in the glow; amends DSN-3, DSN-83 | Superseded by DSN-90 | 2026-10-31 |
| [DSN-89](decisions/design.md) | Colophon: serif titles, new type scale and weights, smoked glass, solid tooltips, radius-10 buttons, new greys | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |
| [DSN-90](decisions/design.md) | Fener retires: lime is the only accent; mint and teal are atmosphere; supersedes DSN-88 | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |
| [DSN-91](decisions/design.md) | The capsule shows glyphs, not words; at most one word per bar ("Done"); 56/44/22 desktop, 60/48/24 phone | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |
| [DSN-92](decisions/design.md) | Privacy is a frame status: "On this device" in the Home strip, a lock glyph in the editor; amends DSN-46 | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |
| [DSN-93](decisions/design.md) | Colophon Home replaces the Library on every edition; the desk is the default; Labs flags of DSN-64, 66, 87 retire | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |
| [DSN-94](decisions/design.md) | Home's light is a static CSS beam of three layers; degrades at 3 and 4 and under Solid; Aura becomes two lobes | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |
| [DSN-95](decisions/design.md) | Phosphor sizes: 16 carets, 20 strip, 22 desktop capsule, 24 Home actions and phone bars; amends I-3 | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |
| [DSN-93a](decisions/design.md) | Colophon Home build details: Continue text placement, one-row shelves with Show all, cover-and-title tiles, no blur on the panel or lobes | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |
| [DSN-98](decisions/design.md) | No about page; the README is the only presentation | In force | 2026-11-11 |
| [DSN-99](decisions/design.md) | Logo is the word "recto" in the app's typeface; Funnel leads; deeper sky blue; light first; old brand rows void | In force; typeface and blue pending | 2026-12-10 |
| [DSN-100](decisions/design.md) | Rejected where stated: texture on glass, long intros, about pages, template READMEs, ornate or machine-made text | In force | 2026-12-10 |
| [DSN-101](decisions/design.md) | Side rail layout; rail docks left or bottom, movable; modes are an icon pill at the top; one proportion system for all pieces | In force | 2026-12-10 |
| [DSN-102](decisions/design.md) | Frame approved: side rail with glass as in the second look; glass and solid pieces calibrated by eye; atmosphere shown as options | In force | 2026-12-10 |
| [DSN-103](decisions/design.md) | New app's tokens in tokens.css, measures in system.ts; one shadow for glass and solid; Funnel self-hosted | In force; its glass inset changed by DSN-107 | 2026-12-10 |
| [DSN-104](decisions/design.md) | The pieces: React components on Base UI, shown at #system; flyout placed by system.ts, not a Base UI popover | In force | 2026-12-10 |
| [DSN-105](decisions/design.md) | First screen and reading frame at the root as the prototype; start at 100 % (fit width only when narrower); the name a piece only over a page; unbuilt modes and find disabled, never faked | In force; its disabled find changed by DSN-111, its name block by DSN-137 | 2026-12-10 |
| [DSN-106](decisions/design.md) | Open and read approved; ground is the drawn sky by day and a sky image by night; the app says "siz"; glass answers the pointer even where it cannot be clicked; edges aligned by eye | In force | 2026-12-11 |
| [DSN-107](decisions/design.md) | Edges levelled at 4x: glass at its box, wordmark on the name's baseline; drawn sky; Export solid; password card | In force; its sky redrawn by DSN-130 | 2026-12-11 |
| [DSN-108](decisions/design.md) | Pages mode: windowed grid, one thumb size, glass selection bar, undo/redo/insert piece; each action one undo step | In force | 2026-12-11 |
| [DSN-109](decisions/design.md) | Edit mode: rail with every phase 3–5 tool, only edit text works; undo walks content edits; piece shows notes only | In force; its piece stands in the bottom band; a page refused whole says so once (lane Q), now only when its text is pressed (DSN-124); images work (DSN-112); its questions on leaving, and undo dropping a draft, changed by DSN-157 | 2026-12-11 |
| [DSN-110](decisions/design.md) | Save is the one button (Save/Saved); more menu: copy, language, appearance, forget, close; restore is silent | In force; what Save says of typed words by DSN-157 | 2026-12-11 |
| [DSN-111](decisions/design.md) | Find grows out of the search control: field, previous, next, close in one row; quiet marks, the current ringed | In force | 2026-12-11 |
| [DSN-112](decisions/design.md) | Image tool: outlined images, a box with eight handles, one bottom-band pill (Add image; Replace, Delete) | In force | 2026-12-11 |
| [DSN-113](decisions/design.md) | Links in read mode only, invisible, Tab and Enter; Print one more-menu row and Mod+P; browser's dialog only | In force; Print's line while preparing by DSN-127, where a link lands by DSN-148 | 2026-12-11 |
| [DSN-114](decisions/design.md) | Sign tool: a card to make a signature once, a tap to place the default, a corner-only box, one pill (Signatures; Delete) | In force; its row of ways changed by DSN-123; its keyboard by DSN-158 | 2026-12-11 |
| [DSN-115](decisions/design.md) | Pen, highlighter, eraser: four inks and three widths or four tints in one pill; stylus draws, finger until one | In force; the pen's pill by DSN-187 | 2026-12-12 |
| [DSN-116](decisions/design.md) | Select and text box: one marks layer, shared box, one pill each; boxes typed as the engine draws them; signatures marked | In force; its pill stands beside the selection (DSN-128) | 2026-12-12 |
| [DSN-117](decisions/design.md) | Shapes: drag draws rectangle, ellipse, line, arrow in the pen's ink, live as the engine draws; select moves them | In force; the shapes' own ink by DSN-187 | 2026-12-12 |
| [DSN-118](decisions/design.md) | An open paragraph's pill: the pen's four inks, B and I; a press restyles the whole paragraph, caret kept | In force | 2026-12-12 |
| [DSN-119](decisions/design.md) | Modes move: rail slides in and out from its edge, pills hand over, pages fly to their cells; no scroll bars | In force; reading ⇄ pages by DSN-132 | 2026-12-12 |
| [DSN-120](decisions/design.md) | Everything moves alone, old place shows the page without it; a picture first at 150 dpi, ≤ ½ wide, ⅓ high | In force | 2026-12-12 |
| [DSN-121](decisions/design.md) | The more menu's last line: short commit and build time, quiet text, not an action | In force | 2026-12-12 |
| [DSN-122](decisions/design.md) | Page end clears what rests at the bottom; shapes sized as drawn (line by ends); fling under drawing tools | In force | 2026-12-18 |
| [DSN-123](decisions/design.md) | Popups come and go one way (--pop-in, --pop-out); hover, pressed, focus, selected are four looks; sign card ways | In force | 2026-12-18 |
| [DSN-124](decisions/design.md) | Rail in the next frame, code behind it; press outlines at once, early keys kept; refusal only when pressed | In force | 2026-12-18 |
| [DSN-125](decisions/design.md) | Pages move like sheets: lift, land, turn, copies take off, leavers fade; Escape returns to the page it opened on | In force; leaving and coming back by DSN-151 | 2026-12-18 |
| [DSN-127](decisions/design.md) | Print shows a counted, cancellable line; Enter waits for a replay; find hits keep to their line; sign hint neutral | In force | 2026-12-18 |
| [DSN-126](decisions/design.md) | Open, close, zoom as one motion: press held, screens fade over, pages fade in drawn, readout per frame | In force | 2026-12-18 |
| [DSN-128](decisions/design.md) | Selection pill stands beside the selection; undo carries a mark; pressed paragraph looks pressed; shapes kept on page | In force | 2026-12-19 |
| [DSN-129](decisions/design.md) | Glass and content move as one: menu scales open, edge pieces show glass with icons; strokes draw no glass | In force | 2026-12-19 |
| [DSN-130](decisions/design.md) | The ground is a simulated sky, drawn once per size and theme in a worker; looks a and b in sky/looks.ts | In force; the look is for the owner to confirm | 2026-12-22 |
| [DSN-134](decisions/design.md) | The sample is a sky notebook: five pages, one thing to try on each | Superseded by DSN-136 | 2026-12-22 |
| [DSN-135](decisions/design.md) | In a narrow window the mode pill has a row of its own | In force | 2026-12-22 |
| [DSN-133](decisions/design.md) | The opening screen is sheets of paper: covers of recent files; a sheet grows into its document and back | In force; its four files and its sample sheet changed by DSN-137 | 2026-12-22 |
| [DSN-136](decisions/design.md) | The sample is Errata: a proof of famous mistakes on A4, marked in a corrector's red pen and left to correct with the app's tools | In force; the content is for the owner to confirm | 2026-12-22 |
| [DSN-137](decisions/design.md) | Home is a place: documents stay open there; one grid for any count; the wordmark always in glass while reading | In force | 2026-12-22 |
| [DSN-131](decisions/design.md) | Eraser modes and sizes; select tool is a lasso; shapes grabbed by their line, sized by corners; 24 px paints | In force | 2026-12-22 |
| [DSN-132](decisions/design.md) | Reading ⇄ pages: every page from its place in the column to its cell, all together, and back; far ones start nearer | In force; the pages above by DSN-153 | 2026-12-22 |
| [DSN-138](decisions/design.md) | Legible first: accent selection with a white icon, type 16 and 14, icons 22 with a 2 px line, the sky steps back behind a document | In force | 2026-12-22 |
| [DSN-139](decisions/design.md) | A paragraph is laid out no wider than its column, as its wrapped neighbours show it | In force | 2026-12-22 |
| [DSN-140](decisions/design.md) | The selection's puck can be held and slid to another choice; it chooses on release; one mechanism in the pieces | In force; its look corrected by DSN-143 | 2026-12-22 |
| [DSN-141](decisions/design.md) | A phone has its own shell, the Pocket Edition: one bar of glass, one flow of pages at the screen's width | In force; the six are the bar's buttons, the menu by DSN-167 | 2026-12-22 |
| [DSN-143](decisions/design.md) | The selection's puck opens into a drop of clear glass, pressed, slid or sent; the piece keeps still | In force; the look is for the owner to confirm; how it lands by DSN-151, a tap by DSN-154 | 2026-12-22 |
| [DSN-144](decisions/design.md) | Find is never empty as it opens or closes; a word typed without its marks is found when it stands nowhere as typed | In force | 2026-12-22 |
| [DSN-145](decisions/design.md) | Save is one body for Save, Saving and Saved, which it says only of a slow save | In force | 2026-12-22 |
| [DSN-146](decisions/design.md) | A file taken off home and pages deleted offer their undo for 5 s; what was removed goes for good only when that ends | In force | 2026-12-22 |
| [DSN-147](decisions/design.md) | A question dims the page and comes on its spring, 400 wide with equal answers; a wrong password shakes once | In force | 2026-12-22 |
| [DSN-148](decisions/design.md) | Links land under the top bar; small things move by their middle; drags take a mark they are on; retyped text keeps style | In force | 2026-12-22 |
| [DSN-149](decisions/design.md) | A changed document can leave the phone: Share stands last in the reading bar; shared or saved marks it as the desktop's download does | In force | 2026-12-22 |
| [DSN-150](decisions/design.md) | Unsaved work kept here waits on its sheet, said at a start, until opened or thrown away; a phone's start asks no password | In force | 2026-12-22 |
| [DSN-151](decisions/design.md) | A deleted page is turned out like a leaf before the gap closes, back in on undo; the glass drop lands sharp | In force; the look is for the owner to confirm | 2026-12-22 |
| [DSN-152](decisions/design.md) | A rewritten paragraph keeps its first line's and later lines' edges and the wide space after a list marker | In force | 2026-12-22 |
| [DSN-153](decisions/design.md) | Reading to pages and back, the pages above and below follow one rule and pass the screen's edges together | In force; the look is for the owner to confirm | 2026-12-23 |
| [DSN-154](decisions/design.md) | A tap glides the flat fill to its choice in 0.2 s; the glass drop opens only when held for 200 ms or slid | In force; the feel is for the owner to confirm; amends DSN-143 | 2026-12-22 |
| [DSN-155](decisions/design.md) | On the phone a sheet grows into its page and back; held it offers share and remove; search past two screens | In force; the look is for the owner to confirm | 2026-12-23 |
| [DSN-156](decisions/design.md) | On the phone the bar grows into the signature pad; the signature lands on its line, is dragged and sized, and Done writes it | In force; Sign's place by DSN-174; the look is for the owner to confirm | 2026-12-23 |
| [DSN-157](decisions/design.md) | Leaving typed text always works, over what is below too; Save is never Saved meanwhile, and says what a file loses | In force; the look is for the owner to confirm | 2026-12-23 |
| [DSN-158](decisions/design.md) | By the keyboard a signature comes to its line at once, held; arrows, + and −, Enter, Delete and Escape do the rest | In force; amends DSN-114 | 2026-12-23 |
| [DSN-159](decisions/design.md) | What is put on a page stands upright at the turn it is shown at, by file or app, and turns with the page after | In force; extends DSN-81, DSN-116 | 2026-12-23 |
| [DSN-160](decisions/design.md) | Replace keeps the new picture's proportions: as large as fits in the old box, on its middle, one undo step | In force | 2026-12-23 |
| [DSN-161](decisions/design.md) | On the phone the sky and the page run to the glass's edges; what is pressed stays clear of the bars | In force | 2026-12-23 |
| [DSN-162](decisions/design.md) | Reading has the document's text over its pages: selected, copied in the file's order, and heard | In force; the look is for the owner to confirm | 2026-12-24 |
| [DSN-163](decisions/design.md) | The page pill takes a page number to go to, and opens the document's outline when it has one | In force; the look is for the owner to confirm | 2026-12-24 |
| [DSN-164](decisions/design.md) | Selected text is highlighted, underlined, struck through or copied from a pill that stands by it | In force; the look is for the owner to confirm | 2026-12-24 |
| [DSN-165](decisions/design.md) | A form is filled where it is read: no mode, no panel, no button | In force; on the phone by DSN-177; the look is for the owner to confirm | 2026-12-24 |
| [DSN-166](decisions/design.md) | Insert is a menu: a blank page, as large as the page before it, or pages from a PDF | In force; the look is for the owner to confirm | 2026-12-24 |
| [DSN-167](decisions/design.md) | More menu: Install only where it can be done (one sentence on iPhone and iPad); Licences, also offline | In force; the sentence is for the owner to confirm | 2026-12-24 |
| [DSN-168](decisions/design.md) | A copy of a page is a page of its own: neither shows what is done to the other | In force; under review | 2026-12-25 |
| [DSN-169](decisions/design.md) | The released app says once that the old app still holds the person's documents, and opens it | In force; the look is for the owner to confirm | 2026-12-24 |
| [DSN-170](decisions/design.md) | A mark put on a form field lies over it, and the field is filled as before; undo and redo never type | In force | 2026-12-25 |
| [DSN-171](decisions/design.md) | A photographed signature is read against the paper around it: shadows, dim light and a table do not matter | In force; changes DSN-114's cleaning | 2026-12-25 |
| [DSN-172](decisions/design.md) | What was typed stays on the screen until the page is drawn anew; on the phone a signature goes into its field | In force | 2026-12-25 |
| [DSN-192](decisions/design.md) | A document that came back at a start has its cover on the opening screen, file in Recents or not | In force | 2026-12-26 |
| [DSN-194](decisions/design.md) | "Save a smaller copy": one press, no dialog; a line says what was gained, or that nothing would be | In force | 2027-01-02 |
| [DSN-196](decisions/design.md) | The phone: a tap on a note opens its words in the bar, to be read | In force | 2027-01-02 |
| [DSN-197](decisions/design.md) | A header or footer the file draws out of turn is selected and copied where it stands | In force | 2027-01-02 |
| [DSN-189](decisions/design.md) | Photos are put among pages as PDFs are: one row, "PDF or photos", one step | In force | 2027-01-02 |
| [DSN-193](decisions/design.md) | On the phone a scan is recognised in the text view, and its words stand under its picture | In force | 2027-01-02 |
| [DSN-195](decisions/design.md) | Crop: an action on the chosen pages; a dialog with the first page, one frame and Whole page, Cancel, Crop | In force | 2027-01-02 |
| [DSN-174](decisions/design.md) | On the phone one Edit button opens four choices: draw, highlight, edit text, sign; pages stand under the ruler | In force | 2026-12-26 |
| [DSN-175](decisions/design.md) | Undo on the phone takes back this reading's steps, whatever tool made them; there is no redo | In force | 2026-12-26 |
| [DSN-176](decisions/design.md) | On the phone a finger draws in three inks or marks whole words in three tints, and it always leaves colour | In force; the look is for the owner to confirm | 2026-12-26 |
| [DSN-187](decisions/design.md) | Four pens, each a colour and a width; a tap takes one, a press on the taken one opens it; shapes keep their own ink | In force; the look is for the owner to confirm; amends DSN-115, DSN-117 | 2026-12-26 |
| [DSN-179](decisions/design.md) | On the phone the pages stand three across: hold to move or choose; turn, move, share, delete; add at the end | In force; the look is for the owner to confirm | 2026-12-26 |
| [DSN-178](decisions/design.md) | On the phone a tapped paragraph is changed in the bar over the keyboard, and stands on its page as it is typed | In force | 2026-12-26 |
| [DSN-177](decisions/design.md) | A form is filled on the phone: tap a field, type in the bar, Next, Done; the page goes back to where it was | In force; the look is for the owner to confirm | 2026-12-26 |
| [DSN-180](decisions/design.md) | On the phone the text view is behind the page number; one press in the bar shows the page again; one type size | In force | 2026-12-26 |
| [DSN-182](decisions/design.md) | In the edit mode find has a second row: Replace the match in view, or All, with one short line and Undo | In force; the look is for the owner to confirm | 2026-12-26 |
| [DSN-184](decisions/design.md) | A note is a yellow sheet; a tap opens its words in a card beside it, leaving writes them | In force | 2026-12-26 |

## Motion

Full rows: [`decisions/motion.md`](decisions/motion.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [MOT-1](decisions/motion.md) | Springs on platform routes, no animation library | In force | 2026-10-04 |
| [MOT-2](decisions/motion.md) | Everything that changes shape animates | In force | 2026-10-09 |
| [MOT-3](decisions/motion.md) | Things come out of and go back into their triggers | In force | 2026-10-09 |
| [MOT-4](decisions/motion.md) | Rest is still | In force | 2026-10-04 |
| [MOT-5](decisions/motion.md) | One container transform for every popup and sheet | Done; its "never a scale" amended by MOT-9 | 2026-10-09 |
| [MOT-6](decisions/motion.md) | Owners of shared motion | In force | 2026-10-09 |
| [MOT-7](decisions/motion.md) | Scrims dim, they never blur | In force | 2026-10-10 |
| [MOT-8](decisions/motion.md) | B-2's cause: the phone's liquid motions drew nothing in WebKit; there they are clipped, not masked | Superseded by MOT-13 and MOT-14 (nothing is masked or clipped per frame) | 2026-10-16 |
| [MOT-9](decisions/motion.md) | Popups and sheets come out of the box (owner, R21 brief B-3) | In force | 2026-10-16 |
| [MOT-10](decisions/motion.md) | A mouse press is 0.96 (owner, R21 brief B-11: "a small springy scale") | In force | 2026-10-16 |
| [MOT-11](decisions/motion.md) | A shortcut forgets the last press | In force | 2026-10-16 |
| [MOT-12](decisions/motion.md) | Motion that never stutters (owner, R22 brief C-5): what cost frames, and the rule that follows | In force | 2026-10-17 |
| [MOT-13](decisions/motion.md) | The split top's menus grow out of their button on the compositor (C-5) | In force | 2026-10-17 |
| [MOT-14](decisions/motion.md) | The capsule and ✎ morph as one body on the compositor (C-5, DSN-43) | In force | 2026-10-17 |
| [MOT-15](decisions/motion.md) | The tabs' fill slides by one transform (C-5) | In force | 2026-10-17 |
| [MOT-16](decisions/motion.md) | The phone chrome hides and returns on a spring the scroll starts (owner, R22 brief C-6) | In force | 2026-10-17 |
| [MOT-17](decisions/motion.md) | Keys typed during a view change go where focus is going (Epic 2) | In force | 2026-10-21 |
| [MOT-18](decisions/motion.md) | Physics motion: every spatial move is a spring that keeps its speed (owner, R26) | In force (waves 1–2) | 2026-10-23 |
| [MOT-19](decisions/motion.md) | A move a press starts may carry a very slight bounce, about 3 % (owner, R26) | In force | 2026-10-23 |

## Glass

Full rows: [`decisions/glass.md`](decisions/glass.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [GLS-1](decisions/glass.md) | The glass lab is a page beside the app, never part of it | Done | 2026-10-15 |
| [GLS-2](decisions/glass.md) | Three tiers that degrade honestly, Current as the reference | In force | 2026-10-15 |
| [GLS-3](decisions/glass.md) | One optics model for every tier: the rounded-rect SDF with a polynomial smooth minimum for fused shapes; the… | In force | 2026-10-15 |
| [GLS-4](decisions/glass.md) | A backdrop-filtered layer is shaped by a mask, not by clip-path: path() | In force (WebKit clips instead, MOT-8) | 2026-10-15 |
| [GLS-5](decisions/glass.md) | GPU glass draws on change only | In force (lab) | 2026-10-15 |
| [GLS-6](decisions/glass.md) | How glass cost is measured in the lab: headless Chromium on SwiftShader, the production build, the backdrop… | In force | 2026-10-15 |
| [GLS-7](decisions/glass.md) | The glass direction the owner chose (R18 decision page) | In force | 2026-10-15 |
| [GLS-8](decisions/glass.md) | CSS+, the material every surface wears outside the GPU glass | In force, amended by GLS-17, GLS-21 (chip and bar tints), GLS-22 (the soft rim) and GLS-23 (menus on CSS+) | 2026-10-15 |
| [GLS-9](decisions/glass.md) | The adaptive look, technique | Superseded by GLS-20 (fixed tone) | 2026-10-15 |
| [GLS-10](decisions/glass.md) | The softened cost ladder, the iPhone start and the glass tier | In force | 2026-10-15 |
| [GLS-11](decisions/glass.md) | The Chromium lens on bars and capsules | In force | 2026-10-15 |
| [GLS-12](decisions/glass.md) | How GPU glass is built | Done | 2026-10-15 |
| [GLS-13](decisions/glass.md) | Who gets GPU glass, and the fallback | In force | 2026-10-15 |
| [GLS-14](decisions/glass.md) | What the GPU sees, and the legibility floor | In force | 2026-10-15 |
| [GLS-15](decisions/glass.md) | GPU glass optics and the scroll edge | In force, amended by GLS-18 (GPU blur at 0.8 σ) and GLS-22 (a 2.5 px soft rim band) | 2026-10-15 |
| [GLS-16](decisions/glass.md) | The adaptive turn fades tint, text and rim; the filter chain changes at once | Superseded by GLS-20 (no turn left to fade) | 2026-10-15 |
| [GLS-17](decisions/glass.md) | The light look of chips and bars takes a 0.50 tint (GLS-8 had 0.45), so its text holds AA in axe's own model | Superseded by GLS-21 (light tint 0.80, no turned piece for axe to measure) | 2026-10-16 |
| [GLS-18](decisions/glass.md) | GPU glass blurs at 0.8 of the piece's CSS σ | In force | 2026-10-16 |
| [GLS-19](decisions/glass.md) | GPU glass and liquid bodies; GPU glass follows the adaptive turn | In force for liquid bodies; its adaptive-turn half superseded by GLS-20 | 2026-10-16 |
| [GLS-20](decisions/glass.md) | The glass tone is fixed to the theme (owner, R21 brief B-1) | In force | 2026-10-16 |
| [GLS-21](decisions/glass.md) | How the fixed tone is built (GLS-20) | In force | 2026-10-16 |
| [GLS-22](decisions/glass.md) | The soft rim (owner, R21 brief B-5: "a thick line … it needs a soft falloff") | In force | 2026-10-16 |
| [GLS-23](decisions/glass.md) | One glass standard (owner, R21 brief B-10: "the pen preset menu still wears the old glass") | In force | 2026-10-16 |
| [GLS-24](decisions/glass.md) | One scroll bar, app-wide (owner, R21 brief B-6: "both in the PDFs and in every menu") | Amended by GLS-26 (the overlay replaces the CSS bar and the WebKit case) | 2026-10-16 |
| [GLS-25](decisions/glass.md) | Glass buttons: a lens of the same glass (owner, R21 brief B-11: "buttons that suit the glass … hover and click") | In force | 2026-10-16 |
| [GLS-26](decisions/glass.md) | A scroll bar worth having: one overlay of the glass for every scroller (owner, R22 brief C-10: "the point is that it… | In force (amends GLS-24) | 2026-10-17 |
| [GLS-27](decisions/glass.md) | The light theme's hover is a soft ink wash (lead's call, R22 brief C-7; owner: "a dark shade could work; I never use… | Superseded by PRD-42 (no light theme) | 2026-10-17 |
| [GLS-28](decisions/glass.md) | New app's glass: own WebGL glass with the reference's rules and behaviours, not its library; ships if the owner agrees | In force; the owner agreed to ship glass (GLS-29) | 2026-12-10 |
| [GLS-29](decisions/glass.md) | Glass is in, on floating controls only; solid fallback with the same shapes | In force | 2026-12-10 |
| [GLS-30](decisions/glass.md) | Glass engine: GlassLayer.draw(groups, pages, tone, dpr), ground as a source; solid when no WebGL2, lost or asked | In force; its floor under label areas changed by GLS-31, its inset by DSN-107 | 2026-12-10 |
| [GLS-31](decisions/glass.md) | Legibility floor over the whole body: 4.5:1 for text, 3:1 for disabled ink, light and night; solid too | In force | 2026-12-10 |
| [GLS-32](decisions/glass.md) | Glass answers a mouse, pressable or not: the rim turns to it, a sheen under it, below the floor; mouse only | In force | 2026-12-11 |

## Ink

Full rows: [`decisions/ink.md`](decisions/ink.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [INK-1](decisions/ink.md) | One Highlighter, a lasso for every kind, one ink palette | In force | 2026-10-01, 2026-10-03 |
| [INK-2](decisions/ink.md) | Pens stay in the dock | In force | 2026-10-09 |
| [INK-3](decisions/ink.md) | The ink strip is its own floating piece | Done; one-layout rule in Audit §3.7 | 2026-10-08 |
| [INK-4](decisions/ink.md) | The pen's colour and size picker gets extra thought | In force | 2026-10-04 |
| [INK-5](decisions/ink.md) | Pen gestures are on, with care | In force | 2026-10-09 |
| [INK-6](decisions/ink.md) | The still-press tip ring is off | In force | 2026-10-09 |
| [INK-7](decisions/ink.md) | Key map v2 is accepted | In force | 2026-10-09 |
| [INK-8](decisions/ink.md) | The TR-Q rule | In force | 2026-10-09 |
| [INK-9](decisions/ink.md) | Hold to shape | Done | 2026-10-09 |
| [INK-10](decisions/ink.md) | A zoom in the middle of a stroke spends its hold | Done | 2026-10-12 |
| [INK-11](decisions/ink.md) | Before a pen is seen, every finger draws; the palm size rule needs a pen | In force | 2026-10-19 |
| [INK-12](decisions/ink.md) | App shortcuts that work from inside a text field: an allowlist (Save, Save a copy, Settings, ⌘K, Find, Open; Epic 2) | In force | 2026-10-22 |
| [INK-13](decisions/ink.md) | A phone that has never chosen a pen starts with the blue pen, which reads on light and dark pages | In force | 2026-10-23 |

## Editions

Full rows: [`decisions/editions.md`](decisions/editions.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [EDN-1](decisions/editions.md) | Three editions: web (V1), desktop (later) and phone | In force (ADR-0034 still to be written) | 2026-10-09 |
| [EDN-2](decisions/editions.md) | Web is V1: desktop browsers and iPad, browser-only, nothing installed, local, fast, every core job flawless | In force | 2026-10-09 |
| [EDN-3](decisions/editions.md) | Desktop comes later | In force | 2026-10-09 |
| [EDN-4](decisions/editions.md) | Phones get a read-only compact edition | In force | 2026-10-04 |
| [EDN-5](decisions/editions.md) | Phone editing may become V1; research it | In force (research); timing open | 2026-10-09 |
| [EDN-6](decisions/editions.md) | Tablets get the full edition | In force | 2026-10-04 |
| [EDN-7](decisions/editions.md) | The phone edition becomes editable, radically simple | In force; supersedes EDN-4's read-only rule once it ships | 2026-10-11 |
| [EDN-8](decisions/editions.md) | Phone editing takes architecture A, with a designed drawer | In force | 2026-10-11 |
| [EDN-9](decisions/editions.md) | The sample PDF is rewritten for phones | In force | 2026-10-11 |
| [EDN-10](decisions/editions.md) | The phone's rarely used sheets load on demand | In force; amended by EDN-21 for editing code and EDN-25 for the sheets | 2026-10-11 |
| [EDN-11](decisions/editions.md) | Phone editing's foundation (WP1) works through the full edition's gate and presets | In force | 2026-10-11 |
| [EDN-12](decisions/editions.md) | Adding text on phones (WP4): the island steps away while typing and a small Done rides on the keyboard | In force | 2026-10-11 |
| [EDN-13](decisions/editions.md) | Phone ink and highlight (lane B) | In force | 2026-10-11 |
| [EDN-14](decisions/editions.md) | Phone signing and saving (WP6, WP7) | In force; the drawer's closing superseded by EDN-18 | 2026-10-11 |
| [EDN-15](decisions/editions.md) | The phone Library's line names what the phone can do: "Pen, highlight, text and signature on your phone | In force; wording open to the owner | 2026-10-11 |
| [EDN-16](decisions/editions.md) | Two phone tool drawers, the owner picks after an iPhone test | In force; variant choice open to the owner; the close after the arming pulse superseded by EDN-18 | 2026-10-11 |
| [EDN-17](decisions/editions.md) | Editing text on phones (WP5) | In force; the iOS keyboard hand check is the owner's | 2026-10-11 |
| [EDN-18](decisions/editions.md) | The phone tool drawer stays open on a tap | In force | 2026-10-12 |
| [EDN-19](decisions/editions.md) | Office conversion is for desktop and tablet; the phone gets guidance, never the download | In force | 2026-10-19 |
| [EDN-20](decisions/editions.md) | iPad is claimed for Office conversion only after the owner's device check | In force; the check is the owner's | 2026-10-21 |
| [EDN-21](decisions/editions.md) | Phone editing code loads on intent (✎, first selection, form fields), never on idle; amends EDN-10 | In force | 2026-10-24 |
| [EDN-22](decisions/editions.md) | Scan is desktop and tablet in lane L3; the phone's scan is lane L4 | Phone built in EDN-23 | 2026-10-25 |
| [EDN-23](decisions/editions.md) | The phone scans: Scan in the Library dock, a full-screen sheet on the scan core, 2,400 px pages, 40-page cap | Prototype behind `?scan=1` | 2026-10-26 |
| [EDN-25](decisions/editions.md) | The phone's on-demand sheets load on intent (page number, gear, ⋯), never on idle; amends EDN-10 | In force | 2026-10-26 |
| [EDN-24](decisions/editions.md) | The phone's single capsule (reading icons, editing tools, a tray), behind Labs `phone-capsule` | In force behind Labs | 2026-10-26 |
| [EDN-26](decisions/editions.md) | The Text view loads on intent; lease held only while open; the static door stays under 1 KB with the flag off | In force behind Labs | 2026-10-26 |
| [EDN-27](decisions/editions.md) | OCR on the phone starts only from the Text view's scanned-page card; opt-in pack download with its size, one undo step | In force behind Labs | 2026-10-26 |
| [EDN-28](decisions/editions.md) | The first phone stroke after picking Pen or Highlight draws; phone Save a copy shows the success toast | In force; amends EDN-18 | 2026-10-26 |
| [EDN-29](decisions/editions.md) | The phone takes Colophon: brand header, Continue cover, Recent shelf, Open dock; single capsule by default | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |
| [EDN-30](decisions/editions.md) | The phone's Colophon details: Undo and Redo chips beside the tray, Edit text in the capsule, the dock offset, the sample on the shelf | Superseded by DSN-99 for the new app; in `apps/web`: In force | 2026-11-10 |

## Phone work

Full rows: [`decisions/phone-work.md`](decisions/phone-work.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [MOB-1](decisions/phone-work.md) | Forms fill on the phone by a tap, in reading too | In force (built, MOB-5) | 2026-10-14 |
| [MOB-2](decisions/phone-work.md) | Pinch out to see every page | In force (built 2026-10-14; column count and the button's form are the owner's to change). Technique (lane O): the morph completes at 45… | 2026-10-14 |
| [MOB-3](decisions/phone-work.md) | The overview is the phone's place for pages | In force (built 2026-10-14). Technique (lane O): in the overview's lazy chunk (`overview/page-actions.ts`, `tile-press.ts`…) | 2026-10-14 |
| [MOB-4](decisions/phone-work.md) | Desktop pages fixes before the phone uses them | In force (built; MOB-4a) | 2026-10-14 |
| [MOB-4a](decisions/phone-work.md) | How MOB-4 lands (technique, Lane D) | In force | 2026-10-14 |
| [MOB-4b](decisions/phone-work.md) | B7: a press during an overlay's exit reaches the page | In force | 2026-10-14 |
| [MOB-5](decisions/phone-work.md) | How phone form filling is built (MOB-1) | In force | 2026-10-14 |
| [MOB-6](decisions/phone-work.md) | Undo after a phone fill is the standard Undo toast, not the edit island | In force | 2026-10-15 |
| [MOB-7](decisions/phone-work.md) | The overview lands at 3 columns, or 2 for a document of 4 pages or fewer | In force (built 2026-10-15: `overviewColumns()` in `overview-gesture.ts`; the store keeps the pinched count, null until then) | 2026-10-15 |
| [MOB-8](decisions/phone-work.md) | Extract and Split on the phone go to the share sheet only | In force | 2026-10-15 |
| [MOB-9](decisions/phone-work.md) | The overview's resting bar has a visible Select | In force (built 2026-10-15: `OverviewBar.tsx`; the grid is named "Pages, 12 pages") | 2026-10-15 |
| [MOB-10](decisions/phone-work.md) | The title menu's Pages rows follow 01-frame §5: Insert pages from file… and Combine with open documents…; Merge files…… | In force (built: Lane D; Combine with open documents… with one document open asks for files) | 2026-10-15 |
| [MOB-11](decisions/phone-work.md) | The teaching sample becomes Margin No. 07 (TR Kenar), a magazine's press-week folder, one feature per page | In force (building; the owner approves the result) | 2026-10-15 |
| [MOB-12](decisions/phone-work.md) | One source, one file per edition and language | In force (building) | 2026-10-15 |
| [MOB-13](decisions/phone-work.md) | How MOB-11/12 are built (technique, sample lane) | In force | 2026-10-15 |
| [MOB-14](decisions/phone-work.md) | The sample's visual system v2: one night at Cape Ardıç | In force (building) | 2026-10-15 |
| [MOB-15](decisions/phone-work.md) | How MOB-14 is built (technique, sample lane) | In force | 2026-10-15 |
| [MOB-16](decisions/phone-work.md) | Dark reading (a night mode for the page itself): proposed, not built | Open: step 1 (Dim pages) built, MOB-17; step 2 (Dark pages) waits on the owner | 2026-10-15 |
| [MOB-17](decisions/phone-work.md) | How Dim pages is built (MOB-16 step 1; technique, on the lead's recommendation the owner left to the lead) | In force (built) | 2026-10-16 |
| [MOB-18](decisions/phone-work.md) | Phone edit mode scrolls (owner, R21 brief B-9): ✎ opens the edit island with the tool off | In force (built: `mark/bridge.ts` `enterEditing`; `compact-edit.spec.ts` scrolls with one finger before the chip arms Pen) | 2026-10-16 |

## Text editing

Full rows: [`decisions/text-editing.md`](decisions/text-editing.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [TXT-1](decisions/text-editing.md) | An emptied paragraph types in the style it had | In force | 2026-10-12 |
| [TXT-2](decisions/text-editing.md) | The layout never measures text with zero width | In force | 2026-10-12 |
| [TXT-3](decisions/text-editing.md) | Growth room counts what is drawn below, wherever it is drawn | In force | 2026-10-12 |
| [TXT-4](decisions/text-editing.md) | Substitute advances are measured as the written font draws them: whole thousandths of the em, truncated, as… | In force | 2026-10-12 |
| [TXT-5](decisions/text-editing.md) | The paragraph mirror lies on the drawn lines, topmost and hit-testable | In force; the iPhone hand check is the owner's | 2026-10-12 |
| [TXT-6](decisions/text-editing.md) | The mirror's DOM positions are read by counting text, and input acts on the browser's target range | In force | 2026-10-12 |
| [TXT-7](decisions/text-editing.md) | Code 32 is the space whenever the text page reads it as one | In force | 2026-10-12 |
| [TXT-8](decisions/text-editing.md) | Rewritten lines write a real space glyph at every word gap the font can draw | In force | 2026-10-12 |
| [TXT-9](decisions/text-editing.md) | The writer's verification checks the origins of glyphs with ink only | In force | 2026-10-12 |
| [TXT-10](decisions/text-editing.md) | A paragraph is justified however the stretch is made | In force | 2026-10-12 |
| [TXT-11](decisions/text-editing.md) | A line's right edge is its last glyph's advance end | In force | 2026-10-12 |
| [TXT-12](decisions/text-editing.md) | A straight gutter splits columns even when narrower than twice the page's space: at least twice the region's natural… | In force | 2026-10-12 |
| [TXT-13](decisions/text-editing.md) | The rewrap's word gap is the natural gap, never a stretched one | In force | 2026-10-12 |
| [TXT-14](decisions/text-editing.md) | A line is split into blocks only at gaps over 3 × the larger of the page's space and the line's own drawn word space | In force | 2026-10-12 |
| [TXT-15](decisions/text-editing.md) | A rewritten justified line may stretch as far as its paragraph's untouched lines do: the cap is the larger of 1.5 ×… | In force (lane 2 building) | 2026-10-12 |
| [TXT-16](decisions/text-editing.md) | Justified lines write their space glyphs too | In force | 2026-10-12 |
| [TXT-17](decisions/text-editing.md) | A double space reads back as two spaces | In force | 2026-10-12 |
| [TXT-18](decisions/text-editing.md) | The mirror's clipboard, compositions and clicks do not depend on its DOM or the engine | In force | 2026-10-12 |
| [TXT-19](decisions/text-editing.md) | A word wider than its line breaks inside itself, as CSS overflow-wrap: break-word does | In force | 2026-10-12 |
| [TXT-20](decisions/text-editing.md) | The sample's feature page sends the reader through Edit text, never a double-click | In force | 2026-10-22 |
| [TXT-21](decisions/text-editing.md) | Plain letters stand down after a double-click selection until a press or Esc (owner, console r25-dblclick-edit) | In force | 2026-10-23 |
| [TXT-22](decisions/text-editing.md) | The page in view analyses its paragraphs ahead of a click, behind `?textpre=1` | In force behind the flag | 2026-10-23 |
| [TXT-23](decisions/text-editing.md) | A new text box's default colour reads on the page under it (ink black on light, white on dark); a picked colour wins | In force | 2026-10-24 |
| [TXT-24](decisions/text-editing.md) | A paragraph can be moved and given another width: the writer translates, never writes the lines again; one undo step; behind Labs `paragraphFrame` | In force behind Labs | 2026-10-26 |
| [TXT-25](decisions/text-editing.md) | Edit text shows every paragraph's outline (cap 250 per page, off on phones, a setting); behind Labs `paragraphOutlines` | In force behind Labs | 2026-10-26 |
| [TXT-26](decisions/text-editing.md) | The paragraph editor's header and move grip keep off the page's other paragraphs: margin past a neighbouring column, else above or below | In force | 2026-10-26 |
| [TXT-27](decisions/text-editing.md) | A left-aligned paragraph's wrap measure never passes where its own soft-wrapped lines' next words would have fitted | In force | 2026-10-26 |
| [TXT-28](decisions/text-editing.md) | A press in the padding round a paragraph (inside its focus ring, outside the ink) opens it as a press on its nearest run does | In force | 2026-10-27 |
| [TXT-29](decisions/text-editing.md) | The sample's slips promise reflow only where page 3 has room; the overflow header says the run-over once | In force | 2026-10-27 |
| [TXT-30](decisions/text-editing.md) | An edit keeps the gaps, heights, letters and lines it did not touch; hidden layers are no targets | In force | 2026-12-24 |
| [TXT-31](decisions/text-editing.md) | A text box that cannot be written stays open as typed; only its Discard drops it | In force | 2026-12-25 |
| [TXT-32](decisions/text-editing.md) | A paragraph opens only when setting it again leaves its letters in place | In force | 2026-12-25 |
| [TXT-33](decisions/text-editing.md) | Prose set narrower than its box flows in its own measure | In force | 2026-12-25 |
| [TXT-37](decisions/text-editing.md) | A hyphen at a line's end is read as a hyphen everywhere, so its line can be edited | In force | 2026-12-26 |
| [TXT-34](decisions/text-editing.md) | Replace writes Find's matches by paragraph; letters a font lacks come in another face, and it says so | In force | 2026-12-26 |
| [TXT-35](decisions/text-editing.md) | Find sees a word cut at a line's end, whole and with its hyphen as printed | In force | 2026-12-26 |

## Redaction

Full rows: [`decisions/redaction.md`](decisions/redaction.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [RED-1](decisions/redaction.md) | A mark drawn over a redaction after it was applied does not stop the copy (unless flattened: refused, explained) | In force | 2026-10-22 |

## Reference research

Full rows: [`decisions/reference-research.md`](decisions/reference-research.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [ART-1](decisions/reference-research.md) | Reference research learns ideas from open code and public docs; no reverse engineering, no copying (owner) | In force | 2026-10-26 |

## Process

Full rows: [`decisions/process.md`](decisions/process.md).

| Id | Decision | Status | Date |
|---|---|---|---|
| [PRC-1](decisions/process.md) | Browser (e2e) tests run last and never block work | In force | 2026-10-09 |
| [PRC-2](decisions/process.md) | Lanes and the heavy lock | In force | 2026-10-09 |
| [PRC-3](decisions/process.md) | No fixed 3-agent cap | In force; supersedes R12 §7 "at most three" and PLAN O-7. **Mode in force from 2026-10-10: Normal, started low** (2–3 agents; the lead…) | 2026-10-09 |
| [PRC-4](decisions/process.md) | Commits: Conventional Commits with a header of at most 100 characters and a lower-case subject, using the session's… | In force | 2026-09-26, restated 2026-10-09 |
| [PRC-5](decisions/process.md) | Two branches per project: dev and main | In force; its part on `main` superseded by PRC-49 | 2026-10-09, restated 2026-10-10 |
| [PRC-6](decisions/process.md) | Language: the owner is addressed in Turkish | In force | 2026-10-09 |
| [PRC-7](decisions/process.md) | No new dependencies | In force; its dependency rule superseded by PRC-37 for the new app | 2026-09-26 on |
| [PRC-8](decisions/process.md) | Mechanical work on a lighter model | In force | 2026-10-09 |
| [PRC-9](decisions/process.md) | Each deploy ends with an owner task script for the iPad | In force | 2026-10-09 |
| [PRC-10](decisions/process.md) | Work moves to production without delay | In force | 2026-10-04 |
| [PRC-11](decisions/process.md) | Bundle gates are not raised to fit a change (the compact growth cap moved to compactSession, PF-23) | In force | 2026-10-10 |
| [PRC-13](decisions/process.md) | The family | In force | 2026-10-10 |
| [PRC-12](decisions/process.md) | Push a verified merge promptly | In force | 2026-10-10 |
| [PRC-14](decisions/process.md) | Motion e2e tests read the animation's clock, not frames | In force | 2026-10-11 |
| [PRC-15](decisions/process.md) | An e2e test that counts network fetches counts them at a server, not with page.route | In force | 2026-10-12 |
| [PRC-16](decisions/process.md) | The UI face's preload matches the engine's font fetch mode, so every engine fetches the file once | In force | 2026-10-12 |
| [PRC-17](decisions/process.md) | Work lands through pull requests, authored by the owner | In force | 2026-10-16 |
| [PRC-18](decisions/process.md) | What a pull request carries (R21 brief B-15) | In force | 2026-10-16 |
| [PRC-19](decisions/process.md) | settled() reads rest across a frame | In force | 2026-10-16 |
| [PRC-20](decisions/process.md) | What the first paint loads, and how a growth is traced (R22 bundle lane, C-9 B1/B3) | In force | 2026-10-17 |
| [PRC-21](decisions/process.md) | An e2e wait names the condition it stands for, never a fixed pause | In force | 2026-10-17 |
| [PRC-22](decisions/process.md) | One copy of the tiny helpers; dead exports go; observers and listeners audited (R22 X1–X3) | In force | 2026-10-17 |
| [PRC-23](decisions/process.md) | Model routing for agent lanes (owner) | Superseded by PRC-39 for now; was: In force | 2026-10-17 |
| [PRC-24](decisions/process.md) | Recto runs itself; the owner is the board | Superseded by PRC-39 for now; was: In force; the "unattended cycles never dispatch a deploy" part superseded by PRC-31 | 2026-10-18 |
| [PRC-25](decisions/process.md) | Minor quality changes ship without asking; major ones wait for the owner | In force; "owner deploys" part superseded by PRC-31 (visible features and redesigns still wait) | 2026-10-20 |
| [PRC-26](decisions/process.md) | The Office package in CI and the deploy: cached fetch, a required-package build, a 100 MB file gate, its own e2e job | In force | 2026-10-21 |
| [PRC-27](decisions/process.md) | Company reports in English; one small HQ improvement a day | In force | 2026-10-21 |
| [PRC-28](decisions/process.md) | Major work runs as epics; deep cycles, heartbeats and lane-sized check-ins; a daily fresh-eyes check | Superseded by PRC-39 for now; was: In force | 2026-10-21 |
| [PRC-29](decisions/process.md) | Agent skills adopted as our own texts (lean-change, verify-before-done, root-cause); Graphify skipped | In force | 2026-10-21 |
| [PF-20](decisions/process.md) | The service worker registers after the first page has rendered, or 5 s after the Library shows | In force | 2026-10-22 |
| [PF-50](decisions/product.md) | A mark keeps the look it came with when only its words or a note's place change; our notes have a look of ours | In force | 2026-12-26 |
| [PF-51](decisions/product.md) | A file that opens with a password is saved with it, and with its restrictions; asked only where it cannot be | In force | 2026-12-26 |
| [PF-55](decisions/product.md) | OCR by tesseract.js from our origin on first use; uneven light evened; a few misplaced words left out | In force | 2026-12-27 |
| [PF-56](decisions/product.md) | A smaller copy: a save's bytes, pictures at 180 dpi and quality 75, a worker per job; the place is asked for last | In force | 2027-01-02 |
| [PF-58](decisions/product.md) | A page photographed on its side is read at the other turns, and turned to the one read well, in one step | In force | 2027-01-02 |
| [PF-59](decisions/product.md) | A cropped page is drawn by a clipped render of its own; what a crop hides is not selected, found or pressed | In force | 2027-01-02 |
| [PF-60](decisions/product.md) | A photographed page is laid straight before it is read, and its columns are found | In force | 2027-01-02 |
| [PRC-30](decisions/process.md) | The media clips record the Library's aura holding still, so a GIF's size no longer follows the capture's timing | In force | 2026-10-25 |
| [PRC-31](decisions/process.md) | Deploys are the CEO's: dispatched whenever develop is green and ahead of live, result checked within the hour | In force | 2026-10-25 |
| [PRC-32](decisions/process.md) | Pace x2 this week: up to 10 agents at once, a deep cycle hires 4 build and 2 research lanes | Superseded by PRC-39 for now; was: In force | 2026-10-25 |
| [PRC-33](decisions/process.md) | Deep cycles research big companies' moves; the console keeps two ranked lists (improvements, big moves); briefs carry visuals and live in an expandable HQ | Superseded by PRC-39 for now; was: In force | 2026-10-25 |
| [PRC-34](decisions/process.md) | Workflow skills from our own lessons: repo-gates, decision-rows, merge-queue, hq-report; no external skill adopted | In force | 2026-10-26 |
| [PRC-35](decisions/process.md) | Every lane measured, every failure a lesson row; no model below the builder tier; effort chosen per task | Superseded by PRC-39 for now; was: In force | 2026-10-31 |
| [PRC-36](decisions/process.md) | CI runs once per pull request: pushes run it only on develop and main | In force | 2026-11-11 |
| [PRC-37](decisions/process.md) | `apps/web` frozen; new work in `apps/recto` and `packages/app-core`; `recto2:` keys; dependencies there with a row | In force | 2026-12-10 |
| [PRC-38](decisions/process.md) | PRs and develop run `pr.yml` (one `ok` job); old suite and engine matrix on main and by hand; README out of link check | In force | 2026-12-10 |
| [PRC-39](decisions/process.md) | Owner decides taste, lead technique; one maker per lane; owner sees changes first; HQ, heartbeats, metrics retired | In force | 2026-12-10 |
| [PRC-40](decisions/process.md) | The restart's working system: `docs/restart/working.md`, the `maker` agent, old operating docs kept as record | In force | 2026-12-10 |
| [PRC-41](decisions/process.md) | Every push to `develop` deploys; old app at the root, new app under `next/` with a build stamp; media by hand | Superseded by PRC-49 | 2026-12-10 |
| [PRC-42](decisions/process.md) | Until Saturday 2026-12-12 07:00 the budget is the lead's within reason; lanes of a wave are proven together before the next | Ended early by PRC-44 | 2026-12-10 |
| [PRC-43](decisions/process.md) | One unmerged visible lane at a time at `preview/`, pushed there by the lead; shares `recto2:` storage with `next/` | In force; its own storage once there is a release (PRC-50) | 2026-12-10 |
| [PRC-44](decisions/process.md) | The budget window is closed: one or two agents at a time, reviews only for risky changes | In force; amended by PRC-45 | 2026-12-10 |
| [PRC-45](decisions/process.md) | The owner looks in batches: visible work merges after the lead's look and one design critique; at most three agents; the lead sets each big step | In force; amended by PRC-46 | 2026-12-11 |
| [PRC-46](decisions/process.md) | The limit is shared: one or two lanes; the lead's own look before a merge, a review only for storage, save and the engine seam; visible work is decided in writing before it is built | In force | 2026-12-11 |
| [PRC-47](decisions/process.md) | A typed signature is drawn in one OFL face, Hurricane (39 KB woff2), loaded when the sign card opens | In force | 2026-12-12 |
| [PRC-48](decisions/process.md) | Connected work by the lead in a line; at most one agent, for independent work; smoke in five shards | In force; the number of agents amended by PRC-51 | 2026-12-22 |
| [PRC-49](decisions/process.md) | `develop` is the one branch and is live; a release is a tag made by hand; every build carries its licences | In force; branches and deploy superseded by PRC-50 | 2026-12-24 |
| [PRC-50](decisions/process.md) | `main` is the released app at the root; `develop` at `next/` with its own storage; the old app at `old/` | In force | 2026-12-24 |
| [PRC-51](decisions/process.md) | A maker's context is kept for an hour; at most two makers at once; reviews before the polish | In force | 2026-12-25 |
| [PRC-52](decisions/process.md) | The next release is built on a branch of its own while `develop` waits for the release; a preview always has its own storage | In force | 2026-12-26 |

## Foundations (ADR titles)

Technical decisions, listed for completeness. Each ADR holds the detail.

| ADR | Decision | Date | Status |
|---|---|---|---|
| [0001](../adr/0001-license.md) | Apache-2.0; permissive dependencies only | 2026-09-26 | Accepted; amended by 0035 |
| [0002](../adr/0002-engine-stack.md) | PDFium in a worker renders and edits; pdf-lib assembles | 2026-09-26 | Accepted |
| [0003](../adr/0003-frontend-stack.md) | Vite, TypeScript, pnpm, React 19 with the React Compiler | 2026-09-26 | Accepted |
| [0004](../adr/0004-hosting-and-isolation.md) | Static hosting on GitHub Pages, workers, no cross-origin isolation | 2026-09-26 | Accepted; amended by 0035 (isolation after the Office package is installed) |
| [0005](../adr/0005-virtual-document-model.md) | Virtual document model; bytes produced once at export | 2026-09-26 | Accepted |
| [0006](../adr/0006-branching-and-versioning.md) | `main` releasable, `develop` integration, Conventional Commits | 2026-09-26 | Accepted (see PRC-5) |
| [0007](../adr/0007-delivery-targets.md) | Web first, desktop as escalation path | 2026-09-26 | Accepted; to be amended by ADR-0034 (EDN-1) |
| [0008](../adr/0008-qpdf-deferred.md) | qpdf built from source, behind `PdfPlumber` | 2026-09-26 | Done |
| [0009](../adr/0009-headless-primitives.md) | Base UI for dialogs, menus, popovers and more | 2026-09-27 | Accepted |
| [0010](../adr/0010-i18n-and-pwa.md) | Paraglide i18n; vite-plugin-pwa offline | 2026-09-27 | Accepted |
| [0011](../adr/0011-engine-hosting-for-content-editing.md) | Own PDFium worker with raw access | 2026-09-27 | Accepted |
| [0012](../adr/0012-ocr-hosting-and-language-packs.md) | Tesseract, self-hosted, opt-in language packs | 2026-09-28 | Accepted |
| [0013](../adr/0013-signature-validation-and-signing.md) | Validation on open that never says "valid"; PAdES-B signing | 2026-09-28 | Accepted |
| [0014](../adr/0014-recipe-format.md) | Batch recipe JSON format | 2026-09-28 | Accepted |
| [0015](../adr/0015-product-name.md) | The product name is Recto | 2026-10-01 | Accepted (owner) |
| [0016](../adr/0016-addresses-and-migration.md) | Portfolio root on github.io, project paths, migration | 2026-10-01 | Accepted (owner); custom domain later (PRD-4) |
| [0017](../adr/0017-versioning-and-releases.md) | `1.0.0-beta.N` first | 2026-10-01 | Accepted; the beta tag waits for the owner (PRD-1); PLAN DOC-5 proposes an amendment |
| [0018](../adr/0018-variable-width-ink.md) | Variable-width ink as a standard Ink annotation | 2026-10-01 | Accepted |
| [0019](../adr/0019-document-modes.md) | Home as a view; Read or Edit; Arrange as a view | 2026-10-03 | §2–§5 superseded by ADR-0029 |
| [0020](../adr/0020-paragraph-text-editing.md) | Paragraph editing Tier B; no reflow | 2026-10-03 | Accepted (owner) |
| [0021](../adr/0021-one-highlighter-lasso-palette.md) | One Highlighter, a lasso for every kind, one palette | 2026-10-03 | Accepted (owner); §4 superseded by ADR-0023 |
| [0022](../adr/0022-recto-glass-design-language.md) to [0028](../adr/0028-accessibility-gates-expressive-ui.md) | The Recto Glass language: layers, colour, glass, light, motion, type, accessibility | 2026-10-04 | Accepted (owner) |
| [0029](../adr/0029-viewing-markup-and-lock.md) | Viewing with targeted acts, one Markup state, Lock, Pages grid | 2026-10-04 | Accepted (owner) |
| [0030](../adr/0030-can-change-guard.md) | `canChange(id, act)`; Lock enforced in `commit()` | 2026-10-04 | Accepted (owner) |
| [0031](../adr/0031-size-class-shell.md) | Size-class shell: top strip, dock, sidebar, sheets, page pill, Library | 2026-10-04 | Accepted (owner) |
| [0032](../adr/0032-saving-restore-history.md) | Save in place, snapshots on the device, visible Undo | 2026-10-04 | Accepted (owner) |
| [0033](../adr/0033-compact-edition.md) | Full app on desktops and tablets; read-only compact edition on phones | 2026-10-04 | Accepted (owner) |
| [0034](../adr/0034-editions.md) | Editions: full app on desktops and tablets, the phone edition editable since EDN-7, desktop later; amends 0033 and 0007 | 2026-10-17 | Accepted (records EDN-1 to EDN-3, EDN-7) |
| [0035](../adr/0035-on-device-office-conversion.md) | On-device Office to PDF: LibreOffice pinned and served from our origin, on consent, isolation by our service worker; amends 0001 and 0004 | 2026-10-20 | Accepted (records PRD-18, EDN-19) |
