# 01 · State and direction (December 2026 restart)

Written by the outgoing lead session on 2026-12-10. This chapter holds what is in no file:
the live state, what the owner said in conversation, and the direction agreed for the restart.

## 1. Where the product stands

- **It works and is live.** https://erendenizk.github.io/recto/ was last deployed by a manual dispatch of `deploy.yml` on `develop`
  at `d9b8fde9` (2026-11-11), and CI is green on that commit. No branch holds unfinished
  work. The repo moved to `ErenDenizK/recto`; the old `pdf-editor` remote still redirects.
- **Last cycle (Nov 2026).** The work was for a summer-school application. It shipped:
  - the "Colophon" look: dark only, lime accent, glass, beam, capsule (#195);
  - CI dedup, so CI no longer runs twice on PR pushes (#196, PRC-36);
  - an aura behind the Pages grid (#198);
  - removal of the about page (#199, DSN-98);
  - a media-pipeline fix (#200).
- **README.** It is untouched, and the owner will write it by hand. Do not edit `README.md`
  unless the owner asks. Two README attempts and a long about page were rejected as poor.
  Recorded media for the owner's own use (home.webp and five GIFs) is on the unmerged
  branch `r33/showcase`, under `docs/media/`.
- **Owner-side chores still open.** The owner was given a script to set the repo topics and
  to archive or delete old branches. The session proxy refused those calls.
- **Scale.** Roughly 185k lines of web UI, 54k in `packages/engine` and 9k in
  `packages/document-model`, all excluding tests. There are 67k lines of unit tests and 111
  e2e specs. CI takes about 40 minutes, run on three browsers with shards, tablet and phone
  projects, burn-in and link checks.

## 2. What the owner wants now (2026-12-10, in conversation)

These are the owner's words, paraphrased from Turkish dictation:

- The product works but never reached the **premium quality bar** the owner wants. UI
  problems still bother them. They want to take the project up again: web first, then a
  potential mobile version, then further updates.
- The project was produced in a highly automated way for a long time. To be truly usable it
  needs **human taste and feeling**, so the owner will check the work personally. Ask them
  about taste, every time.
- **A full makeover, branding included, made simpler.** Glass may be dropped. If glass stays,
  study it properly; the reference is https://liquidglass.onemorethink.dev (see §4).
- **The project is open-source contribution at heart, and that still holds.** It is unused
  right now, so it can be reworked to bring it back to life:
  - new dependencies are allowed;
  - every past decision can be revisited;
  - the code can be refactored, rewritten, or ported to a whole new app version;
  - the design system and vision can change.
- **All past design rules are set aside.** Throw away the old lime and green light and start
  clean. Use the glass reference as inspiration and build on its principles.
- **The logo comes straight from the typeface.** The wordmark "recto" set in the app font, with
  no separate drawing. The owner said this is their new rule for technical projects: simple,
  and it keeps the whole consistent.
- **The typeface should be slightly angular**, "between angular and normal". The owner once
  saw such a face, possibly while trying fonts for their portfolio, and could not find it again.
  A pixel or mono face of the kind on ytublockchain.com was seen and judged not the one.
- **Colour: open sky blue, taken a little deeper.** The owner shared a periwinkle sky-and-clouds
  phone mock-up as a mood reference.
- **The UI will be done piece by piece, together with the owner.** On the technical side, think
  about porting the whole system to a new app concept. Discuss the whole UI system, which
  features stay and which go. All of them could stay, each behind a flag, ported one at a time.
- **Orchestration.** The owner moves this project to a new lead session on a different model.
  That lead orchestrates, the strongest builder models work under it, and the top model is
  used where needed. The owner mentioned their `eatmap-restart` session as the freshest and
  best agentic orchestration setup, to draw inspiration from. That session runs on the owner's
  own computer, so ask the owner for its setup.
- **The owner approved the outgoing lead's proposals** (§5) with "your proposals are very good,
  let's go from here".

## 3. Brand direction: open choices

- `docs/handoff/brand-lab.html`, also published as a private page at
  https://claude.ai/artifact/BMv2Jb5e7E9fmbnUFSLUp4, is a picker. It offers:
  - **11 Google Fonts candidates:** Space Grotesk, Chakra Petch, Bai Jamjuree, Oxanium,
    Tomorrow, Saira, Titillium Web, Geist, Sora, Exo 2 and Rajdhani. Each sets the wordmark,
    a UI line with Turkish glyphs (ğ ş ı İ ç ö ü) and a button.
  - **4 sky palettes:**

    | Palette | Base | Deep | Pale | Night |
    |---|---|---|---|---|
    | Öğle göğü (noon sky) | `#4a8fe0` | `#1f5fc4` | `#dbe9fb` | `#0b1a2e` |
    | Derin gök (deep sky) | `#3577d4` | `#173f8f` | `#d6e3f7` | `#081326` |
    | Lavanta gök (lavender sky) | `#7f88f2` | `#4a4fc9` | `#e3e6fd` | `#0e1033` |
    | Kuzey göğü (northern sky) | `#4aa3d8` | `#1b6a9c` | `#d8edf8` | `#07192a` |

  - **A live preview:** a sky with clouds, a glass top bar with the wordmark, a page, a glass
    dock, and a day/night toggle.
- **The owner has NOT picked yet.** The first board question of the new cycle is which font and
  which palette. Offer to add the face the owner remembers if they can name or screenshot it.
- **Constraints to check for any face:**
  - full Turkish support;
  - a text weight that stays legible at 13–15 px in dense UI;
  - tabular numerals for page counts and zoom;
  - an open licence, since the project is open source.
- **Light mode is back on the table.** The sky direction implies a light-first look, with night
  as its counterpart; the Colophon look was dark-only. Confirm this with the owner.

## 4. Glass study: liquidglass.onemorethink.dev

This is the reference the owner shared: an MIT-licensed React component library (about 4.3k
stars), installed by copying it in through the shadcn CLI. It needs React 19 and Tailwind v4,
and some parts need a beta "UI SDK".

- **How it renders.**
  - One WebGL2 canvas sits behind the page's own elements and draws every glass surface.
  - The render loop runs only while a spring moves.
  - A plain CSS look is used before the first frame, or when WebGL2 is missing.
  - Under reduced motion, the springs stand still.
- **Public props are few.** For example, GlassButton takes `material: 'clear'|'tinted'`, `tint`
  (0–1, default 0.6), `size` (32/40/48/64 px), `pull` and `tempo`. The look lives in fixed
  shader constants and spring values; refraction, blur and specular are not props.
- **Recto's own `glass-gpu/` (GLS-7, GLS-12…15) already takes the same approach.** It uses one
  WebGL2 context, Clear and Tinted materials, idle stop and a CSS fallback. The reference is
  ahead visually, not technically.
- **Ideas worth taking:**
  1. **Little glass, well placed.** One action, over imagery or colour where the bend shows;
     never every button in a dense form. Recto spread glass over many surfaces, which made it
     feel cheap.
  2. **Physics.** Spring motion, a droplet that pinches off, and two buttons merging ("pull").
     These make glass feel like a material rather than decoration.
  3. **Fixed tuning.** One right set of constants, not many exposed knobs and variants. Recto
     had accumulated tiers and settings.
  4. **Pending state on buttons.** A Promise returned from `onClick` keeps the button pending.
- **A sky-blue ground suits clear glass,** because the bend shows over colour and clouds.
- **Taking the library directly** would bring in Tailwind and shadcn. That is now allowed, but
  it is a stack decision the new lead must make and record.

## 5. Agreed plan

1. **Brand.** The owner picks a font and a palette in the brand lab. The wordmark is the logo.
   Write a small brand sheet: tokens for colour, type scale, radius and motion. Light and night.
2. **Feature decisions.** Show the owner `04-feature-catalogue.md` as a keep/defer/drop table
   and let them mark it. Candidates to defer: compare, batch, OCR, and possibly Office
   conversion.
3. **A new shell as a new app beside the old one** (for example `apps/next`).
   - It reuses `packages/engine` and `packages/document-model` unchanged.
   - Its logic hooks and stores are reused where `02-code-map.md` marks them reusable.
   - The old app stays live until the new one replaces it.
4. **Core flow first:** open → read → organise pages → markup → export. Then the remaining
   features are ported one by one behind flags, each turned on only when the owner likes it.
5. **Pace.** Every UI piece is shown to the owner as screenshots, at desktop 1440×900, tablet
   1180×820 and phone, before it merges. Desktop and tablet come first, phone next.
6. **Retire the decisions that no longer hold.** Supersede them formally first, using the
   decision-rows skill; `03-decisions-digest.md` §6 lists them.

## 6. Working with the owner (learned the hard way)

- The owner writes Turkish, by dictation, so read through transcription slips ("Cloud" means the
  assistant; "CL" means CI). Reply in Turkish. Repo text stays English.
- **Taste goes to the owner; technique you decide and record.** Present 2–3 real options as
  visuals, never a wall of text. The owner judges in seconds and harshly. "AI-slop" looks were
  rejected repeatedly:
  - grain on glass;
  - long explanatory pages;
  - generic READMEs;
  - dense ornamental copy.
- **Keep the owner from manual work.** If something needs their hands, such as a blocked API or
  a settings page, give them one paste-able script or one exact click path.
- **Be budget-aware.**
  - Use the strongest model only for decisions, taste and unknown-cause bugs. Use builders for
    settled specs and cheap readers for lookups.
  - Delegate to keep the lead's context clean.
  - Do not fan out agents without need.
  - CI is costly at about 40 minutes per run. Consider slimming the matrix for the new app,
    for example Chromium-only on PRs and the full matrix nightly or before a release.
- **Admit mistakes plainly and fix them.** In November the lead skipped typecheck after a merge
  and broke 40 test files; say so when it happens.
- **Standing rules that still hold until the new lead revisits them** (03 §6):
  - merge commits only, with no squash, rebase or force-push on others' branches;
  - commits authored as the owner with the session's trailers;
  - no AI model names in repo text;
  - never work around a permission denial.

## 7. Repository tooling the new lead inherits

- **Agents in `.claude/agents/`:**
  - `implementer` (builds settled specs);
  - `reviewer` (reviews a diff before its PR);
  - `design-critic` (screenshots against the quality bar);
  - `Explore` (read-only search);
  - `log-reader` (CI logs).
- **Skills in `.claude/skills/`:**
  - `decision-rows`;
  - `hq-report` (the HQ issue #26);
  - `lean-change`;
  - `merge-queue`;
  - `repo-gates` (tokens, palette and copy gates);
  - `root-cause`;
  - `verify-before-done`.
- **Gates tied to the old design system need revisiting.** `repo-gates` and `design-critic`
  encode Colophon-era token, palette and material rules, so they will fight a new design system
  until they are updated.
- **`gh api` (REST) works in cloud sessions; GraphQL `gh pr` porcelain does not.** Merging over
  the REST API needs the full 40-character SHA.
