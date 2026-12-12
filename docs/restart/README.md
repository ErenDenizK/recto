# The restart

Read this first. It holds the state of the December 2026 restart; the decisions log holds the
full rows.

## Parked

The project was parked on 2026-12-12 at the owner's word, to be picked up when he has time.
`develop` is live at `/recto/next/`; the more menu's last line names the build (DSN-121). Its
checks pass on a quick runner; two timing tests of the motion can fail on a slow one (see Motion under
"Known and open"). Nothing is running and no lane is open. On return, in this order:

1. The owner's look at the live build: the day's work (#251 motion, #253 moving, #255 the
   signature face) has not been seen by him.
2. His choice among the three scroll ways, on the prototype.
3. The waiting taste questions, each shown as two real screens side by side, never described:
   Saved as glass or solid Save; "⋯" hidden while find is open; mode names (Okuma, Düzenleme,
   Sayfalar or Oku, Düzenle, Sayfalar); extract copies or moves; the glass pointer's response
   by day; the wordmark sliding 12 px on open.
4. A real tablet, stylus and GPU, then Safari and Firefox: nothing has run on them.
5. A flaws lane over "Known and open" below: the first stroke's cost on a software compositor
   first, then the bottom pill over a page's last line.
6. Form filling (PRD-45), then the rest of "Not built yet". Initials are cut (the owner left
   it to the lead: a narrow need and a second flow in the sign tool).

## Where we are

- The old app, `apps/web`, is frozen. It stays buildable and live at
  erendenizk.github.io/recto. Nobody edits it except to keep it building.
