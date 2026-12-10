# Handoff 03: decisions digest

**Purpose.** Recto's decision history, compressed, for the lead who restarts the project under a
redesign. Sources: `docs/process/decisions.md` (index, 351 rows) and
`docs/process/decisions/<area>.md` (full rows); open an area file only for the row you need. The
source of a row wins over this digest. Written 2026-12-10; the last recorded decision is 2026-11-11
(DSN-98, PRC-36).

**The restart brief (relayed by the owner).** A full redesign: new brand (new typeface, a wordmark
logo set in it, sky-blue palette), new design system, probably a new UI shell. Past design rules are
set aside; new dependencies may be allowed; old decisions can be revisited; the current "Colophon"
look (dark, lime, smoked glass) is thrown away. A starting artefact exists:
`docs/handoff/brand-lab.html` (specimen sheet: twelve candidate faces, sky-blue ramps, a live
preview with a glass bar over a sky). The repo records none of this yet (section 6, N-1).

**Tags.** **KEEP**: behaviour, technical or privacy rule; survives a redesign. **VOID?**: visual or
brand-specific; likely void. **REVISIT**: constrains the restart (dependencies, bundle gates, glass
tiers, process weight); decide it consciously.

---

## 1. Product intent (non-visual; likely still valid)

Recto is a free, open-source (Apache-2.0, ADR-0001) PDF editor that runs entirely in the browser,
never uploads a file, and treats PDF editing as one document workspace, not a grid of
single-purpose tools (`docs/VISION.md`). Market gap: hosted SaaS uploads and gates your file;
open-source toolkits are broad but tool-grid UX with weak text editing and forms. The owner is a
solo maker (Turkish speaker) acting as the board.

1. **Local first, always.** No backend, telemetry, analytics or account, in every edition (PRD-12,
   ADR-0004); strict CSP `connect-src 'self'`. Privacy is the thesis.
2. **Browser-only on static hosting** (GitHub Pages, URL stays github.io, PRD-4, ADR-0016); no
   SharedArrayBuffer by default, except isolation by our own service worker once the Office
   package is installed (ADR-0035).
3. **Open source, permissive licences only** (ADR-0001). Reference research learns from open code
   and public docs, never copies (ART-1).
4. **Correctness over feature count; honest UI.** Redaction truly removes content (RED-1);
   substituted fonts, repaired files and useless compression are disclosed before commit.
5. **One workspace.** Virtual document model, bytes produced once at export, undo across everything
   (ADR-0005, ADR-0032).
6. **Editions, one build, no fork** (EDN-1). Web (desktop browsers and tablets, the full app,
   EDN-2, EDN-6) comes first; the phone is a compact edition, editable since EDN-7 (pen, highlight,
   text, edit text, signature, forms, page overview; ADR-0034); desktop (a wrapper) later (EDN-3).
7. **Presentable first** (PRD-6). **Only the owner declares V1 / "beta v1"** (PRD-1, ADR-0017).
8. **No monetisation friction.** English and proper Turkish (ADR-0010, DSN-74). Offline PWA;
   documents kept on device, Recents 30 days or 500 MB (PRD-8).

Non-goals (VISION): server processing, certified PDF/A, cloud collaboration, native apps; Office
to PDF only on desktop and tablet, on consent, on device (PRD-18). Engine (ADR-0002, 0011): PDFium
in a worker renders and edits, pdf-lib assembles, qpdf and Tesseract (ADR-0012) assist. UI stack
(ADR-0003, 0009): React 19 + Compiler, Zustand, CSS Modules, Base UI, Paraglide. **REVISIT**: the
PDFium worker and document model are the product's value; the UI stack is replaceable.

---

## 2. Decision areas

### 2.1 Product (PRD, PF, RED, ART)

