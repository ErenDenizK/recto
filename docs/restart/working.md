# How the restart's work runs

The lead's working rules for the restart (PRC-40). Each rule says what, why, where it applies
and when to look at it again. This file replaces the October 2026 operating system for the new
app: `docs/company/charter.md`, `docs/process/model-routing.md`, `agent-workflow.md`,
`agent-metrics.md`, `brief-template.md` and `lessons.md` are kept as its record and are not
followed.

## Why the old system was set aside

The lead read the old system's own records on 2026-12-10 (the charter, the scheduled prompts,
`agent-metrics.md`, `lessons.md`). Four things in it worked against a finished product:

1. **It grew the product by itself.** A scheduled cycle ran three times a day, and its prompt
   told the lead to research what large companies ship and turn the best "big move" into lanes
   every deep cycle. The product reached 45 features and about 27 sheets that way. No single
   eye could polish that many surfaces.
2. **Cheap building, expensive checking.** Settled specs went to the lower builder tier, then
   to a judge for review, then back for fixes. One parser lane cost 478K tokens to build, 146K
   to review and 349K to fix; two UI lanes came back from design review with eight items each.
   The chain cost more than one capable maker doing it right once, and took longer.
3. **Work piled up unseen.** Up to ten agents ran while the owner was away; answers waited in a
   board the session did not read on waking (lessons L8, L14).
4. **Reporting became its own product.** An issue, a console page, briefs, a board, a metrics
   table with 19 columns and experiment arms. One redesign of the console and its review cost
   about 0.55 M tokens (lesson L10).

What worked and stays: the decisions log, one pull request per lane with a merge commit, the
heavy lock, deterministic tests, an independent review for risky diffs, screenshots at fixed
sizes before reporting.

## Roles

| Role | Does | Tier |
| --- | --- | --- |
| Owner | Taste, scope, approval of everything visible. Writes the README. | |
| Lead | Plans, writes briefs, reads raw results and screenshots itself, merges, records decisions, talks to the owner. Fixes small things inline. | top tier |
| Maker (`maker`) | Carries one lane end to end in its own worktree. Commits, never pushes. | builder tier, high effort |
| Reviewer (`reviewer`) | Independent read of a risky or large diff. Gets the diff and the brief, not the lead's opinion. | builder tier |
| Design critic (`design-critic`) | Fresh eyes on visible work before the owner sees it. | builder tier |
| Readers (`Explore`, `log-reader`) | Find things, read logs. | reader tier |

No agent runs above high effort. The top tier is used below the lead only for a problem whose
cause nobody has found after one honest attempt.

## Rules

### 1. The owner's eye is the bottleneck

- **What:** the owner looks in batches (PRC-45). Visible work merges after the lead has looked
  at its images himself (PRC-46); he sees it live under `next/` when a step is done. A maker
  writes how a visible thing should look before building it: where the eye lands, the one
  primary action, the shared lines, what can go.
  A question of taste or scope that changes the product still goes to him first. Taste
  questions arrive as two or three real screens or working pages with the lead's pick, never as text alone. Questions are
  batched, each with a default the lead will take if he does not answer.
- **Why:** he decides fast and visually, and a pile of unseen work is where the old product
  drifted.
- **Where:** everything under `apps/recto` that renders.
- **How a lane reaches him:** the lead pushes the lane's head to the branch `preview` (no one
  else does); the deploy serves it at `<site>/preview/`, beside `next/`, and he opens it on his
  tablet. The Pages environment admits `develop` only, so the push starts nothing: the lead
  dispatches the deploy on `develop`, and checks the live address before he sends the link. The
  lane merges after his word, and the next lane takes the slot. The lane must have taken in
  `develop`'s present `deploy.yml`, and one that changes a stored format is weighed first: until
  the first release it shares the `recto2:` storage with `next/` (PRC-43). From then on the slot
  has a storage of its own, and a lane older than PRC-50 is not served.
- **Look again:** if he asks for more to look at per sitting.

### 2. One maker, one outcome, its own files

- **What:** a lane has exactly one outcome that can be proved, a list of files it owns, and one
  maker who builds, tests and proves it. The maker decides technique and says why in two
  sentences. It stops on taste or scope. Its report ends with the weakest point of its work.
- **Why:** reason 2 above. A capable maker with the whole problem in its head makes fewer
  mistakes than a chain that hands it over three times.
- **Where:** all code lanes.
- **Look again:** if a lane's first CI run is red more than one time in four (the ledger shows it).

### 3. Parallel where independent, linear where seen

- **What (PRC-48):** connected work, the same files or one feeling, is written by the lead, one
  package after another. An agent takes only work that shares no file with it, at most one at a
  time. A package is several of the owner's asks that belong together, in one pull request; it
  ends with the live address and three to five things to look at. The earlier form, for when he
  asks for more at once:
- **Then:** lanes that own different files and need no taste decision run at the same time
  (core slices, tests, checks, option studies). Visible slices run one after the other, each on
  the approved design of the one before.
- **Why:** two unseen visible piles cannot both be approved; two core slices can both be
  checked by tests.
- **Where:** the roadmap's phases: the core of a later phase may be ported early; its screen
  may not be built early.
- **Look again:** never needed for core work; for visible work only if the owner asks.

### 4. Nothing starts itself

- **What:** no scheduled cycles, heartbeats or research passes. No agent proposes or adds a
  feature, a flag, a setting or a surface. Scope changes only when the owner says so, and a
  thing enters 1.0 only when another leaves (roadmap, risks).
