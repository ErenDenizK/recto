# The restart

Read this first. It holds the state of the December 2026 restart; the decisions log holds the
full rows.

**1.0 is close (2026-12-24).** The audit of 24 December set what is left; the scope is PRD-46, what
comes after is in [next-release.md](next-release.md).

## The owner's look of 2026-12-22, and the lanes it set

He likes the whole ("looks really quite good") and allows several lanes at once. What he decided
and asked, and where it stands:

- **Into the pages mode: in place, together.** Not the deck, not one by one (it may tire); it must
  hold with very many pages. Built, DSN-132; his phone is the judge of the wait before it moves.
- **Legibility:** the dark selection was hard to read, worst by day over the sky; some type too
  small; the sky took contrast from the page. Done, DSN-138.
- **The sample is refused:** cheap, careless, everything too large, simple drawings that look
  pasted on. Wanted: a real A4 page, great creativity, every page working for its purpose, fun.
  Built as "Errata", DSN-136; his eye pending.
- **Home:** it must be reachable without closing the document, and stay ordered and minimal with
  twenty files. Built, DSN-137; his eye pending. Several documents stay open, so an independent
  review went over undo, the kept session and Save: every document now keeps its own steps, its own
  file and its own session, and an extracted document is its own.
- **Phone: a Pocket Edition,** its own interface and not a port. Today: crowded, everything runs
  into everything, glass over glass, the wordmark now in glass and now not, transitions that
  stutter. Analysis and a prototype first (lane x4, `pocket.md`), the build once the systems above
  have settled.
- **Brand:** the show is Errata's five mistakes put right in the real app. Lane b1.
- **Open to him:** the phone's direction (Akış or Sayfa; the lead picks Akış), and whether its
  first release edits or only reads, finds, signs and shares.

**A large file, measured 2026-12-22** (300 pages, 60 MB, desktop, no GPU): open 1.9 s, a far jump
0.36 s at the median and 0.56 s at worst, save 2.9 s, longest stall 0.23 s. Memory of the whole
browser: 324 MB at home, 756 open, 1430 at its peak in the pages mode, 1650 after a save, 1370 at
rest. The time is good; the memory is what a phone will not give.

## The owner's look of 2026-12-21, and the packages it set

He saw the live build and liked it: the motion, the glass turning, the search. His asks are
worked in packages, in this order, each with the live address and a few things to look at
(PRC-48):

1. Marks taken where they are (DSN-131, PF-36): an eraser with modes and sizes, the lasso, shapes
   grabbed by their line and sized by their corners, livelier paints.
2. Pages mode as a deck: pages out of sight look stacked, in both directions; a document opens
   from where it was pressed and closes back to it.
3. The home page, a sample document made to be tried, and a sky worked as a small simulation
   (DSN-130, its own lane).
4. The brand's presentation: the product page, the share image, images for his README.
5. Measured performance of the interface and of editing, then the first layout for phones.
6. A research report: what people need of such an app, where the engine is weak. It adds nothing
   to the scope.

What he added on 2026-12-22:

- **Into the pages mode:** every page comes from its own real place, in order, maybe one by one;
  none waits ready in the grid. Four ways are built on the lane `restart/w2-deck` for his choice.
- **Built for his look, 2026-12-22** (lane `restart/w3-home`, at `/recto/preview/`): the opening
  screen as sheets that grow into their documents (DSN-133), the drawn sky (DSN-130) and the sky
  notebook as the sample (DSN-134).
- **Reported and repaired, 2026-12-22:** the mode buttons in a narrow window (DSN-135), and pages
  whose colours an edit turned black (PF-38, refused for now). The engine starts early (PF-37).