| Ids | Gist | Tag |
|---|---|---|
| PRD-1, PRD-2, PRD-14 | Only the owner declares V1; each extra feature measured; W0-q findings assigned | KEEP |
| PRD-3 | VoiceOver and extra accessibility not V1; ADR-0028 gates still apply | REVISIT |
| PRD-4 | URL stays github.io | REVISIT (domain) |
| PRD-5 | Name is Recto | KEEP (name); mark and wordmark VOID? (DSN-11) |
| PRD-6, PRD-7, PRD-8, PRD-11, PRD-12 | Presentable first; open unlocked; kept on device; paragraph editing Tier B; no telemetry | KEEP |
| PRD-9 | No on-device model dependency for now | REVISIT |
| PRD-10, PRD-15, PRD-16 | Flashback and dictation after V1 | KEEP |
| PRD-13, PRD-17 | Open PLAN questions; sidebar over page parked | KEEP (open) |
| PRD-18, PRD-20, PRD-21, PRD-22, PRD-27 | Office to PDF via LibreOffice WASM on consent (~70 MB, served from our origin); the first dependency exception | KEEP; REVISIT as a template for admitting big deps |
| PRD-19, PRD-24, PRD-25, PRD-28, PRD-30 | Text, Markdown (own parser), images to PDF; Print | KEEP |
| PRD-23, PRD-29, PRD-39, PRD-40 | Command palette grammar then sentences ("intent bar", no model); Save a copy by request | KEEP |
| PRD-26, PRD-31, PRD-32, PRD-33 | Chunk retry then reload; OS "Open with"; autofill hints; bookmarks from headings | KEEP |
| PRD-34, PRD-35, PRD-36, PRD-37, PRD-38, PRD-41 | Scan, Text view, "My info" profile with optional lock (flags/Labs) | KEEP |
| PRD-42 | Dark only; theme setting and light theme removed | VOID? |
| PF-18, 19, 21, 22, 24, 25, 26 | Parked sources; 4 MP read bitmap cap; lazy sheets; WebKit RGBA; render priority; native zlib tried and removed | KEEP |
| PF-23 | Phone size gate on `compactSession`, 1 % growth cap | REVISIT |
| RED-1, ART-1 | Marks after redaction do not stop the copy; research ethics | KEEP |

### 2.2 Editions (EDN)

| Ids | Gist | Tag |
|---|---|---|
| EDN-1, 2, 3, 6 | Three editions; web is V1; desktop later; tablets full | KEEP |
| EDN-4, 5 | Phone read-only; research | superseded by EDN-7 |
| EDN-7, 8, 9 | Phone editable, "radically simple"; edit island and drawer; sample rewritten | KEEP (behaviour), drawer look VOID? |
| EDN-10, 21, 25, 26 | Phone code and sheets load on intent, never idle | KEEP |
| EDN-11, 12, 13, 14, 17, 28 | Phone work packages: gate, text, ink, signing, edit text, first stroke | KEEP |
| EDN-15, 16 | Library line; two drawer variants | VOID? |
| EDN-18 | Drawer stays open on a tap | KEEP |
| EDN-19, 20, 22, 23, 27 | Office on desktop and tablet only; scan on all; phone OCR from Text view | KEEP |
| EDN-24, 29, 30 | Single capsule; phone takes Colophon | VOID? |

### 2.3 Design (DSN; Q-1..Q-14; ADR-0022..0028)

Mostly VOID?; save the behaviour rows.

