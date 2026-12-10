# The restart

Read this first. It holds the state of the December 2026 restart; the decisions log holds the
full rows.

## Where we are

- The old app, `apps/web`, is frozen. It stays buildable and live at
  erendenizk.github.io/recto. Nobody edits it except to keep it building.
- The new app, `apps/recto`, and its UI-free core, `packages/app-core`, are being built beside it.
- Pull requests and `develop` run the checks in `pr.yml`.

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

## Waiting on the owner

- The typeface and the blue, from [brand lab 2](brand-lab-2/index.html).
- One of three layout directions.
- Glass yes or no, after seeing the prototype.

## Order of work

1. Brand.
2. Three screens and the glass.
3. The skeleton.
4. The core flow: open, read, organise pages, mark up, edit text, export.
5. The remaining features one by one, behind in-app switches.
6. Phone last.

## How we work

- The owner decides taste; the lead decides technique and records it.
- The lead plans and briefs; one maker carries a lane end to end in its own worktree.
- One independent check where the risk warrants it; the lead looks at raw screenshots itself.
- Nothing that changes what the owner approved merges before the owner has seen it.
- Taste options are real frames or working pages, two or three at a time, with the lead's pick
  and reason.
- Builders on the builder tier, readers on the reader tier; the top tier for the lead and for
  unknown-cause problems.
- One or two agents at a time after Saturday 2026-12-12 19:00 (Istanbul).
- A rule is written with what, why, where it applies and when to look again.

## Files

- [features.md](features.md): the 45 features, Core, Later or Out.
- [feature-table/](feature-table/index.html): the page the owner marked.
- [brand-lab-2/](brand-lab-2/index.html): typeface and colour candidates.
- [Decisions index](../process/decisions.md).