- **Studies, 2026-12-22:** `phone.md` (two directions, his choice; lead's pick A, one bar) and
  `user-needs.md` (what people ask for, the engine's weak places, five recommendations).
- **Phones:** the whole design system is reviewed and adapted to how a phone is used, not ported.
- **Brand:** showcases, a stage show, and images and short clips for the README page. They need
  the sample document first.
- **The sample document:** every part of it thought out for the new concept and features, really
  editable, never tiring.
- **Scope:** modern, minimal, light, local, no stutter; the basic needs and a few hard features
  with a great interface, grouped so that they stay easy. Too many features swell the app. Work
  that may fall outside this vision is built so that it can be switched off.

## The night of 2026-12-18

The owner asked for a night of work on feel: motion, transitions and how the controls answer.
Two audits of the live build (frame by frame, over a screencast) set the order; the lanes #257
to #265 came of them. The owner saw it on 2026-12-21 (above). What changed:

- Marks and pieces (#257, DSN-122): the page's end clears a piece resting low; a line resizes by
  its ends and a shape from its sides (its corners since DSN-131); one-finger scrolling under a drawing tool flings; the
  Delete pill follows a moved mark.
- Popups and states (#258, DSN-123): one enter and one exit for every popup; a finished sign
  card; pressed is not hover.
- Edit mode (#259, DSN-124): the first entry takes 38 ms, not 330; a paragraph answers a press
  at once and keeps what is typed while it opens; the refusal speaks on a press only.
- Pages mode (#260, DSN-125): lift, land, turn, copies and fades move; Escape has one target.
- Glass cost (#261, PF-35): where WebGL runs in software each group has its own canvas, so a
  frame no longer reads the whole glass back. A real GPU keeps the one canvas; that path was
  proven only with a forced renderer name.
- Loose ends (#262, DSN-127): print shows a line with Cancel while pages are prepared; Enter
  after redo opens the paragraph; a find hit keeps to its line.
- Arriving and zooming (#263, DSN-126): open and close fade as one; the zoom readout follows
  the pages in the same frame; Save shows busy. Opening settles about 280 ms later for it.
- The selection's answer (#264, DSN-128): the selection's pill stands beside the thing; undo
  and redo carry a mark; a shape stays on its page; swatches read at night.

- Frame pieces (#265, DSN-129): a stroke draws no glass from press to lift; the more menu
  opens as one object; the rail's glass comes and goes with its icons; no tooltip after a
  popup closes; the forget-everything text is one sentence.

On return, in this order:

1. The owner's look at the live build; the more menu's last line names it (DSN-121).
2. His choice among the three scroll ways, on the prototype.
3. The taste questions under "Waiting on the owner", each shown as two real screens.
4. A real tablet, stylus and GPU, then Safari and Firefox: nothing has run on them.
5. The tab order of the frame (it needs the stage's layers, the frame and the edit mode
   together, so it waits for a quiet tree), then the rest of "Known and open".
6. Form filling (PRD-45), then the rest of "Not built yet". Initials are cut.

## Where we are

- The old app, `apps/web`, is frozen. It stays buildable and live: at
  erendenizk.github.io/recto until the first release, under `old/` there from then on (PRC-50).
  Nobody edits it except to keep it building.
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
- Every push to `develop` deploys the whole site: its new app at `/recto/next/` with a build
  stamp on `<html data-build>`, and one unmerged lane's new app at `/recto/preview/` when the
  branch `preview` exists (PRC-43, #222). At the root stands the old app until there is a branch
  `main`; from the first release on it is the app of `main`, with the old one under
  `/recto/old/`, and a push to `develop` changes neither (PRC-50). The Pages environment
  admits deploys from `develop` only: a push to `preview` starts none, and the slot is filled
  by a dispatch on `develop` or the next push to it. A dispatch on a commit that is already deployed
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
  - Edit text: the caret still waits 250 to 350 ms for the engine after a press; Enter on a
    line (`openRun`) does not wait for a replay; the buffer of keys typed while a paragraph
    opens is global. The refusal pill covers the page's bottom lines.
  - Session: a page moved just before a reload was lost once in a full e2e run at four workers
    and never again in 40 repeats; cause not established. A crash can still lose the last
    0.1 to 1.8 s (PF-31).
  - Print is raster (PF-32): 150 dpi, down to 72 dpi on a 500-page file. No real
    printer or print dialog has been tried.
  - Signing: the typed signature draws in Hurricane (#255, PRC-47), loaded with the sign card;
    a real offline first open is not checked. Signatures placed before the marker of #245
    count as pictures.
  - Marks: a selected line still shows its box with the end handles inside; on a page with
    `/Rotate` a text box being typed stays upright; the selection bar changes width when its
    count gains a digit. The selection's pill can lie over text beside the thing. The undo
    travel (#264) holds a copy of the page's canvases for up to 2 s and depends on taking it
    before the repaint; a change elsewhere on the page can be hidden for that moment.
  - Pen: the highlighter's ends are round (the engine writes round caps).
  - Find: the field's gap at 1180 px is 8 where its neighbours have 16; the current hit's ring
    touches the text beside it by about 1 px.
  - Opening (#263): the fade out and the fade in run one after the other, so a file settles
    about 280 ms later; a file dropped while reading has no pressed control to show.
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
  - Frame (#265): about one run in four the entering rail's and bottom pill's glass is at its
    resting place for one frame before the icons are there; cause not found, and
    `e2e/mode-motion.spec.ts` "as one" lets one such frame through and prints it. The edge fade
    assumes an icon centred in the piece's thickness; solid-glass mode is not handled there.
  - Tests on a slow runner: `e2e/mode-motion.spec.ts` "leaving, the rail and the bottom pill
    are on the screen" judges only frames that caught a copy and caught none on CI, so it
    proves nothing there. `e2e/pen.spec.ts` first stroke failed three of three on #262 and on
    #263. #265 took the glass draw out of a stroke, and on CI it then failed once more and
    passed on retry with 0 draws and three frames of 113 to 142 ms after the press: the glass
    was not the whole cause, and what fills those frames is not known.
    `edit-image.spec.ts` "replace" and `textbox.spec.ts:491` each failed once and passed on
    retry. The Tab test's Mod+O file picker fails about one run in seven,
    on the old build too.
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
- From 2026-12-12: Saved as glass or solid Save; "⋯" hidden while find is open; mode names
  (Okuma, Düzenleme, Sayfalar or Oku, Düzenle, Sayfalar); extract copies or moves; the glass
  pointer's response by day; the wordmark sliding 12 px on open.
- From the night of 2026-12-18, each built one way and to be shown beside the other: the
  selection's pill beside the thing or in the bottom band; the pending look of an opening file
  (a held press, or a label); the two fades of opening one after the other, or pages built
  unseen during the fade out (quicker, and other specs must then wait for the frame); the sign
  card's words and its grey disabled Save; a tap opening a page in the pages mode; the find
  field's gap; the more menu's content growing with its glass; the opening screen's "⋯" ring
  (measured the same as the frame's; kept).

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