| Ids | Gist | Tag |
|---|---|---|
| DSN-1 | Visual system first | KEEP (ordering) |
| DSN-2, 4, 8, 12, 14, 20, 26, 29, 30, 49 | "Recto Glass": content solid, controls glass; tiers M1..M5; floating pieces; size scale | VOID? / REVISIT if glass stays |
| DSN-3, 16, 17, 19, 79, 80, 83, 88, 90 | One lime `#c8fb3d`, selection blue `#4e61ed`, APCA text ladder, Fener tried and retired | VOID? |
| DSN-5, 15, 24, 94 | Aurora, reader glow, background light, Home beam | VOID? |
| DSN-6, 89, 95 | Inter Recto, Phosphor outline to fill, serif titles, scale, icon sizes | VOID? (typeface); outline-to-fill idea REVISIT |
| DSN-7, 22 | Concept approved; grain not banned (option B) | VOID? / see taste |
| DSN-9, 23, 25, 27, 52 | Pop-ups fit; Settings centred; fewer, flatter controls; no dead rows; QA rules | KEEP |
| DSN-10 | Pages selection follows Photos | KEEP |
| DSN-11, 13, 28 | Mark in the app, Library title, "Made by edk." credit | VOID? |
| DSN-21 | Accessibility gates A-1..A-24 in CI | KEEP |
| DSN-31..39, 41, 43, 50, 51, 53, 55..57 | Phone Library, split top, fade, menus grow from buttons, one sheet language | VOID?; DSN-53's rule "menus for commands, one sheet for the rest" KEEP |
| DSN-40, 42, 45 | Superseded | dead |
| DSN-44, 61, 62, 65 | Find keeps hit in sight, outranks facts, shows where, find map | KEEP (lime hits VOID?) |
| DSN-46, 47, 48, 54, 68, 76 | One place per command; language only in Settings; said once; Tools entry | KEEP |
| DSN-58, 60, 69, 70, 73, 74, 75, 77, 78, 81, 82 | aria-modal sheets; zoom uncapped; Highlight on selection; Undo toasts collapse; Tab does not trap; Turkish copy rules; Fill and sign bar; Scan launcher; success clears errors; upright stamps; Labs panel | KEEP |
| DSN-59, 63, 64, 66, 67, 71, 72 | Prototypes: grouped palette, page strip, open in light, Continue, save receipt, bloom labels, margin map | VOID? (ideas) |
| DSN-84 | Text view reading surface | KEEP (values VOID?) |
| DSN-87, 91, 92, 93, 93a | Masa desk, glyph-only capsule, "On this device" status, Colophon Home | VOID? (privacy-as-status idea KEEP) |
| DSN-98 | No about page; README is the presentation | REVISIT |

**Quality bar** (`docs/design/redesign-2026-10/quality-bar.md`), from the owner's 2026-10-04 note
that the prototype's faults "must not be in the main product": Q-1 no texture that renders wrong, no
banding; Q-2 glass rests crisp; Q-3 one backdrop root; Q-4 no glass in glass; Q-5 small moving
parts never blur; Q-6 a shape changes through its own geometry; Q-7 sheets, bars, menus move by
transform only; Q-8 text set once, stays sharp; Q-9 one control system; Q-10 motion calm,
interruptible, idle at rest; Q-11 budgets; Q-12 drawing is code; Q-13 screens pinned; Q-14 states
complete. Glass-specific ones (Q-2..Q-5, Q-7) are REVISIT, the rest KEEP as test ideas. **ADRs
0022-0025, 0027** (Glass language, one lime, five densities, aurora, type and icons) are VOID?; 0026
(springs) and 0028 (gates) KEEP. `language.md` and `components/` specify the old system.

### 2.4 Glass (GLS): all VOID?, cost ideas REVISIT

GLS-1, 5, 6 (lab, GPU draws on change, cost measured); GLS-2, 3, 10, 13 (three tiers degrading
honestly, SDF optics, cost ladder, who gets GPU glass); GLS-4, 12, 14, 15, 18 (mask not clip-path,
GPU build, legibility floor): REVISIT. GLS-7, 8, 11, 19, 20, 21, 22, 23, 25, 26 (owner's glass
direction, fixed tone, soft rim, one standard, glass buttons, overlay scroll bar): VOID?. GLS-9, 16,
17, 24, 27: superseded.

### 2.5 Motion (MOT): mostly KEEP

MOT-1 springs on platform routes, no animation library: KEEP / REVISIT (libraries may be allowed).
MOT-2, 3, 5, 9 shape changes animate; things come out of and return to triggers: KEEP. MOT-4 rest is
still; MOT-6, 11, 17 owners, shortcut forgets last press, keys during view change: KEEP. MOT-8, 13,
14, 15 WebKit and compositor-only techniques: KEEP. MOT-12 never-stutter paint rules: KEEP /
REVISIT for glass. MOT-16 chrome hides on a spring; MOT-18 spatial moves keep speed; MOT-19 3 %
overshoot on press-started moves: KEEP. MOT-7 scrims never blur; MOT-10 press 0.96: VOID? (taste).

### 2.6 Ink (INK) and 2.7 Phone work (MOB)

