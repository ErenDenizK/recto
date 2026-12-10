# Recto restart handoff (2026-12-10)

These chapters describe the old app as of 2026-12-10 and are the map for porting its code slice
by slice; where they differ from the decisions in [the restart README](../README.md), the
README wins.

**Start here, new lead.** The owner is restarting Recto with a full redesign and has handed the
project to a new lead session. These chapters exist so you can plan and orchestrate without
re-reading the repository. Read them in order. Open source files only when a chapter points
you at something you need to change.

| # | Chapter | What it gives you |
|---|---|---|
| 01 | [State and direction](01-state-and-direction.md) | Live state, the owner's own words on the restart, the brand direction, the glass study, the agreed plan, how to work with the owner. |
| 02 | [Code map](02-code-map.md) | Monorepo, engine and document-model APIs, web architecture, stores, a folder table marking what is reusable, CI and deploy, dependencies, porting risks. |
| 03 | [Decisions digest](03-decisions-digest.md) | Every decision area tagged KEEP, VOID? or REVISIT; the owner's taste history; process and governance; engineering lessons; which rows to supersede first. |
| 04 | [Feature catalogue](04-feature-catalogue.md) | Every user-facing feature with its maturity and port weight, the core-flow candidates, a defer list and an inventory of UX surfaces. |
| — | `brand-lab.html` (not carried into `docs/restart/`; [brand lab 2](../brand-lab-2/index.html) replaced it) | The typeface and palette picker shown to the owner. Open it in a browser. |

## Your first cycle

1. **Read 01, then skim 02–04.**
2. **Ask the owner two board questions together.**
   - Which typeface and which sky palette, using the brand lab.
   - Light-first with night as the counterpart, or something else.

   Then ask them to mark the feature table from 04 as keep, defer or drop.
3. **Supersede the void decisions** listed in 03 §6, using the `decision-rows` skill. Do this
   in one docs-only PR, before any design work cites them.
4. **Decide the stack for the new shell** and record the decision.
   - Should it be a new app beside the old one?
   - Should it keep the Base UI and CSS-modules setup, or adopt Tailwind and shadcn so it can
     take the glass reference library directly?
   - Should CI be slimmed for the new app?
5. **Brand sheet and tokens,** then the core flow, one piece at a time. Each piece is shown to
   the owner as screenshots before it merges.

Then delete this folder, or move it to `docs/archive/`, once its content lives in the new
decision rows and the roadmap.
