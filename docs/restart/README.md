# The restart

Read this first. It holds the state of the December 2026 restart; the decisions log holds the
full rows.

## Where we are

- The old app, `apps/web`, is frozen. It stays buildable and live at
  erendenizk.github.io/recto. Nobody edits it except to keep it building.
- The new app, `apps/recto`, and its UI-free core, `packages/app-core`, are being built beside it.
- Merged: the scaffold and the fast checks (#201), the engine bridge (#202), the working system
  and this memory (#204). Pull requests and `develop` run the checks in `pr.yml`.
- Every push to `develop` deploys: the old app at the site root, the new app at `/recto/next/`
  with a build stamp on `<html data-build>` (PRC-41).
- Open: the viewer and motion core (#203), in follow-up after review.
- In progress, core lanes with no visible surface: workspace and files, ink, text editing,
  saved signatures.
- In progress, for the owner's eye: the side rail screen with glass on one proportion system.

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
- PRC-40: the working system in [working.md](working.md); the old operating documents are a
  record and are not followed.

## Waiting on the owner

- A second look at the chosen layout with glass and the proportion system applied (DSN-101,
  GLS-29).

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
  - [brand-lab-2/](brand-lab-2/index.html): typeface and colour candidates.
  - [feature-table/](feature-table/index.html): the page the owner marked.
- [Decisions index](../process/decisions.md).