INK-1 one Highlighter, a lasso for all, variable-width ink; INK-5..12 pen gestures, hold to shape,
key map v2, TR-Q rule, shortcuts in text fields, fingers draw until a pen is seen: KEEP. INK-2, 3, 4
pens stay in the dock, strip is its own piece, picker "modern and Apple-like": KEEP placement, look
VOID?. INK-13 blue default pen: VOID?.

MOB-1, 5, 6 form filling by tap; MOB-2, 3, 7, 9 pinch-out overview, 3 columns, visible Select;
MOB-4/4a/4b, 10 desktop pages fixes first, title menu rows; MOB-8 Extract/Split via share sheet;
MOB-18 edit mode scrolls: KEEP. MOB-11..15 the teaching sample "Margin No. 07", one file per
edition and language: KEEP content, brand-colour parts VOID?. MOB-16/17 Dim pages built, Dark pages
open: KEEP/open.

### 2.8 Text editing (TXT-1..29): all KEEP

Engine and layout correctness, independent of look: style of an emptied paragraph (1), no
zero-width measure (2), growth room (3), substitute advances (4), the paragraph mirror (5, 6, 18),
spaces (7, 8, 16, 17), writer verification (9), justification and wrap rules (10..15, 27), gutters
(12), word break (19), sample rules (20, 29), plain letters stand down after double-click (21),
pre-analysis (22), new-text colour reads on the page (23), move and re-width a paragraph and
outlines behind Labs (24, 25), editor header placement (26), padding press (28). ADR-0020: Tier B,
no reflow across pages.

### 2.9 Process (PRC; PF-20)

| Ids | Gist | Tag |
|---|---|---|
| PRC-1 | Browser tests run last, never block work | KEEP |
| PRC-2, 3, 32 | Lanes, heavy lock, no fixed agent cap, pace x2 | REVISIT |
| PRC-4, 5, 17, 18, 36 | Conventional Commits; develop/main; one PR per lane, merge commit, owner-authored; PR body; CI once per PR | KEEP |
| PRC-6, 27 | Owner in Turkish; repo and HQ reports in English | KEEP |
| PRC-7 | No new dependencies | REVISIT (relaxed) |
| PRC-8, 23, 35 | Model routing by role; effort per task; nothing below builder | REVISIT |
| PRC-9, 10, 12, 31 | iPad task script per deploy; ship promptly; push merges; CEO deploys when green | KEEP |
| PRC-11 | Bundle gates not raised to fit a change | REVISIT |
| PRC-13, 30 | Product family; media clip with still aura | VOID? |
| PRC-14, 15, 16, 19, 21 | Test and flake rules (section 5) | KEEP |
| PRC-20, 22, 26, 29, PF-20 | First-paint discipline; tiny helpers; Office in CI; own agent skills; late service worker | KEEP |
| PRC-24, 25, 28, 33, 34 | Company model, minor ships/major waits, epics and cadence, big-moves research, workflow skills | REVISIT (section 4) |

---

## 3. Owner taste history

The most valuable section. The owner writes Turkish, often dictated; quotes are the repo's English
renderings.

**Liked:**

- **2026-10-04, concept approved** (`specs/redesign.md` §14; DSN-7): labelled dock, lime fills,
  "light on the empty Library", Phosphor; "apply all your recommendations, professionally". Apple
  apps are the yardstick: pen picker "modern and Apple-like" (INK-4), iOS Preview "a good
  reference" (DSN-37), "like Apple Notes" (INK-2), selection "follows Photos" (DSN-10), Procreate
  for the phone (ADR-0033).
- **Floating glass over docked bands** (2026-10-10/11; DSN-25, DSN-30): "it'd be nice if every UI
  had a glass or floating piece like that". Top strip "parça parça", piece by piece (DSN-49).
- **Glass that suits its controls**: "buttons that suit the glass ... hover and click" (GLS-25);
  "a thick line ... it needs a soft falloff" (GLS-22); "the pen preset menu still wears the old
  glass" (GLS-23); scroll bar "elegant and fits the app's style, otherwise there's no point in
  custom" (GLS-26), "both in the PDFs and in every menu" (GLS-24).
