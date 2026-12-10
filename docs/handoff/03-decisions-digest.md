# Handoff 03: decisions digest

**Purpose.** The decision history of Recto, compressed, for the lead who restarts the project under a
redesign. The sources are `docs/process/decisions.md` (index, 351 rows) and
`docs/process/decisions/<area>.md` (full rows); open an area file only for the row you need. The
source of a row wins over this digest. Date of digest: 2026-12-10. The last recorded decision is
2026-11-11 (DSN-98, PRC-36).

**Brief for the restart (from the owner, as relayed).** A full redesign: new brand (new typeface, a
wordmark logo set in it, sky-blue palette), new design system, probably a new UI shell. All past
design rules are set aside; new dependencies may be allowed; old decisions can be revisited. The
current "Colophon" look (dark, lime, smoked glass) is thrown away. A starting artefact exists:
`docs/handoff/brand-lab.html` (a type and colour specimen sheet, twelve candidate faces, sky-blue
ramps, a live preview with a glass bar over a sky).

**Tags used below.**

- **KEEP**: behaviour, technical or privacy rule; survives a redesign.
- **VOID?**: visual or brand-specific; likely void under the redesign. The new lead confirms each with the owner or settles it by supersession (section 6).
- **REVISIT**: a rule that constrains the restart (dependencies, bundle gates, glass tiers, process weight); decide it consciously, do not inherit it silently.

Nothing in the repo records the new brief yet. The first act of the new lead is to write it down
(section 6, row N-1).

---

## 1. Product intent (non-visual; likely still valid)

**What Recto is.** A free, open-source (Apache-2.0, ADR-0001) PDF editor that runs entirely in the
browser, never uploads a file, and treats PDF editing as one coherent document workspace rather
than a grid of single-purpose tools (`docs/VISION.md`). The market gap it targets: hosted SaaS
uploads your file and gates it; open-source toolkits are broad but tool-grid UX with weak text
editing and forms.

**Who for.** Anyone with a PDF job (read, mark up, fill and sign, rearrange, combine, compress,
redact, convert), on a desktop browser or an iPad first, on a phone second. The owner (a solo maker,
Turkish speaker, "edk.") is the board; the lead session runs the project.

**Principles that are not about style (likely still valid):**

1. **Local first, always.** No backend, no telemetry, no analytics, no account, in every edition
   (PRD-12, ADR-0004). Strict CSP (`connect-src 'self'`). "Provable privacy" is the thesis; the
   frame says "On this device" (DSN-92, visual form VOID?).
2. **Browser-only, static hosting on GitHub Pages**, URL stays on github.io for now (PRD-4, ADR-0016).
   No SharedArrayBuffer by default (ADR-0004); the one exception is isolation by our own service
   worker once the Office package is installed (ADR-0035).
3. **Open source**, permissive dependencies only (ADR-0001). Reference research learns ideas from
   open code and public docs, never reverse engineers or copies (ART-1).
4. **Correctness over feature count; honest UI.** Redaction truly removes content (RED-1); a
   substituted font, a repaired file or a compression that gains nothing is told before commit.
5. **One workspace, not forty tools.** Virtual document model, bytes produced once at export,
   undo across everything (ADR-0005, ADR-0032).
6. **Editions, one build, no fork** (EDN-1): *web* (V1) is desktop browsers and tablets with the full
   app (EDN-2, EDN-6); *phone* is a compact edition, editable since EDN-7 (pen, highlight, text, edit
   text, signature, forms, a page overview; ADR-0034); *desktop* (a wrapper) comes later (EDN-3).
   **Desktop and tablet come first.**
7. **Presentable first** (PRD-6): finish the look, motion and core use before rare features.
8. **Only the owner declares V1 / "beta v1"** (PRD-1, ADR-0017). Nothing is tagged before the word.
9. **No monetisation friction**: no quotas, upsells, watermarks (VISION principle 6).
10. **Languages:** English and proper Turkish (Paraglide, ADR-0010), Turkish copy rules DSN-74.
11. **Offline PWA**, documents kept on device with Recents for 30 days / 500 MB (PRD-8, ADR-0010).

**Non-goals** (VISION): server-side processing, certified PDF/A, cloud collaboration, PDF to Office,
native apps. Office to PDF exists on desktop and tablet only, on consent, on device (PRD-18).

**Engine stack** (ADR-0002, ADR-0011): PDFium in a worker (own raw access) renders and edits; pdf-lib
assembles; qpdf from source for repair; Tesseract for OCR (ADR-0012); LibreOffice WASM for Office
(ADR-0035). Frontend (ADR-0003): Vite, TypeScript, pnpm workspaces, React 19 + React Compiler,
Zustand, CSS Modules + tokens, Base UI headless primitives (ADR-0009), Paraglide. **REVISIT**: with
dependencies open again, none of these is sacred, but the PDFium worker and the document model are
the product's value; the UI stack is replaceable.

---

## 2. Decision areas

Ids with a one-line gist and a tag. Runs of rows with one tag are grouped. "Behind Labs" means a
feature flag toggled in a Settings panel (DSN-82).

### 2.1 Product (PRD, PF, RED, ART)