- **Why:** reason 1 above.
- **Where:** everywhere. A one-off reminder to check a running job is fine.
- **Look again:** after 1.0 ships.

### 5. One place for each kind of memory

- **What:** state and plan in `docs/restart/` (README, roadmap, features). Decisions as rows in
  the decisions log. Spend as one line per lane in `ledger.md`. What the owner reads: the chat,
  in Turkish, and a page when something must be seen. No issue, console, board or brief page.
- **Why:** reason 4 above.
- **Look again:** if the owner asks for a standing page.

### 6. Verify by evidence, cheaply

- **What:** a maker runs the checks that cover its change and reports real output. The lead
  reads the diff stat against the files owned, looks at the screenshots itself, and lets
  `pr.yml` (a few minutes) do the rest. A reviewer reads diffs that are large, risky or touch
  storage, save or the engine seam. A design critic looks at visible work before the owner does.
- **Why:** reports are claims; CI and images are evidence. On 2026-12-10 an independent review
  of the engine bridge found a storage name shared with the old app that all local checks had
  passed.
- **Look again:** if reviews stop finding anything for ten lanes in a row, review less.

### 7. Budget

- **What:** the lead and at most two makers at a time (PRC-51; the machine has four cores, and more
  than two wait for each other); the most efficient way, not the cheapest. The limit is shared
  with the owner's other work (PRC-46). Locally only the specs a change touches are run; CI runs
  the whole smoke, in seven parts.
  - A lane that builds or runs tests is a `maker`, never a general agent: only its definition keeps
    its context for an hour, which is what makes waiting for a build or the lock cheap.
  - A risky lane is reviewed when it first works, before it is polished, not after.
  - A lane that is done is done: the next one is a new maker with a new brief, not the old one
    woken with all it remembers, unless it needs that memory.
  - Still one outcome per agent, and no agent without a brief.
  - An independent review only for storage, save, the engine seam and workflows. No separate
    design critique: the lead looks at the lane's images before it merges.
  - A brief for visible work names the approved reference screens and the measures that must
    match them, so the screen does not come back for a second round.
  - The lanes of a wave are joined in one build and proven together (one run through the app,
    from opening a file to saving it) before the next wave builds on them.
  - The usage week resets on Saturday 07:00 Istanbul time; the ledger is read then.
- **Why:** a burst spends a week's budget in a day. The cheap way to spend less is fewer
  hand-overs and fewer re-dos, not a lower tier.
- **Where:** all agents the lead starts.
- **Look again:** every Saturday, from the session's own usage records, not from notes: the ledger
  kept by hand had gaps in every busy week.

### 8. `main` stands still, `develop` moves

- **What:** `main` is the released app, served at the site's root. All work lands on `develop`,
  served at `next/` with a storage of its own. A release is a larger update that the owner asks
  for, with a note a person can read (`docs/releases/<version>.md`): what came, what is fixed.
  Only the Release workflow moves `main`, and only forward (PRC-50).
- **How:** the version in `apps/recto/package.json` and its note go into `develop` by a pull
  request; when `checks / ok` is green on `develop`, run Release on `develop`; it moves `main`,
  tags, publishes and starts the deploy. A version with a dash is a pre-release and leaves `main`
  and the site alone. Until the first release there is no `main`, and the old app is at the root.
- **Why:** the owner does not want a released version to keep changing under people (2026-12-24).
- **Where:** everything that ships. A serious fault in the released app is a release too, from
  `develop`; if `develop` is not ready for that, say so to the owner.
- **Look again:** the first time a fix cannot wait for `develop` to be ready.

## Writing a brief

A brief is the only context a maker has. It carries, in this order:

1. **Read first:** the few files that hold the rules and the code to port. Not "the docs".
2. **The outcome:** one, stated so that it can be proved, and the reason the lane exists.
3. **Files you own.** Everything else is out of scope; a needed file outside the list is
   reported, not edited.
4. **How to prove it:** the commands or the screenshots that show the outcome holds.
5. **Rules:** commit author and trailers, no model names, no pushing, no taste decisions.
   Decision ids are reserved in the brief when the lane will record one.
6. **Report:** short. What changed, real check results, decisions made and why, the weakest
   point, what the lead should know.

## Lessons carried over

From `docs/process/lessons.md`, the ones that still apply:

- A busy heavy lock is waited for once, never polled (L1).
- An agent leaves no background process behind (L2, L12).
- A workflow or YAML edit is diffed against base, and every removed key is listed (L3).
- A parser ships with adversarial inputs as tests, not only its author's cases (L4).
- Chained page operations resolve pages to ids before they commit (L5).
- New storage ships with a clear path and a test of it (L6).
- Tests are deterministic: no either-or assertions, wait for the end state, run new tests
  several times before the pull request (L7, L13, L16).
- A page is designed for where it will be read: a phone, an iframe (L10).
- The lead runs `pnpm format:check` after its own edits, like everyone else (L15).

## What this session cannot do

- It cannot hold a real pen on a real tablet. Feel, latency and palm rejection are measured in
  the owner's hand, in short looks the roadmap plans.
- It cannot judge taste. It prepares options and says which it would pick.
- Subagents read `CLAUDE.md` and `.claude/` from the lead's checkout, not from their own
  worktree. After a change to those files merges, the lead brings its checkout up to date
  before it starts the next maker.