- **Physical motion**: "a small springy scale" (MOT-10); popups "come out of the box" (MOT-9);
  "very slight bounce, noticeable but calm" (MOT-19, 2026-10-23); "motion-graphics expertise ...
  everything top level" (MOT-18, 2026-10-15); slow scroll should ease slowly (MOT-16).
- **Tools that stay open**: the drawer "closes as soon as you pick ... That's bad" (EDN-18).
- **Composed screens**: "the middle feels very empty" (DSN-31); title "grows both ways as it gets
  longer" (DSN-37); "superb, not a makeshift drawer" (EDN-8).
- **Tidy**: "remove repeated text, everything tidy" (DSN-52, R21 B-16); one place per command
  (DSN-46); the most presentable build for testers (company roadmap, B-16).
- **Colophon chosen, 2026-11-10** ("Owner (A)", r33 directions; DSN-89, 91..95, EDN-29): serif
  titles, smoked glass, glyph-only capsule, "Privacy is a frame status, not a tagline", Home as a
  Continue object plus shelves of covers. Fener (2026-10-31) was tried and retired in the same push
  (DSN-88, DSN-90: "lime is the only accent"). Dark only (PRD-42): "I never use the light theme"
  (GLS-27, 2026-10-17).
- **Control over flags**: "I can't follow URL flags; give me a panel where I tap to turn features
  on and off" (DSN-82, 2026-10-26). **Deploys**: "if you can deploy yourself and it works the same,
  I don't need to tap the workflow" (PRC-31, 2026-10-25).

**Rejected or corrected:**

- **Grain on glass (2026-10-04).** The prototype review: "glass surfaces that break and look
  grainy ... they must not be in the main product!" (`quality-bar.md`). The lead hardened that to
  "no grain, ever" (Q-1). The owner later clarified (2026-10-09, resolved 2026-10-10, DSN-22, option
  B) that it was a wrong render and banding, not grain as such: "Recto's grain ban is a
  misrecording". Net: no texture that renders wrong, no banding; device-resolution dither allowed.
  Lesson: do not generalise a complaint into a ban; ask.
- **Adaptive glass (2026-10-16, GLS-20).** Chosen on 2026-10-15 (GLS-7), reversed on the device:
  "glass that keeps changing"; tone fixed to the theme.
- **The sidebar and page tab** (DSN-25, DSN-26, DSN-29): "too many buttons, too nested, not glass;
  it pushes the app"; "a bit big and crude ... definitely not glass".
- **A drawer that closes on pick** (EDN-18); **fingers dropped as palms** (INK-11, 2026-10-19).
- **A cap on reading zoom** (DSN-60, 2026-10-22): declined, "zooms as far as the reader wants".
- **An overdesigned HQ console** (L10, 2026-10-31): usability bad on a phone iframe; a 58-item
  punch list. **Old logo in the colour book** (L11).
- **About page and README (2026-11-11, DSN-98).** Recorded: the owner wants no product or about
  page, "everything is on GitHub"; the page, its build entry and link check were deleted and the
  README is the only presentation. **The relayed brief also says the owner rejected a long about
  page, several README attempts and "AI-slop" aesthetics. Only the about-page removal is in the
  repo; the README rewrites and the slop rejection appear in no decision row, charter or lesson.**
  Closest record: PRC-34 and the skills research warn that third-party design skills risk "generic
  output" and that a general "avoid slop" instruction does not work alone. Get the owner's examples
  and record them (section 6, N-6).

---

## 4. Process and governance

**Keep (cheap, load-bearing):**

- **Branches and PRs** (PRC-5, 17, 18): `develop` is integration and deploy source; `main` only for
  releases the owner asks for. One lane = one branch = one PR into `develop`, merged with a merge
  commit, never squash. Body: What, Why (brief item or decision ids), How tested, Screenshots for
  UI (1440x900 and 1180x820 touch), Decisions added; unused rows deleted. One concern per PR, titled
  as a Conventional Commit; fix-ups folded before opening.
- **Commits** (PRC-4): header at most 100 characters, lower-case subject, scopes engine, model, ui,
  light-table, viewer, export, docs, build, ci, deps, fixtures; owner as author plus the session's
  `Co-Authored-By`; no AI model name in code, comments or docs.