| Ids | Gist | Tag |
|---|---|---|
| PRD-1 | Only the owner declares V1 / beta v1 | KEEP |
| PRD-2, PRD-14 | Each extra feature measured; owner marks V1 or later; W0-q findings assigned to waves | KEEP |
| PRD-3 | VoiceOver and extra accessibility not V1 requirements; ADR-0028 CI gates still apply | REVISIT |
| PRD-4 | URL stays on github.io; no custom domain | REVISIT (new brand may want a domain) |
| PRD-5 | The name is Recto; "Recto PDF" descriptor; trademark search is the owner's call | KEEP (name), the Dengeli R mark and lowercase wordmark are VOID? (see DSN-11) |
| PRD-6 | Presentable first | KEEP |
| PRD-7, PRD-8 | Documents open unlocked (signed/restricted still locked); kept on device | KEEP |
| PRD-9 | No on-device model dependency for now | REVISIT |
| PRD-10, PRD-15, PRD-16 | Flashback moved after V1 unless easy; dictation after V1 | KEEP |
| PRD-11 | Paragraph text editing Tier B built (no cross-page reflow) | KEEP |
| PRD-12 | No telemetry, analytics or account, ever | KEEP |
| PRD-13, PRD-17 | Open PLAN questions O-1..O-9; sidebar-over-page parked until large-screen test | KEEP (open) |
| PRD-18, PRD-20, PRD-21, PRD-22, PRD-27 | Office to PDF: LibreOffice WASM on consent, ~70 MB package served from our origin, remove in Settings, warm-up; flag switch is the owner's. The first dependency exception | KEEP; REVISIT as precedent for how to admit big deps |
| PRD-19, PRD-24, PRD-25, PRD-28, PRD-30 | Text, Markdown (small own parser, GFM tables), images to PDF; Print | KEEP |
| PRD-23, PRD-29, PRD-39, PRD-40 | Command palette reads a rule grammar, then sentences (the "intent bar", Turkish and English, chained, previewed, no model); palette empty state; Save a copy takes a request | KEEP |
| PRD-26 | A failed edition chunk retries, then reloads once, then a static Reload screen | KEEP |
| PRD-31, PRD-32, PRD-33 | OS "Open with"; browser autofill hints; bookmarks from headings | KEEP |
| PRD-34, PRD-35, PRD-36 | Camera scan, Text view and engine block model (prototypes / Labs) | KEEP (behind flags) |
| PRD-37, PRD-38, PRD-41 | "My info" local profile, optional PBKDF2+AES-GCM lock, UI chip (Labs) | KEEP |
| PRD-42 | Dark only: theme setting, light theme and `theme.js` removed | VOID? (new palette; owner decides light/dark) |
| PF-18, PF-19, PF-21, PF-22, PF-24, PF-25, PF-26 | Parked sources, 4 MP read bitmap cap, lazy sheets, WebKit RGBA pixels, engine starts at idle with render priority, native zlib tried and removed, second worker measured and not built | KEEP |
| PF-23 | Phone size gate measures a read session (`compactSession`), 1 % growth cap | REVISIT |
| RED-1 | A mark drawn over a redaction after apply does not stop the copy | KEEP |
| ART-1 | Learn from open code and public docs only | KEEP |

### 2.2 Editions (EDN)

| Ids | Gist | Tag |
|---|---|---|
| EDN-1, EDN-2, EDN-3, EDN-6 | Three editions, web is V1 (desktop and iPad, browser-only), desktop later, tablets get the full edition | KEEP |
| EDN-4, EDN-5 | Phone read-only; phone editing researched | superseded by EDN-7 |
| EDN-7, EDN-8 | Phone becomes editable, "radically simple"; architecture A (edit island plus a designed drawer) | KEEP (behaviour); drawer look VOID? |
| EDN-9 | Sample PDF rewritten for phones | KEEP |
| EDN-10, EDN-21, EDN-25, EDN-26 | Phone code and sheets load on intent, never idle | KEEP |
| EDN-11, EDN-12, EDN-13, EDN-14, EDN-17, EDN-28 | Phone editing work packages: gate and presets, text adding, ink, signing and saving, text editing, first-stroke rule | KEEP |
| EDN-15, EDN-16, EDN-18 | Library line; two drawer variants; the drawer stays open on a tap | KEEP (EDN-18), rest VOID? |
| EDN-19, EDN-20 | Office conversion desktop and tablet only; iPad claimed after the owner's device check | KEEP |
| EDN-22, EDN-23, EDN-27 | Scan on desktop, tablet and phone (2,400 px, 40 pages); phone OCR from the Text view | KEEP |
| EDN-24 | Phone single capsule (Labs, now default) | VOID? (shell) |
| EDN-29, EDN-30 | Phone takes Colophon: brand header, Continue cover, Recent shelf, Open dock | VOID? |

### 2.3 Design (DSN, plus Q-1..Q-14 and ADR-0022..0028)

The design area is the heaviest and mostly VOID?. Behaviour rows are worth saving.

