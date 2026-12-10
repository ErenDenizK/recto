# The restart

Read this first. It holds the state of the December 2026 restart; the decisions log holds the
full rows.

## Where we are

- The old app, `apps/web`, is frozen. It stays buildable and live at
  erendenizk.github.io/recto. Nobody edits it except to keep it building.
- The new app, `apps/recto`, and its UI-free core, `packages/app-core`, are being built beside it.
- Merged into `develop`: the scaffold and the fast checks (#201), the engine bridge (#202), the
  viewer and motion core (#203), the working system and this memory (#204), the preview deploy
  (#205), the workspace and files core (#206), the saved-signature core (#207) and the ink core
  (#208). Pull requests and `develop` run the checks in `pr.yml`.
- Every push to `develop` deploys: the old app at the site root, the new app at `/recto/next/`
  with a build stamp on `<html data-build>` (PRC-41).
- In progress, with no visible surface: the text-editing core.
- Approved by the owner: the frame, side rail with glass (DSN-102). The design system and the
  reading screen are built from it next.

## Left for the interface lanes

The core lanes carried logic over without an interface. What each left undone, so the lane that
builds on it does not have to rediscover it:

- **Ink (#208).** The burst session is not ported, only its joining rule: the open burst and
  its pause timer, appending a stroke into the same Ink, undoing one stroke inside a burst and
  the rules that close a burst. Until it is, every stroke is its own annotation and undo step.
  `penWritesWithoutMarkup` is gone from the input policy while `viewer/hit-order.ts`
  (`showsPenHint`) still takes it: the new app treats it as always on (roadmap, phase 3). The
  old highlighter preview (constant width, opacity 1, multiply blend) is not ported, so the
  interface must draw the live highlighter itself. `erasePlan` leaves stamping `modified` and
  the author on updated inks to the caller. The interface owns the canvases, coalesced and
  predicted events, the frame loop, timers, the shape chip and the morph spring.
- **Workspace and files (#206).** After undoing a close the parked source reopens, but engine
  edits are not replayed (marked in `syncParking`). The sample PDFs do not ship in `apps/recto`
  yet. The app words history labels through `setHistoryWording` and installs the password
  queue with `getEngineService().setPasswordPrompt(requestPassword)`.
- **Signatures (#207).** A typed signature is an image at 4 px per point and softens past about
  400 % zoom; its typeface does not ship in `apps/recto` yet. `widthFromPressure` is a local
  stand-in for the ink core's function.
- **Viewer (#203).** Search, the landing motion, space-pan and the viewer commands are still in
  the old app. `resetView()` is unit-tested only.
- **Tests.** `motion/gesture/dom.test.ts` ("two touches pinch") failed once in a local run with
  six agents loading the machine and passed in seven further runs and on CI. It sends real
  touches through the DevTools protocol and sleeps; its cause is not established. If it fails
  again, find the cause before anything else merges.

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
- PRC-42: until Saturday 2026-12-12 19:00 the budget is the lead's, within reason; the pieces
  must work together, so each wave of lanes is joined and proven before the next.
- PRC-40: the working system in [working.md](working.md); the old operating documents are a
  record and are not followed.

## Waiting on the owner

- Nothing blocks. Next for his eye: background atmosphere options for day and night, with the
  glass and solid pieces calibrated to look the same size (DSN-102).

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