- **i18n**: strings in `apps/web/messages/en.json` and `tr.json`, then
  `pnpm --filter @pdf-editor/web i18n`; `import { m } from '../i18n'`.
- **Decisions log**: full row in `decisions/<area>.md`, one line in the index;
  `tools/qa/decisions-index.ts` checks them; the `decision-rows` skill reserves ids so parallel
  lanes do not clash. Ask the owner about taste; decide technique and record it.
- **verify-before-done**: no "done" without a fresh run and its output; `pnpm format:check` after
  your own edits (L15).

**Operating model** (PRC-24, `docs/company/charter.md`). The owner is the board and keeps vision,
licence, pricing, the name, V1, `main` releases, deleting owner-made features, **a new visual
identity**, and anything public or paid. The lead session is CEO: chooses work, hires agents,
merges to `develop`, deploys when green (PRC-31), records decisions. Memory: the HQ issue #26 (body
under 6 KB = live state; one report comment per cycle, English), `company/roadmap.md`, decisions,
`agent-metrics.md`; nothing else. Cadence at peak: deep cycles 10:53 and 22:53, heartbeat 18:53
(Istanbul), merge-pass check-ins every 45 minutes, a daily fresh-eyes agent, a Sunday review. Steps:
lock, look, finish before starting, choose, hire, gate (scope check, reviewer, design critic), ship,
record, report, improve HQ. Stop rules: never push `main`, change the licence, delete a feature,
**add a dependency, raise a bundle gate**, or loosen a test; a PR red after two fix rounds is
parked; two empty cycles force a strategy cycle. Agents do not hire agents (depth two).

**Model routing** (PRC-23, PRC-35, `model-routing.md`), by role: **judge** (lead, research, taste,
unknown-cause bugs, adversarial review, design critique), **builder** (`implementer`: settled
specs, refactors, tests, copy, known CI fixes; also log reading), **reader** (`Explore`,
`log-reader`). Effort medium by default, high for specs, taste, adversarial review and subtle
fixes; never xhigh or max. Guards: builders stay inside their brief's files (check
`git diff --stat`), stop and ask on an unsettled decision, no mid-run switches. Agents are in
`.claude/agents/`, skills in `.claude/skills/` (lean-change, verify-before-done, root-cause,
repo-gates, decision-rows, merge-queue, hq-report).

**What looked costly or heavy:**

- **Ceremony.** 351 index rows, many of them "how X is built" technique, plus owner quotes inside
  rows and a mandatory index read. Restart with a short index of true decisions.
- **Company cadence.** Five wake-ups a day, daily fresh-eyes agent, HQ console redesigns (v8 plus
  its critique ~0.55 M tokens, L10), ranked "big moves" lists, a daily "improve HQ" step. The
  charter itself notes most clock heartbeats found nothing (2026-10-24). Prefer event-driven cycles.
- **Metrics.** Per-lane rows, experiments A-D, cost units. One day (2026-10-31): 27 runs, 5.84 M
  tokens. Typical: builder settled lane 70-530K tokens, 5-90 min; judge build 240-540K; spec
  230-250K; root cause 110-280K; log read 55-120K. Early judge taste builds were first-CI green only
  1 of 6, from WebKit paint cost and test timing. Biggest avoidable waste: polling the heavy lock
  (L1, one lane 508 tool calls, ~0.5 M), a parser without a probe set (L4, 349K fix lane), a spec
  missing an invariant (L5, 168K fix lane), a hedged test (L7).
- **CI matrix** (Chromium, Firefox, WebKit, tablet, iPad, burn-in; ~30 min a run): expensive but
  caught real WebKit failures (PRC-36); keep it, once per PR.
- **Own skills**: short and repo-specific; keep the ones that moved numbers.
- **Flags and Labs** (DSN-82): many `?x=1` prototypes are untested code paths; delete those you
  will not ship.

---

## 5. Hard-won engineering lessons

From `docs/process/lessons.md` (L1-L16), `brief-template.md`, `CLAUDE.md` and PRC rows.