| Ids | Gist | Tag |
|---|---|---|
| DSN-1 | The visual design system comes first; invisible cleanup in the background | KEEP (as ordering) |
| DSN-2, DSN-4, DSN-8, DSN-12, DSN-14, DSN-20, DSN-26, DSN-29, DSN-30, DSN-49 | "Recto Glass": content solid, controls glass; five tiers M1..M5; floating pieces; size scale; hairline gloss; separate top-strip pieces | VOID? (REVISIT if the new system keeps glass) |
| DSN-3, DSN-16, DSN-17, DSN-19, DSN-79, DSN-80, DSN-83, DSN-88, DSN-90 | Colour: one lime `#c8fb3d`, selection blue `#4e61ed`, lime selection and focus, APCA text ladder; Fener retired | VOID? |
| DSN-5, DSN-15, DSN-24, DSN-94 | Aurora light, reader glow, background light, Home's static beam | VOID? |
| DSN-6, DSN-89, DSN-95 | Inter Recto, Phosphor outline to fill, serif titles, Colophon scale, icon sizes | VOID? (new typeface); Phosphor outline-to-fill idea REVISIT |
| DSN-7, DSN-22 | Original concept approved (labelled dock, lime fills, Phosphor); grain is not banned (option B) | VOID? / see taste history |
| DSN-9, DSN-23, DSN-25, DSN-27, DSN-52 | Pop-ups fit; Settings opens in the centre; fewer, flatter controls, one layer of navigation; no empty-action rows; QA read-through rules | KEEP |
| DSN-10 | Pages grid selection follows Photos | KEEP |
| DSN-11 | Brand in the app: mark on tab, favicon, PWA icons (logo a2) | VOID? (new logo) |
| DSN-13, DSN-28 | Library title; "Made by edk." credits line at About's foot | VOID? |
| DSN-21 | Accessibility gates A-1..A-24 as CI gates | KEEP |
| DSN-31, DSN-32, DSN-33, DSN-34, DSN-35, DSN-36, DSN-37, DSN-38, DSN-39, DSN-41, DSN-43, DSN-50, DSN-51, DSN-53, DSN-55, DSN-56, DSN-57 | Phone Library, split top, scroll-edge fade, menus growing out of buttons, one sheet language, sheet build, owner's phone choices | VOID? (the interaction idea "menus for commands, one sheet for everything else" in DSN-53 is KEEP) |
| DSN-40, DSN-42, DSN-45 | Already superseded | dead |
| DSN-44, DSN-61, DSN-62, DSN-65 | Find: keeps a found word in sight, outranks page facts, shows where, find map | KEEP (hit colour lime is VOID?) |
| DSN-46, DSN-47, DSN-48, DSN-54, DSN-68, DSN-76 | One place per command, language in Settings, text that does not help leaves the screen, said once, a visible Tools entry | KEEP |
| DSN-58, DSN-70, DSN-73, DSN-77 | `aria-modal` on sheets; stale Undo toasts collapse; Form Tab does not trap; success toast clears earlier errors | KEEP |
| DSN-59, DSN-63, DSN-64, DSN-66, DSN-67, DSN-71, DSN-72 | Prototypes behind flags: grouped palette, page strip, open-in-light, Continue card, save receipt, labels that bloom, margin map | VOID? (revisit as ideas) |
| DSN-60 | Reading zoom stays uncapped on laptops (owner declined a cap) | KEEP |
| DSN-69, DSN-75, DSN-78, DSN-81 | Reading selection bar offers Highlight; Fill and sign bar; Scan as Library launcher; upright stamps on rotated pages | KEEP (81 is correctness) |
| DSN-74 | Turkish copy rules: siz in sentences, bare imperatives on controls, past passives in history | KEEP |
| DSN-82 | Labs panel in Settings toggles every feature flag | KEEP |
| DSN-84 | Text view reading surface (`--reader-*` themes at 7:1) | KEEP (values VOID?) |
| DSN-87, DSN-93, DSN-93a | Masa desk then Colophon Home replaces the Library | VOID? |
| DSN-91, DSN-92 | Capsule shows glyphs, not words; "On this device" status | VOID? (the privacy-as-status idea is KEEP) |
| DSN-98 | No about page; README is the only presentation | REVISIT (owner's view may differ for a new brand) |

**Quality bar `docs/design/redesign-2026-10/quality-bar.md`, Q-1..Q-14**, written from the owner's
2026-10-04 "faults must not reach the product" note. Engineering-flavoured, mostly KEEP as test
ideas even if the visuals change: Q-1 no texture that renders wrong and no banding; Q-2 glass rests
crisp; Q-3 one backdrop root; Q-4 no glass in glass; Q-5 small moving parts never blur; Q-6 a shape
changes through its own geometry; Q-7 sheets, bars and menus move by transform only; Q-8 text is set
once and stays sharp (weights amended by DSN-89); Q-9 one control system (capsule buttons amended
by DSN-89); Q-10 motion calm, interruptible, idle at rest; Q-11 budgets; Q-12 drawing is code;
Q-13 screens are pinned; Q-14 states are complete. Q-2..Q-5, Q-7 are REVISIT (glass-specific).

**ADRs 0022-0028** (the Recto Glass language: layers, one lime, five glass densities, aurora, springs,
type and icons, accessibility gates): VOID? except 0026 (springs, no library) and 0028 (gates) which
are KEEP in spirit. `docs/design/redesign-2026-10/language.md` and `components/` are the specs of
the old system; archive when the new one lands.

### 2.4 Glass (GLS)

All of it exists to serve the old look. Treat the whole area as **VOID?** and **REVISIT** the cost
ideas if glass returns.

| Ids | Gist | Tag |
|---|---|---|
| GLS-1, GLS-5, GLS-6 | Glass lab beside the app; GPU glass draws on change only; cost measured headless | REVISIT |
| GLS-2, GLS-3, GLS-10, GLS-13 | Three tiers that degrade honestly (CSS, Chromium lens, WebGL2); SDF optics; softened cost ladder; who gets GPU glass | REVISIT |
| GLS-4, GLS-12, GLS-14, GLS-15, GLS-18 | Masks not clip-path for backdrop layers; how GPU glass is built; legibility floor; blur at 0.8 sigma | REVISIT |
| GLS-7, GLS-8, GLS-11, GLS-19, GLS-20, GLS-21, GLS-22, GLS-23, GLS-25 | Owner's direction (layered GPU glass over CSS+), fixed tone to theme, soft rim, one glass standard, glass buttons | VOID? |
| GLS-9, GLS-16, GLS-17, GLS-24, GLS-27 | Superseded or amended | dead |
| GLS-26 | One overlay scroll bar for every scroller | VOID? (REVISIT the idea) |

### 2.5 Motion (MOT)

Mostly behaviour and engineering, so mostly KEEP.

| Ids | Gist | Tag |
|---|---|---|
| MOT-1 | Springs on platform routes, no animation library, under 3 KB | KEEP / REVISIT (libraries may now be allowed) |
| MOT-2, MOT-3, MOT-5, MOT-9 | Shape changes animate; things come out of and go back into their triggers; one container transform; popups come out of the box | KEEP |
| MOT-4 | Rest is still: nothing loops in a document view | KEEP |
| MOT-6, MOT-11, MOT-17 | Owners of shared motion; a shortcut forgets the last press; keys during a view change go where focus is going | KEEP |
| MOT-7 | Scrims dim, never blur | VOID? |
| MOT-8, MOT-13, MOT-14, MOT-15 | WebKit liquid motion; compositor-only growth and morph | KEEP (technique) |
| MOT-10 | Mouse press scale 0.96 | VOID? (taste) |
| MOT-12 | Motion that never stutters: paint-cost rules (moving glass arrives solid) | KEEP (the rule), REVISIT (glass) |
| MOT-16 | Phone chrome hides and returns on a spring the scroll starts | KEEP |
| MOT-18 | Every spatial move is a spring that keeps its speed (preset, retarget, velocity) | KEEP |
| MOT-19 | A press-started move may overshoot about 3 percent ("very slight bounce, noticeable but calm") | KEEP (taste signal) |

### 2.6 Ink (INK)

| Ids | Gist | Tag |
|---|---|---|
| INK-1 | One Highlighter, a lasso for every kind, one ink palette; variable-width ink is a standard Ink annotation (ADR-0018, ADR-0021) | KEEP |
| INK-2, INK-3, INK-4 | Pens stay in the dock; the ink strip is its own piece; the colour and size picker "modern and Apple-like" | KEEP (placement), look VOID? |
| INK-5, INK-6, INK-9, INK-10, INK-11 | Pen gestures; no still-press ring; hold to shape; zoom mid-stroke; fingers draw until a pen is seen | KEEP |
| INK-7, INK-8, INK-12 | Key map v2; the TR-Q rule; shortcuts that work in text fields (allowlist) | KEEP |
| INK-13 | Phone default pen is the blue pen (reads on light and dark pages) | VOID? |

### 2.7 Phone work (MOB)

| Ids | Gist | Tag |
|---|---|---|
| MOB-1, MOB-5, MOB-6 | Forms fill by a tap, in reading too; how built; undo is the standard toast | KEEP |
| MOB-2, MOB-3, MOB-7, MOB-9 | Pinch out to the page overview; overview is the page place; 3 columns (2 for 4 pages or fewer); visible Select | KEEP |
| MOB-4, MOB-4a, MOB-4b, MOB-10 | Desktop pages fixes first; a press during an overlay exit reaches the page; title menu Pages rows | KEEP |
| MOB-8 | Extract and Split on the phone go to the share sheet | KEEP |
| MOB-11, MOB-12, MOB-13, MOB-14, MOB-15 | The teaching sample becomes "Margin No. 07" magazine (one source file per edition and language), visual system v2 "one night at Cape Ardic" | KEEP (sample content), brand-colour parts VOID? |
| MOB-16, MOB-17 | Dim pages built; Dark pages (page itself) waits on the owner | KEEP / open |
| MOB-18 | Phone edit mode scrolls: the pencil opens the island with the tool off | KEEP |

### 2.8 Text editing (TXT)

All **KEEP**: engine and layout correctness, independent of look.

TXT-1 style of an emptied paragraph; TXT-2 never measure at zero width; TXT-3 growth room; TXT-4
substitute advances (whole thousandths, truncated); TXT-5, TXT-6, TXT-18 the paragraph mirror
(DOM over drawn lines, range counting, clipboard and compositions independent of the engine);
TXT-7, TXT-8, TXT-16, TXT-17 spaces (code 32, real glyphs, justified lines, double spaces);
TXT-9 writer verification; TXT-10, TXT-11, TXT-13, TXT-14, TXT-15 justification, line edges, gaps
and caps; TXT-12 gutters split columns; TXT-19 over-wide words break; TXT-20 sample feature page
uses Edit text; TXT-21 plain letters stand down after a double-click selection; TXT-22 pre-analysis
(`?textpre=1`); TXT-23 new text colour reads on the page under it (black on light, white on dark);
TXT-24 move and re-width a paragraph (Labs `paragraphFrame`); TXT-25 outlines (Labs); TXT-26 editor
header keeps off neighbours; TXT-27 wrap measure; TXT-28 press in padding opens the paragraph;
TXT-29 the sample's slips promise reflow only where room exists. ADR-0020: Tier B, no reflow.

### 2.9 Process (PRC, plus PF-20)

| Ids | Gist | Tag |
|---|---|---|
| PRC-1 | Browser (e2e) tests run last and never block work | KEEP |
| PRC-2, PRC-3, PRC-32 | Lanes and the heavy lock; no fixed agent cap (modes Burst/Normal/Safe); pace x2 (up to 10 agents) | REVISIT |
| PRC-4 | Conventional Commits, header at most 100, lower-case subject | KEEP |
| PRC-5, PRC-17, PRC-18, PRC-36 | `develop` is dev, `main` for owner releases; one PR per lane, merge commit never squash, authored by the owner, PR body format; CI once per PR | KEEP (see 4) |
| PRC-6, PRC-27 | Owner addressed in Turkish; docs, code, commits, HQ reports in English | KEEP |
| PRC-7 | No new dependencies (and no model name in repo) | REVISIT (relaxed by the brief) |
| PRC-8, PRC-23, PRC-35 | Model routing: judge decides, builder builds, reader reads; effort per task; no model below builder | REVISIT (see 4) |
| PRC-9, PRC-10, PRC-12, PRC-31 | Deploy ends with an iPad task script; work reaches production promptly; push a verified merge; deploys are the CEO's whenever develop is green | KEEP |
| PRC-11 | Bundle gates not raised to fit a change | REVISIT (gates in `tools/qa/bundle-budget.json`; firstPaint 120 KB, editor 900 KB, compact 320 KB) |
| PRC-13 | The family of products: each keeps its character, light is the shared origin | VOID? (family kit follows the old brand) |
| PRC-14, PRC-15, PRC-16, PRC-19, PRC-21 | Test and flake rules (see 5) | KEEP |
| PRC-20, PRC-22 | First paint loads only what it needs; one copy of tiny helpers; audited observers | KEEP |
| PRC-24, PRC-25, PRC-28, PRC-33, PRC-34 | Recto runs itself, the owner is the board; minor ships, major waits; epics and cycles; big-moves research; own workflow skills | REVISIT (see 4) |
| PRC-26 | Office package in CI and deploy | KEEP |
| PRC-29 | Agent skills adopted as our own short texts (lean-change, verify-before-done, root-cause) | KEEP |
| PRC-30 | Media clips record the aura holding still | VOID? |
| PF-20 | Service worker registers after the first page | KEEP |

---

## 3. Owner taste history

This is the most valuable section. The owner writes in Turkish, often by dictation; quotes below
are the repo's English renderings. Dated and IDed where recorded. Where the instruction relays
facts the repo does not record, it is flagged.

**Likes (what survived the owner's review, with why):**

- **2026-10-04, the concept prototype approved** (`specs/redesign.md` §14 item 3; DSN-7): labelled
  dock from medium up, lime fills, "light on the empty Library", Phosphor icons. "Apply all your
  recommendations, professionally." Apple-like quality is the yardstick throughout (INK-4: the pen
  picker "modern and Apple-like"; DSN-37: iOS Preview "is a good reference"; INK-2: "like Apple
  Notes"; DSN-10: selection "follows Photos"; apps like Procreate for the phone).
- **Floating glass over docked bands** (2026-10-10 and 2026-10-11 feedback, DSN-25, DSN-30): "it'd
  be nice if every UI had a glass or floating piece like that"; the sidebar was "too many buttons,
  too nested, not glass; it pushes the app". Top strip "parca parca" (piece by piece, DSN-49).
- **Glass that suits its controls** (R21 B-11, GLS-25: "buttons that suit the glass ... hover and
  click"); **a soft rim** (GLS-22: "a thick line ... it needs a soft falloff"); **one glass standard**
  (GLS-23: "the pen preset menu still wears the old glass"); **a scroll bar worth having**
  (GLS-26: "the point is that it looks elegant and fits the app's style, otherwise there's no point
  in custom"); everywhere, "both in the PDFs and in every menu" (GLS-24).
- **Motion that feels physical**: "a small springy scale" for a press (MOT-10); menus and popups
  "come out of the box" and return into their triggers (MOT-3, MOT-9); a "very slight bounce,
  noticeable but calm" (MOT-19, 2026-10-23); physics motion, "motion-graphics expertise ...
  everything top level" (MOT-18, 2026-10-15); a slow scroll should ease slowly (MOT-16).
- **Tools that stay open** (EDN-18): the drawer "closes as soon as you pick, and you have to open
  the tab again to change the colour etc. That's bad."
- **Calm, composed screens**: the phone Library "the middle feels very empty" (DSN-31); a title
  that "grows both ways as it gets longer" (DSN-37); "superb, not a makeshift drawer" (EDN-8).
- **One place per command; remove repeated text, "everything tidy"** (DSN-46, DSN-52, R21 B-16);
  text that does not help the task leaves the screen.
- **Colophon direction chosen, 2026-11-10** (DSN-89, DSN-91..95, DSN-93, EDN-29, "Owner (A)",
  r33 "directions": option A over others): serif document titles, smoked glass, glyph-only
  capsule, "Privacy is a frame status, not a tagline", Home as Continue object plus shelves of
  covers. Fener (a gradient theme-colour system, 2026-10-31) was tried and retired in the same
  push (DSN-88 then DSN-90, 2026-11-10): "lime is the only accent". The owner also asked for dark
  only (PRD-42): "I never use the light theme" (GLS-27, 2026-10-17).
- **Friendly onboarding aids**: the teaching sample "a small magazine to try every tool on"
  (DSN-50, MOB-11), the Labs panel because "I can't follow URL flags; give me a panel where I tap
  to turn features on and off" (DSN-82, 2026-10-26).
- **Deploying is the CEO's job** (PRC-31): "if you can deploy yourself and it works the same, I
  don't need to tap the workflow; I miss it and can't follow it".

**Rejections and corrections:**

- **Grain on glass (2026-10-04).** The prototype review said (translated) there were "mismatched
  buttons, glass surfaces that break and look grainy, a bottom menu whose animations are broken ...
  they must not be in the main product!" (`quality-bar.md` preamble). The lead turned that into
  "no grain, ever" (Q-1). **Later the owner clarified (2026-10-09, resolved 2026-10-10, DSN-22,
  option B)** that the complaint was a wrong render and banding, not grain as such: "Recto's grain
  ban is a misrecording". Net rule: no texture that renders wrong, no banding; a grain/dither made
  at device resolution is allowed. The mismatched-buttons fault gave Q-9 "one control system".
  Lesson for the new lead: do not generalise a complaint into a ban; ask.
- **The adaptive glass look (2026-10-16, GLS-20).** The owner chose it on a decision page (GLS-7,
  2026-10-15) and then reversed it on device: "it read as glass that keeps changing"; tone is fixed
  to the theme.
- **The sidebar and page tab (2026-10-08/10).** "Too many buttons, too nested, not glass; it pushes
  the app" (DSN-25, DSN-26); "the page tab that opens on the right is a bit big and crude ... it is
  definitely not glass, it should be more glass" (DSN-29).
- **Phone drawer that closes on pick** (EDN-18, 2026-10-12) and **scratchy finger drawing**
  (INK-11, 2026-10-19: iPhone fingers dropped as palms).
- **Capping reading zoom** (DSN-60, 2026-10-22; the same for a smaller default for Markdown): the
  owner "declined: a page opens as it does today and zooms as far as the reader wants".
- **"Overdesigned" HQ console** (L10, 2026-10-31): the owner said usability was bad on a phone
  iframe; a 58-item punch list followed. Rule: design for the host first, critic before publish.
- **Old logo in the colour book** (L11): brand files on `develop` must be checked first.
- **A long About page and the README (2026-11-11, DSN-98).** Recorded: "no product or about page,
  everything is on GitHub"; the standalone about page, its build entry and CI link check were
  deleted; the README is the only presentation (the README claims were also made accurate on
  2026-10-25, PR #127). **The instruction to this digest says the owner rejected a long about page
  and rejected several README attempts, and rejected "AI-slop" aesthetics. Only the about-page
  removal is in the repo; the README rewrites and the slop rejection are not recorded in any
  decision row, charter or lesson I could find.** Source them from the owner before relying on
  them, and record them as new rows (section 6, row N-6).
- **Lessons that read as taste:** research 24 (`docs/research/` note 24 on agent skills) and
  PRC-34 record that third-party design skills risk "generic output" and the general "avoid slop"
  line does not work by itself, so none were adopted. That is the closest repo record of an
  anti-slop stance.

**Owner phrases to reuse as design principles:** apple-like; calm; "not a makeshift"; "elegant and
fits the app's style"; "tidy, no repeated text"; "presentable first"; "motion that never
stutters" (MOT-12); "most presentable build for the tester" (B-16, `company/roadmap.md`).

---

## 4. Process and governance

**Rules to keep (cheap, load-bearing):**

- **Branches (PRC-5, PRC-17).** `develop` is the integration branch and deploy source; `main` takes
  releases only when the owner asks. One lane = one branch = one PR into `develop`, merged with a
  **merge commit, never squash**, once checks are green; the lead runs the unit suite on the merge.
- **PR body (PRC-18).** What (a stranger understands), Why (brief item or decision ids), How
  tested, Screenshots for UI (1440x900 and tablet 1180x820 touch), Decisions added; template rows
  that do not apply are deleted. One concern per PR, titled as a Conventional Commit; fix-ups are
  folded before the PR opens.
- **Commits (PRC-4).** Conventional Commits, header at most 100 characters, lower-case subject,
  scopes engine/model/ui/light-table/viewer/export/docs/build/ci/deps/fixtures; authored by the
  owner with a `Co-Authored-By` trailer from the session; no AI model name in code, comments or docs.
- **i18n.** User-facing strings go in `apps/web/messages/en.json` and `tr.json` (proper Turkish),
  then `pnpm --filter @pdf-editor/web i18n`; import `m` from `../i18n`.
- **Decisions log.** Every owner or lead decision gets a full row in `decisions/<area>.md` and a
  one-line entry in `decisions.md`; `tools/qa/decisions-index.ts` checks they agree; the
  `decision-rows` skill reserves ids so parallel lanes do not clash. The source wins over the log.
- **Language.** Reply to the owner in Turkish; repo docs, code, commits and HQ reports in English.
  "Ask the owner about taste; decide technique yourself and record it."
- **Verification (`verify-before-done`).** No "done" or "green" without a fresh run of the named
  checks; screenshots for UI; `pnpm format:check` after the lead's own edits too (L15).

**The operating model (PRC-24, `docs/company/charter.md`).** The owner is the board; the lead
session is the chief executive and runs Recto in operating cycles woken by a scheduled task. The
board keeps vision, licence, pricing, the name, V1, `main` releases, deleting what the owner made,
**a new visual identity**, and anything public or paid. The CEO chooses work, hires agents, merges
to `develop`, deploys when green (PRC-31), and records decisions. Memory lives in the **HQ issue**
(#26, label `hq`, body under 6 KB = live state, one report comment per cycle), `company/roadmap.md`,
the decisions log and `agent-metrics.md`; nothing else is memory. Cadence at its peak: deep cycles
10:53 and 22:53, a heartbeat 18:53 (Istanbul), merge-pass check-ins every 45 minutes, a daily
fresh-eyes check by an agent with no context, a Sunday weekly review. Steps: lock, look, finish
before starting, choose, hire, gate (scope check, reviewer, design critic), ship, record, report,
improve HQ. Stop rules: never push to `main`, change the licence, delete a feature, **add a
dependency, raise a bundle gate**, or loosen a test to get green; a PR red after two fix rounds is
parked; two empty cycles in a row force a strategy cycle. Agents do not hire agents (depth two).

**Model routing (PRC-23, PRC-35, `docs/process/model-routing.md`).** Three roles, named by role not
by model in the docs: the **judge** (lead, research, taste, unknown-cause bugs, adversarial review,
design critique), the **builder** (`implementer`: settled specs, refactors, tests, copy, known CI
fixes; also log reading since PRC-35 removed the smaller reader model), the **reader**
(`Explore`, `log-reader`, narrow read-only questions). Effort `medium` by default, `high` for specs,
taste, adversarial review and subtle fixes; never `xhigh` or `max`. Guards: the implementer stays
inside the files its brief owns (the lead checks `git diff --stat`), stops and asks on an unsettled
decision, no mid-run model switches. Agents: `.claude/agents/` (Explore, design-critic, implementer,
log-reader, reviewer); skills: `.claude/skills/` (lean-change, verify-before-done, root-cause,
repo-gates, decision-rows, merge-queue, hq-report).

**What looked costly or heavy (judge before inheriting):**

- **Ceremony per decision.** 351 index rows, three tag-vocabularies, owner quotes inside rows, and a
  required index read before any change. Many rows are technique ("how X is built") rather than
  decisions. The restart should keep a short index of true decisions and move technique to code
  comments or specs.
- **The company cadence.** Five wake-ups a day, a daily fresh-eyes agent, HQ console redesigns (v8
  cost ~0.55 M tokens in punch lists, L10), two ranked lists of "big moves", a daily "improve HQ"
  step. The charter itself notes that most clock heartbeats found nothing to do (2026-10-24). A
  smaller cycle (event-driven, one report) is likely enough for a restart.
- **Metrics.** `agent-metrics.md` is 136 lines and per-lane, with experiments A-D and cost units;
  whole 2026-10-31: 27 runs, 5.84 M tokens. Typical costs: a settled builder lane 70-530K tokens
  and 5-90 minutes; a judge build 240-540K; a log read 55-120K; a spec ~230-250K; a root-cause lane
  110-280K; first-CI green was rare in the early judge lanes (1 of 6 for taste builds) because of
  WebKit paint cost and test timing, not logic. Biggest avoidable wastes: polling the heavy lock
  (L1: 508 tool calls, ~0.5 M), a hedged test costing a rejected fix (L7), a spec missing
  an invariant (L5: 3 blockers, 168K fix lane), a parser without a probe set (L4: 349K fix lane).
- **Triple CI matrix** (Chromium, Firefox, WebKit, plus tablet and iPad projects, burn-in) is
  expensive (~30 minutes per run) but did catch real WebKit bugs (PRC-36 notes #195); keep it, run
  it once per PR.
- **Own skill and hook ecosystem** (PRC-29, PRC-34): good, short, repo-specific; keep what
  measurably helped (`verify-before-done`, `root-cause`, `repo-gates`, `decision-rows`).
- **Flags and Labs** (DSN-82): many prototypes sit behind `?x=1` and Labs toggles; each is a code
  path to test. On a restart, delete flags for features you will not ship.

---

## 5. Hard-won engineering lessons

From `docs/process/lessons.md` (L1-L16), `brief-template.md`, `CLAUDE.md` and PRC rows.

**Test and flake rules (KEEP, all of them):**

- **Wait for end states, never first frames (L13, L16, PRC-14, PRC-19, PRC-21).** Unit and e2e
  tests that asserted on a surface mid-animation turned unrelated PRs red for hours (about four
  hours of blocked queue). Wait until inline transform/clip are cleared, Web Animations finished
  and the final accessible name has arrived. `getAnimations()` does not see JS springs.
  `userEvent.click` pins the accessible name it saw; never pin a name that is meant to change.
- **`settled(el)`** from `apps/web/test/settled.ts`, not bare `toBeVisible()` after an entrance
  animation; it reads rest across a frame (an animation can be `finished` before its `finish`
  event, PRC-19).
- **Motion tests read the animation clock, not frames** (PRC-14): CI WebKit draws a frame every
  90-200 ms; check keyframes and `currentTime`, never frame counts.
- **An e2e wait names its condition, never a fixed pause** (PRC-21): `quiet(page)`, `atRest`,
  `stableBox`, `pastDeadline`, `page.clock` and `fastForward`; checks that something did *not*
  happen read after `quiet`.
- **Count network fetches at a server, not `page.route`** (PRC-15): in WebKit, interception
  disables caching.
- **WebKit font fetch mode differs** (PRC-16): preload with `crossorigin` everywhere but WebKit,
  done by `public/preload-face.js` (CSP forbids inline script).
- **Deterministic tests (L7):** no either/or assertions; hold async work on a promise the test
  releases. **Burn in (L13):** run every new or changed test 5 times before the PR.
- **Probe sets for parsers/NLP (L4); id-based mapping for chained page operations (L5); a
  Clear/forget test for every new storage in every edition (L6).**
- **Engine-agnostic tests only.** Only Chromium is installed locally; CI runs Chromium, Firefox
  and WebKit. Cross-engine runs happen in CI, not locally. E2E needs the build-time override
  `RECTO_RENDER_OVERRIDE=1` (CI sets it) or glass specs fail for no real reason.
- **Skills versus hooks:** a rule that must always hold goes in a hook or a test, not a skill (PRC-34).
- **"Flaky" is not a cause** (`root-cause` skill): reproduce, one hypothesis at a time, fix with a
  regression test; WebKit-only e2e causes are listed in the skill.

**Concurrency and tooling:**

- **`tools/dev/heavy.sh` for every heavy command** (`pnpm build`, Playwright, the full unit suite):
  one lock slot by default so parallel worktrees take turns (PRC-2). **If the lock is busy, do not
  poll (L1)**: skip build/lint/typecheck, say so, CI runs them; at most 2 heavy users.
- **Never run typecheck, lint or build at the same time as vitest** (Paraglide regenerates its
  files under both; `CLAUDE.md`).
- Vitest focused: `cd apps/web && pnpm exec vitest run --maxWorkers=1 <files>`.
- Fresh worktree: `CI=true pnpm install --frozen-lockfile --offline`; never symlink `node_modules`.
- **Format check after your own edits (L15):** `pnpm format:check`; the lead's inline fixes are not
  exempt. **YAML/workflow edits (L3):** diff against base, list removed keys.
- **No background loops or leftover processes (L2, L12);** agents that loop stop twice. **Push a
  verified merge promptly (PRC-12):** the cloud container can restart and lose unpushed work.
- **Read board state before acting (L8, L14):** the lead once wrote its own recommendations over
  the owner's answers. Board answers do not wake the session.
- **Check brand files on `develop` before visual work (L11);** design for the host first (L10).

**Technical lessons (rendering, performance):**

- **Backdrop-filter:** shape with a mask, not `clip-path` (GLS-4); WebKit clips instead (MOT-8);
  glass inside a transformed or clipped ancestor blurs only its parent (Q-3); a moving blurred
  shadow repaints every frame on WebKit (GLS-22); small moving parts must not carry their own
  backdrop (Q-5); moving glass arrives solid and clears at rest (MOT-12).
- **Compositor-only motion** (MOT-13, MOT-14): no traced masks or per-frame clip changes.
- **Perf:** the first paint loads only what the first frame needs; barrel imports drag chunks in, so
  `sideEffects:false` on `document-model` (PRC-20); Vite's preload helper is its own chunk; register
  the service worker after the first page (PF-20); engine starts at idle, Read-mode renders go
  first (PF-24); cap the read bitmap at 4 MP (PF-19); in WebKit send renders as RGBA pixels, a
  transferred ImageBitmap can carry another tile's pixels (PF-22); a media GIF's size followed
  background animation, so freeze it for capture (PRC-30). JS heap grows ~0.4 MB per document
  cycle by design (200-step undo, PRC-22).
- **PDF correctness:** substitute-font advances measured as the font draws them (TXT-4);
  rewritten lines write real space glyphs (TXT-8); upright stamps on rotated pages (DSN-81);
  redaction guarantee wording (RED-1); text extraction must round trip (PRD-19, PRD-28).
- **Colour:** WCAG and APCA gates, colour-audit harness `tools/colour-audit/` with baselines
  (DSN-79); `--sign-hint` and greys needed lifting after Colophon (DSN-89 follow-ups). The old
  token set and its contrast tests belong to the old palette; a new palette needs a fresh audit
  at 4.5:1 text, 3:1 non-text, 7:1 for the Text view.
- **Gates that fail for non-obvious reasons:** the `repo-gates` skill lists them (tokens,
  css-scale, focus-scan, motion, materials, palette, copy check, decisions index, kept-names test).
  A redesign will trip most of them; plan to retarget them first.

---

## 6. Decisions the new lead must formally supersede first

Reserve ids with the `decision-rows` skill (next free: PRD-43, DSN-99, GLS-28, MOT-20, EDN-31,
PRC-37; or open a new area such as `BRD` for the brand). Suggested texts; the owner confirms each.

| # | Supersedes | Suggested new row text |
|---|---|---|
| N-1 | (new) | **The restart brief (owner, 2026-12).** Recto gets a full redesign: a new brand (new typeface, a wordmark logo set in it, a sky-blue palette), a new design system and probably a new UI shell. All visual and brand decisions dated before this row are void unless a row below re-affirms them; behaviour, privacy and technical rows stand. |
| N-2 | DSN-89, DSN-90, DSN-91, DSN-92, DSN-93, DSN-93a, DSN-94, DSN-95, EDN-29, EDN-30 | **Colophon is retired.** Serif titles, smoked glass, glyph-only capsule, Home strip, shelves and the beam are removed when the new shell ships; they stay as is until then. |
| N-3 | DSN-3, DSN-2, DSN-4, DSN-5, DSN-6, DSN-11, DSN-16, DSN-17, DSN-19, DSN-79, DSN-80, ADR-0022..0025, ADR-0027, PRD-42, DSN-15, DSN-24, DSN-28 | **The Recto Glass language, lime accent, aurora, Inter Recto and the Dengeli R are void.** The new system's tokens, type and mark replace them. Dark-only (PRD-42) is reopened: the new system chooses light, dark or both. |
| N-4 | PRC-7, PRC-29's "no dependency" clause, charter stop rule "add a dependency", MOT-1 "no animation library", ADR-0003 "no component library", ADR-0009 | **New dependencies are allowed by the lead when a measured need or a clear saving exists,** recorded as a row with licence (permissive only, ADR-0001), size (gzip) and the alternative considered. Still no copyleft; still no network calls at runtime; engine and privacy rules unchanged. |
| N-5 | PRC-11, PF-23, `bundle-budget.json` baselines | **Bundle gates are re-baselined once, at the redesign's first merge,** by the lead with before/after numbers in the PR; the gates themselves (firstPaint 120 KB, editor 900 KB, compact 320 KB, compactSession) stay as ceilings until the owner accepts a different number. |
| N-6 | DSN-98, DSN-28, PRC-13, PRC-27 (part) | **Presentation (owner, to confirm).** The owner rejected a long About page and several README attempts and rejected AI-slop aesthetics (the last two are relayed, not yet recorded). State here exactly what the new presentation is (README only? a landing?) and what "slop" excludes, with examples. |
| N-7 | DSN-7, DSN-22, quality-bar Q-1, Q-2, Q-3, Q-4, Q-5, Q-7, Q-9 | **The quality bar is re-cut for the new system.** Keep Q-6, Q-8, Q-10..Q-14 (own geometry, sharp text, calm motion, budgets, pinned screens, complete states) and the "no texture that renders wrong, no banding" principle; rewrite or drop the glass-specific gates. |
| N-8 | GLS-1..GLS-27, ADR-0024, ADR-0025 | **Glass tiers are not inherited.** The new system decides whether it uses blur or lensing; if it does, one cost ladder and one solid twin stay mandatory (ADR-0028 A-22), and "no glass in glass" is reconsidered. The GPU glass code (`glass-gpu/`) is deleted if unused. |
| N-9 | DSN-20, DSN-12, DSN-25 (visual part), DSN-30, DSN-91, MOT-10, MOT-7, INK-13, MOT-19 (value), PRC-30 | **Old visual specifics are void:** 4 px grid and S/M/L sizes, capsule heights and glyph sizes, press scale 0.96, scrims never blur, the blue default pen, the 3 percent overshoot. Behaviour (springs that keep speed, rest is still, motion on the compositor) stays. |
| N-10 | PRC-24, PRC-28, PRC-32, PRC-33 | **The operating model is simplified.** Keep: owner as board, HQ issue as memory, one PR per concern, merge commits. Replace the fixed wake-up cadence with event-driven cycles; drop the daily "improve HQ" step and the big-moves research list unless the owner wants them. Pace and agent caps are set per phase and recorded. |
| N-11 | PRC-3, PRC-8, PRC-23, PRC-35 (effort table) | **Routing carries over by role** (judge, builder, reader) but the restart's early phase (spec, taste, shell architecture) runs on the judge role at high effort; builders take settled slices only after the new design system's tokens and components are written down. |
| N-12 | PRD-3, DSN-21 | **Accessibility baseline of the new system.** Keep the A-1..A-24 gates as the minimum; decide whether the extra accessibility (VoiceOver) leaves "not V1". |
| N-13 | DSN-82, all `?flag=` prototypes (DSN-59, 63, 64, 66, 67, 71, 72, EDN-24, EDN-26, TXT-22, PRD-34, PRD-36) | **Flag cleanup.** Flags for features that depend on old visuals are removed; flags that gate behaviour (scan, text view, my-info, paragraph frame) stay until the owner decides to ship them. |

**What does not need superseding** (survives the redesign unchanged): PRD-1, PRD-6..PRD-9, PRD-12,
PRD-15, PRD-16, PRD-19..PRD-41, EDN-1..EDN-3, EDN-6, EDN-7, EDN-18..EDN-28, MOB behaviour rows, all TXT,
all INK behaviour, RED-1, ART-1, PRC-1, PRC-4..PRC-6, PRC-9, PRC-10, PRC-12, PRC-14..PRC-22, PRC-26,
PRC-31, PRC-36, ADR-0001..0021 and 0026..0035 (except as marked), and the lessons L1-L16.