- The new app, `apps/recto`, and its UI-free core, `packages/app-core`, are being built beside it.
- Merged into `develop`: the scaffold and the fast checks (#201), the working system and this
  memory (#204), the preview deploy (#205), and in `packages/app-core` the engine bridge (#202),
  viewer and motion (#203), workspace and files (#206), signatures (#207), ink (#208), text
  editing (#210), pages (#213), annotations (#214), session and save (#215), search (#218), the
  join that proves them together (#219), images (#221), matching across composed and decomposed
  letters (#223), one call that forgets everything (#224) and a small view record for the
  session (#226). In `apps/recto`: the reader surface (#216) and the
  design foundation, with its pieces shown at `#system` (#217). Pull requests and `develop` run
  the checks in `pr.yml`.
- Every push to `develop` deploys: the old app at the site root, the new app at `/recto/next/`
  with a build stamp on `<html data-build>` (PRC-41), and one unmerged lane's new app at
  `/recto/preview/` when the branch `preview` exists (PRC-43, #222). The Pages environment
  admits deploys from `develop` only: a push to `preview` builds and is then refused, so the
  slot is filled by the next push to `develop`. A dispatch on a commit that is already deployed
  reported success and left the live site unchanged (seen once, 2026-12-10).
- The cores are proven together by `packages/app-core/src/together.engine.test.ts`: one whole
  session against the real engine and real IndexedDB (open, scroll and zoom, marks, a text edit,
  a signature, page moves, reload and restore, undo, close and undo, save and reopen, forget).
  A core that changes how edits are made extends that test (working.md, rule 7).
- One replay for content edits: every engine edit is an entry of `Workspace.engineEdits`,
  executed and replayed by the runner in `annotations/edit-runner.ts`, in the order made. No
  core edits a document outside it. A core that keeps bytes by id registers a preparer.
- The first real screen, open and read, is approved and merged (#227, DSN-106).
- The app can be used from opening a file to saving it (the step of PRC-45, 2026-12-11): the
  frame after the owner's notes (#230), the pages mode (#231), the edit mode with text editing
  (#232), save, the session at launch and the more menu (#234, #235), find (#237). An edit on
  a page that holds a text clip is refused, because the engine's writer loses the clip (#233,
  PF-29); a change made just before the page is left is kept (#236, PF-30).
- The edit mode holds every tool of phases 3 to 5 (the night of 2026-12-11, lanes #239 to
  #248): images (#241, DSN-112), signing (#243, DSN-114), pen, highlighter and eraser (#244,
  DSN-115), select and text box (#245, DSN-116), shapes (#247, DSN-117), and colour, bold and
  italic for an open paragraph (#248, DSN-118, PF-33). Links work while reading and the
  document prints from the more menu (#242, DSN-113, PF-32). Two rounds of known flaws were
  closed (#239, #240 with PF-31, #246). The owner has seen none of these screens yet.
- Not built yet: an outline panel, find and replace, changing text size or font (the writer
  cannot do size truthfully yet; measured), form filling (PRD-45), a
  replacement sample document (the present one stays for now, by the owner's word; its cover
  and last page cannot be edited under PF-29).
- Known and open:
  - Edit text: Enter on a paragraph during a replay (right after undo or redo) can still open
    nothing; a press now waits for the replay (#250).
  - Session: a page moved just before a reload was lost once in a full e2e run at four workers
    and never again in 40 repeats; cause not established. A crash can still lose the last
    0.1 to 1.8 s (PF-31).
  - Print is raster (PF-32): 150 dpi, down to 72 dpi on a 500-page file; nothing shows while
    pages are prepared.
  - Signing: the typed signature draws in Hurricane (#255, PRC-47), loaded with the sign card;
    a real offline first open is not checked. Signatures placed before the marker of #245
    count as pictures.
  - Marks: the Delete pill does not follow a moved mark until the page scrolls; a line resizes
    by its box, not its ends; shapes resize only from the corners; on a page with `/Rotate` a
    text box being typed stays upright.
  - Pen: the highlighter's ends are round (the engine writes round caps); one-finger scrolling
    under a drawing tool has no fling.
  - Paragraph style: "ours" is recognised by its shape, not remembered; the bold is a stroke
    and the italic a slant.
  - Moving (#253, DSN-120, PF-34): a moved annotation is not kept over by a later annotation
    lying on it while it moves; an annotation with no /F keeps the paper veil; the page drawn
    without the thing is asked of the engine at every selection, and its cost on dense scanned
    pages is not measured. The shared-form check may refuse a safe edit when a document gives
    one name to different objects.
  - Motion (#251, DSN-119): frame times are known only from software GL (median 16.7 ms, worst
    83 ms locally; worst 183 ms on CI). Where the browser composites in software, every frame
    in which the glass changes reads the whole glass canvas back on the main thread (40 to
    66 ms locally, 110 to 350 ms on CI), so glass motion runs slowly there and a stroke pressed
    while a pill still turns waits for it. `e2e/pen.spec.ts` judges the first stroke once the
    pill has turned and only prints the mid-turn stroke (#256). Not closed: on a slow CI
    runner that test still failed once and passed on its retry with the stage settled (two
    frames of 256 and 155 ms against a bound near 365), which it never did before #251, and a
    mid-turn press showed three to four long frames where the readback explains one or two.
    The test prints what its frames held on every run; start from those lines. The long
    restyle test in `e2e/edit-style.spec.ts` has 90 s since the pieces move.
    `e2e/mode-motion.spec.ts` "the rail slides in from its edge" failed three times on one
    slow runner (a step of 38.6 px where the spring allows 32.6 in the time between two
    samples): its bound takes one frame of slack, and a slow runner's frames are longer.
  - Scroll bars are hidden everywhere and nothing replaces them yet; the owner chooses between
    the page pill as a scrubber, a thin track, or the pages mode alone, on the working
    prototype [scroll-ways](scroll-ways/index.html).
  - Redaction and removing an OCR layer are not guarded by PF-29 (neither is in the new app).
  - Nothing has run on a real tablet, a real stylus, a real GPU, a real printer, Safari or
    Firefox. CI's Chromium hints text and the local one does not: a text measure proven only
    locally is not proven (#245).
- Approved by the owner: the frame, side rail with glass (DSN-102).

## Left for the interface lanes

The core lanes carried logic over without an interface. What each left undone, so the lane that
builds on it does not have to rediscover it:

- **Ink and annotations (#208, #214).** The interface owns the canvases, coalesced and
  predicted events, the frame loop, the dry ink layer, the erase fade, drag and resize previews,
  the shape chip and the morph spring. The old highlighter preview (constant width, opacity 1,
  multiply blend) is not ported: the interface draws the live highlighter itself. Per pointer
  event it maps the point through the page frame, builds a draft and calls `notePress`; it
  calls `undoStroke` before Mod+Z and `close` on Escape, a tool change and window blur. It maps
  the DOM text selection to rectangles, measures text boxes, and samples the page colour for
  `textColorOn`. The author's name is given by the caller and is not stored by the core.
  `penWritesWithoutMarkup` is treated as always on (roadmap, phase 3).
- **Workspace and files (#206).** The app words history labels through `setHistoryWording` and
  installs the password queue with `getEngineService().setPasswordPrompt(requestPassword)`.
  `open-documents` does not remember file handles; save uses the Recents handle.
- **Signatures (#207).** A typed signature is an image at 4 px per point and softens past about
  400 % zoom; its typeface does not ship in `apps/recto` yet. `widthFromPressure` is a local
  stand-in for the ink core's function.
- **Pages (#213).** Deleting every page of a document is refused (`every-page`); the old grid
  allowed it. The interface owns the grid and its windowing, the insertion bar, the drag
  preview, the make-way motion, the marquee, the hover-expand timer, pinch and the saved size.
- **Session and save (#215).** Restoring is a call the app makes; the old app restored by
  itself. The interface asks: restore or discard at launch, replace the file or keep a copy,
  the storage-full notice, the forget-everything confirmation, a password again for an
  encrypted file on restore, and it must say which document did not replay its edits
  (`replayFailed`) and that a manifest is from a newer build (`newer`, no discard offered).
  Forgetting everything is `forgetEverything(held)` from `@pdf-editor/app-core/forget`; the app
  also clears its own `recto2:rail-dock`. A change of view alone writes a record under 1 KB; a
  change of content still writes the whole manifest. Another open tab writes its documents
  again at its next change.
- **Search (#218).** Built as find (#237); the ticks on the scroll bar are not.
- **Images (#221).** A replacement image travels inside its edit, at most 8 MiB (PF-27); the
  interface owns picking, the handles' drawing and the too-large and unsupported notices.
- **Reader (#216).** Real touch pinch is untested (no touch device in the build machine). A
  pinch past fit page settles back: the zoom controller's `chip` and `enterGrid` have nothing to
  drive until the pages mode exists. Fit width has no maximum width. The sample document is the
  old app's and carries a grain texture the owner rejects (DSN-100): it needs replacing.
- **Checks.** The root `pnpm lint` needs about 6 GB and was killed for memory several times
  with five agents on the machine; briefs now put it behind `tools/dev/heavy.sh`. The copy
  check exits 1 on the recto catalogues alone because its exemption list names old-app keys.
- **Tests.** `motion/gesture/dom.test.ts` ("two touches pinch") failed once in a local run with
  six agents loading the machine and has passed in every run since, locally and on CI. It sends
  real touches through the DevTools protocol and sleeps; its cause is not established. If it
  fails again, find the cause before anything else merges.

## Decided

- PRD-43: full redesign and a simpler product; earlier visual and brand rows are void for the
  new app.
- PRD-44: the feature list in [features.md](features.md); text editing is in the core flow.
- DSN-99: the logo is the word "recto" in the app's typeface; Funnel leads; a deeper sky blue;
  light first with a night counterpart.
- DSN-100: what the owner rejects, and where.
- GLS-28: the new app's glass is our own, with the reference's rules and behaviours; it ships
  only if the owner agrees.
- PRC-37: new app beside the frozen one; its stack; `recto2:` storage keys; dependencies with a
  row.
- PRC-38: the checks (`pr.yml`, the old suite and the engine matrix on `main`).
- PRC-39: how the restart is run.
- PRD-45: the 1.0 roadmap, approved with the owner's answers ([roadmap.md](roadmap.md)): form
  filling waits, image editing is in, a phone gets reading only on launch day.
- DSN-101: the side rail layout; the tool rail docks left or bottom and the user can move it;
  the modes are an icon-only pill at the top; one proportion system for every piece and menu.
- GLS-29: glass is in, on floating controls only.
- PRC-41: every push to `develop` deploys; the new app is previewed under `next/`.
- DSN-102: the frame is approved; glass and solid pieces calibrated by eye; atmosphere shown as
  options.
- PRC-44: one or two agents at a time; reviews only for risky changes. The pieces must work
  together, so each wave of lanes is joined and proven before the next (PRC-42).
- PRC-43: one unmerged visible lane at a time is live at `preview/`.
- PF-27, PF-28: image edits ride the shared replay; the session keeps a small view record.
- DSN-106: open and read approved; drawn sky by day, a sky image by night; the app says "siz".
- PRC-45: the owner looks in batches; at most three agents; the lead sets each big step.
- DSN-107 to DSN-111: the frame's alignment and ground, the pages mode, the edit mode, save and
  the more menu, find.
- PF-29, PF-30: no edit that would lose a text clip; the write at leaving.
- PRC-46: the limit is shared with the owner's other work; one or two lanes; how visible work is
  decided before it is built.
- PRC-40: the working system in [working.md](working.md); the old operating documents are a
  record and are not followed.

## Waiting on the owner

- A night sky image he accepts (it may be generated); until then night keeps the drawn sky.
- His look at the tablet: pinch, fling and the pen.
- Open taste questions, kept as the prototype has them until he answers: the rail moves by
  dragging only (no keyboard way); Escape closes a tooltip first and the flyout on a second
  press.

Assumed: Funnel Display, Funnel Sans and the "Öğle" blue, from
[brand lab 2](brand-lab-2/index.html). The owner liked the direction and gave no further
feedback.

## Order of work

The phases, their exit gates and the owner's looks are in [roadmap.md](roadmap.md).

## How we work

See [working.md](working.md).

## Files

- [roadmap.md](roadmap.md): the 1.0 roadmap, in English.
- [working.md](working.md): how the work is run (lanes, agents, budget).
- [features.md](features.md): every feature, Core, Later or Out.
- [handoff/](handoff/README.md): the old app as of 2026-12-10, the map for porting code.
- Pages for the owner, in Turkish:
  - [roadmap/](roadmap/index.html): the roadmap.
  - [directions/](directions/index.html): the three layout directions.
  - [shell-v2/](shell-v2/index.html): the approved frame, side rail with glass.
  - [brand-lab-2/](brand-lab-2/index.html): typeface and colour candidates.
  - [feature-table/](feature-table/index.html): the page the owner marked.
- [Decisions index](../process/decisions.md).