**Tests and flakes (all KEEP):**

- **Wait for end states, never first frames** (L13, L16, PRC-14, 19, 21). Tests asserting mid-animation
  turned unrelated PRs red for about four hours. Wait until inline transform/clip are cleared, Web
  Animations finished and the final accessible name arrived; `getAnimations()` does not see JS
  springs; `userEvent.click` pins the name it saw.
- **`settled(el)`** (`apps/web/test/settled.ts`) instead of bare `toBeVisible()` after an entrance;
  it reads rest across a frame (PRC-19).
- **Motion tests read the animation clock, not frames** (PRC-14): CI WebKit draws a frame every
  90-200 ms.
- **An e2e wait names its condition, never a fixed pause** (PRC-21): `quiet`, `atRest`,
  `stableBox`, `pastDeadline`, `page.clock` with `fastForward`.
- **Count network fetches at a server, not `page.route`** (PRC-15; WebKit disables caching under
  interception). **Preload the UI face with `crossorigin` except in WebKit** (PRC-16,
  `public/preload-face.js`).
- **Deterministic tests** (L7): no either/or assertions. **Burn in** (L13): run changed tests 5
  times before the PR. **Probe sets** for parsers (L4); **ids not positions** for chained page ops
  (L5); **a Clear/forget test** for every new storage in every edition (L6).
- **Only Chromium is installed locally**; CI runs three engines. Write engine-agnostic tests. E2E
  builds need `RECTO_RENDER_OVERRIDE=1` (CI sets it) or glass specs fail for no real reason.
- **"Flaky" is not a cause** (`root-cause`): reproduce, one hypothesis at a time, regression test.
  A rule that must always hold goes in a hook or test, not a skill (PRC-34).

**Concurrency and tooling:**

- **`tools/dev/heavy.sh` wraps every heavy command** (build, Playwright, full unit suite); one lock
  slot so parallel worktrees take turns. **If the lock is busy, do not poll** (L1): skip
  build/lint/typecheck, say so, CI runs them; at most 2 heavy users.
- **Never run typecheck, lint or build at the same time as vitest**: Paraglide regenerates its
  files under both and they race. Focused vitest: `pnpm exec vitest run --maxWorkers=1 <files>`.
- Fresh worktree: `CI=true pnpm install --frozen-lockfile --offline`; never symlink `node_modules`.
- **Diff YAML edits against base** (L3). **No background loops or leftover processes** (L2, L12).
  **Push a verified merge promptly** (PRC-12): the cloud container can restart.
- **Read the board's answers first** on every wake (L8, L14). **Check brand files on `develop`
  before visual work** (L11); **design for the host first** (L10).

**Rendering and performance:**

- Backdrop-filter: mask, not `clip-path` (GLS-4); glass in a transformed or clipped ancestor blurs
  only its parent (Q-3); a moving blurred shadow repaints each frame on WebKit (GLS-22); moving
  glass arrives solid (MOT-12); compositor-only motion (MOT-13, 14).
- First paint loads only what the first frame needs; barrel imports drag chunks in (`sideEffects:
  false` on `document-model`, PRC-20); service worker registers late (PF-20); engine starts at idle
  with render priority (PF-24); cap read bitmap 4 MP (PF-19); WebKit gets RGBA pixels, a
  transferred ImageBitmap can carry another tile (PF-22); media GIF size followed background
  animation (PRC-30). Heap grows ~0.4 MB per document cycle by design (200-step undo, PRC-22).
- PDF correctness: substitute-font advances (TXT-4), real space glyphs (TXT-8), upright stamps on
  rotated pages (DSN-81), redaction wording (RED-1), text extraction round-trip (PRD-19, 28).
- Colour: WCAG and APCA gates and `tools/colour-audit/` baselines belong to the old palette;
  a new palette needs a fresh audit (4.5:1 text, 3:1 non-text, 7:1 in the Text view).
- The `repo-gates` skill lists the repo-wide gates a focused run misses (tokens, css-scale,
  focus-scan, motion, materials, palette, copy check, decisions index). A redesign trips most; retarget
  them first.

---

## 6. Decisions to supersede first

