# Working on Recto

Recto is a browser-only PDF editor. It is being rebuilt (the restart, December 2026): a new,
simpler app beside the old one. Read `docs/restart/README.md` first: it holds the state, the
decisions in force and the plan. This file holds only what every session needs every time.

## The map

- `apps/recto`: the new app. Vite, React with the React Compiler, TypeScript, CSS modules,
  Base UI, Paraglide i18n (EN/TR). All visible work goes here.
- `packages/app-core`: the new app's UI-free core. No React, no CSS, no i18n; stores on
  `zustand/vanilla`; every storage key and cache name starts with `STORAGE_PREFIX` (`recto2:`),
  because the old app lives on the same origin. Logic is copied from the old app slice by slice
  and cleaned; nothing imports from `apps/web`.
- `packages/engine` (PDFium in a worker) and `packages/document-model`: kept as they are.
- `apps/web`: the old app, frozen. It stays buildable and live. Nobody edits it except to keep
  it building. Its map, for porting: `docs/restart/handoff/02-code-map.md`.
- `docs/restart/`: the restart's memory. `README.md` (state), `roadmap.md` (the plan and the
  definition of finished), `features.md` (scope), `working.md` (how work runs), `ledger.md`.
- `docs/process/decisions.md`: the decisions index, one line per decision; full rows in
  `docs/process/decisions/<area>.md`. Rows marked superseded do not apply to the new app. A new
  decision gets a row (`decision-rows` skill).
- Everything else under `docs/` (specs, design, plan, company, research, the other files in
  `docs/process/`) is the old app's record. Take no rule from it. Open it only to understand a
  slice you are porting.

## The owner

- Eren owns the product and decides taste and scope. He writes in Turkish, often by dictation, so
  read through transcription slips. Reply to him in Turkish; code, docs and commits are English.
- Taste is shown, not described: two or three real screens or working pages, with the lead's pick
  and the reason. Technique is the lead's to decide and record.
- Never leave him manual work. Say errors and failures plainly, with what they cost.
- He writes `README.md` himself. Do not edit it.
- What he rejects is in DSN-100: grain, ornament, intro pages, long or ornate text, glass on
  every surface, variants and knobs where one right setting will do.

## How work runs

The full rules, with their reasons, are in `docs/restart/working.md`. The short form:

- The lead plans, briefs, checks and merges, and is the only one who talks to the owner.
- A maker carries one lane from start to finish in its own worktree: one outcome, a list of
  files it owns, proof that the outcome holds. A maker commits and never pushes. It decides
  technique inside its files, reports the weakest point of its work, and stops to ask on any
  question of taste or scope.
- Work that needs the owner's eye runs one piece at a time and does not merge before he has seen
  it. Work that does not (the core, tests, checks) may run in parallel when lanes own different
  files.
- Nothing starts itself. There are no scheduled cycles, and no agent adds a feature, a flag or a
  surface the roadmap does not have.
- Never write an AI model name into code, comments or docs.

## Branches and commits

- `develop` is the working branch; `main` takes only releases the owner asks for. A lane is a
  branch with its own pull request into `develop`, merged with a merge commit (never squash)
  when `checks / ok` is green.
- PR body: What, Why, How tested, Screenshots (visible work), Decisions added.
- Commits are authored by the owner (`git commit --author="$(git log -1 --format='%an <%ae>'
  origin/develop)"`) and end with the trailers the session gives. Conventional Commits, header
  at most 100 characters, lower-case subject. Scopes: recto, core, engine, model, docs, build,
  ci, deps, fixtures (and ui, viewer, export for the old app).

## Code rules

- Code reads like its neighbours. A doc comment says why, and cites the decision row when one
  stands behind the behaviour.
- User-facing strings of the new app live in `apps/recto/messages/en.json` and `tr.json` (proper
  Turkish), then `pnpm --filter @pdf-editor/recto i18n`.
- A new dependency needs a decision row first (PRC-37). The old app takes none.
- Every new store that keeps user data ships with a way to clear it and a test of that.
- In a fresh worktree run `CI=true pnpm install --frozen-lockfile` (never symlink
  `node_modules`).

## Verifying

Run what covers your change, read the result, and report it as it is. CI (`pr.yml`) runs the
rest in a few minutes.

- Root: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`.
- Unit tests: `pnpm --filter @pdf-editor/recto --filter @pdf-editor/app-core
  --workspace-concurrency=1 test`, or one package with `pnpm exec vitest run <files>` inside it.
  Run a new or changed test file three times in a row before you report; a test waits for a
  state, never for time.
- Never run typecheck, lint or build at the same time as vitest in one checkout (Paraglide
  regenerates files under both).
- Heavy commands (`pnpm build`, Playwright, a full suite) go through `tools/dev/heavy.sh`, which
  holds a shared lock: several worktrees share one machine. If the lock is busy, wait for it
  once; never poll it in a loop.
- Smoke: `pnpm --filter @pdf-editor/recto build`, then `cd apps/recto && E2E_SKIP_BUILD=1
  E2E_PORT=<port> pnpm test:e2e --trace off`. Only Chromium is installed locally; write tests
  that do not depend on the engine.
- Visible work: screenshot at 1440×900 and at tablet size (1180×820, touch), in light and night,
  and look at the images before you report.
- The old app's commands (`pnpm dev:web`, its gates and budgets) apply to `apps/web` only.