Reserve ids with `decision-rows` (next free: PRD-43, DSN-99, GLS-28, MOT-20, EDN-31, PRC-37; or open
a `BRD` area). Texts are suggestions for the owner to confirm.

| # | Supersedes | Suggested row text |
|---|---|---|
| N-1 | new | **Restart brief (owner, 2026-12).** Full redesign: new brand (typeface, wordmark logo, sky-blue palette), new design system, probably a new shell. Visual and brand decisions dated earlier are void unless re-affirmed; behaviour, privacy and technical rows stand. |
| N-2 | DSN-89..95, DSN-93a, EDN-29, EDN-30 | **Colophon is retired.** Serif titles, smoked glass, glyph-only capsule, Home strip, shelves and beam stay until the new shell ships, then go. |
| N-3 | DSN-2..6, 11, 15..17, 19, 24, 28, 79, 80; ADR-0022..0025, 0027; PRD-42 | **The Recto Glass language, lime accent, aurora, Inter Recto and the "Dengeli" R are void.** The new tokens, type and mark replace them. Dark-only is reopened: the new system chooses light, dark or both. |
| N-4 | PRC-7; charter stop rule; MOT-1 "no animation library"; ADR-0003 "no component library"; ADR-0009 | **New dependencies are allowed** when a measured need exists, recorded as a row with licence (permissive only, ADR-0001), gzip size and the alternative. No runtime network calls; engine and privacy rules unchanged. |
| N-5 | PRC-11, PF-23, `bundle-budget.json` baselines | **Bundle baselines are reset once,** at the redesign's first merge, with before/after numbers. Ceilings (firstPaint 120 KB, editor 900 KB, compact 320 KB, compactSession) stand until the owner accepts others. |
| N-6 | DSN-98, DSN-28, PRC-13 | **Presentation (owner, to confirm).** The owner rejected a long About page, several README attempts and AI-slop aesthetics (last two relayed, unrecorded). State what the presentation is (README only? a landing?) and what "slop" excludes, with examples. |
| N-7 | DSN-7, DSN-22; Q-1..Q-5, Q-7, Q-9 | **The quality bar is re-cut.** Keep Q-6, Q-8, Q-10..Q-14 and "no texture that renders wrong, no banding"; rewrite or drop glass-specific gates. |
| N-8 | GLS-1..27, ADR-0024, ADR-0025 | **Glass tiers are not inherited.** If the new system uses blur or lensing, one cost ladder and a solid twin stay mandatory (ADR-0028 A-22); delete `glass-gpu/` if unused. |
| N-9 | DSN-12, 20, 91; MOT-7, 10; INK-13; PRC-30 | **Old visual specifics are void:** 4 px grid and S/M/L sizes, capsule heights, press scale 0.96, scrims never blur, blue default pen. Behaviour (springs keep speed, rest is still, compositor motion) stays. |
| N-10 | PRC-24, 28, 32, 33 | **Operating model simplified.** Keep owner as board, HQ issue as memory, one PR per concern, merge commits. Replace the fixed cadence with event-driven cycles; drop the daily HQ step and the big-moves list unless the owner wants them. Agent caps are set per phase. |
| N-11 | PRC-23, PRC-35 (effort table) | **Routing carries over by role,** but spec, taste and shell architecture run on the judge role at high effort; builders take settled slices after the new tokens and components are written down. |
| N-12 | PRD-3, DSN-21 | **Accessibility baseline.** Keep A-1..A-24 as the minimum; decide whether VoiceOver leaves "not V1". |
| N-13 | DSN-59, 63, 64, 66, 67, 71, 72; EDN-24 | **Flag cleanup.** Remove flags for features tied to old visuals; keep behaviour flags (scan, Text view, my-info, paragraph frame) until the owner decides to ship them. |

**Survives unchanged:** PRD-1, 6..8, 12, 15, 16, 19..41; EDN-1..3, 6, 7, 18..28; MOB behaviour; all
TXT; INK behaviour; RED-1; ART-1; PRC-1, 4..6, 9, 10, 12, 14..22, 26, 31, 36; ADR-0001..0021 and
0026..0035 (except as marked); lessons L1-L16.
