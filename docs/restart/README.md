# The restart

Read this first. It holds the state and points to the rest; the decisions log holds the full rows.

## Where we are (2026-12-25)

**The features of 1.0 are built (PRD-46).** What is left is in "The way to 1.0" below.

- The new app is `apps/recto`, over the UI-free `packages/app-core`, `packages/engine` (PDFium in a
  worker) and `packages/document-model`. The old app, `apps/web`, is frozen.
- Live from `develop`: https://erendenizk.github.io/recto/next/ . One unmerged lane at a time is at
  `/recto/preview/` (PRC-43). The site's root shows the old app until the first release.
- From the first release on, `main` is the released app at `/recto/` and stands still, `develop` is
  at `/recto/next/`, and the old app is kept at `/recto/old/` (PRC-50).
- What comes after 1.0 is in [next-release.md](next-release.md).

## What the app does

Opens a PDF (with a password too), reads, finds, selects, copies and marks text; edits the text and
images of a page; draws, erases, adds shapes and text boxes; signs; fills a form; turns, moves,
duplicates, removes, extracts and inserts pages, a blank one too; opens photos as a PDF and recognises
the text of scanned pages (not on the phone yet); keeps unsaved work on the device;
works offline and as an installed app. The phone has an interface of its own: it reads, finds,
signs and shares ([pocket.md](pocket.md)). English and Turkish, by day and at night.

## The way to 1.0

1. The last audit against the eleven criteria of [roadmap.md](roadmap.md), on the live build.
2. A pre-release, `1.0.0-beta.0`: `release.yml` runs for the first time. Asked of the owner first.
3. A week of the owner's own use, on his tablet and phone.
4. 1.0 and the switch of the site's root. Asked of the owner first; he saves open work from an icon
   made at `/next/` before that day.

The README of the repository, GitHub's settings and the announcement are the owner's; the material
for them is prepared.

## Known limits

They go into the release notes, in plain words.

- **Saving** ends a signature's validity (it says so), and drops accessibility tags once pages were
  removed, moved or added, text, an image or a mark that was in the file was changed or removed, or
  a form filled. A file keeps its password (PF-51); locked pages put into an open file are saved
  without one, and it asks.
- **Forms:** nothing is calculated and no format is checked; forms made only in XFA are not filled;
  Find does not look inside fields.
- **A duplicated page** loses its links to other pages and the fields of its form become plain page,
  and each single Duplicate adds the page's fonts and images to the file again (DSN-168).
- **A mark over a filled field** does not hide the field's words in every reader: they lie on top in
  the saved file (PF-48).
- **A text box** cannot hold letters Inter lacks (emoji, ✓, Arabic, Chinese); it says so (TXT-31).
- **Text editing** refuses a paragraph it cannot write truthfully (PF-29); size and font are not
  changed.
- **Fonts:** Chinese, Japanese and Korean letters whose font is not in the file are missing, and the
  app says so.
- **Print** is made of page pictures, 150 dpi or less in long documents (PF-32).
- **A crash** can lose the last 0.1 to 1.8 seconds (PF-31).

## Not proven

- Never run on: a real iPhone, iPad or Android device by us (the owner uses his), an Apple Pencil,
  real Safari, a real graphics card, a printer, a screen reader, Acrobat, Apple Preview, HEIC photos.
- Safari and Firefox are proven only in Playwright's engines (`matrix.yml`, by hand).
- `release.yml` has never run. An open tab of the old app keeps the old app at the root until that
  tab is closed.
- Seen once and not explained: a page not drawn for 40 s after opening (2026-12-25, preview; not in
  117 further tries).

## Rules that still bite

- An edit of the page goes through the one runner in `packages/app-core/src/annotations/edit-runner.ts`;
  nothing edits a document outside it.
- The cores are proven together by `packages/app-core/src/together.engine.test.ts`; a core that
  changes how edits are made extends it.
- A Pages deploy is a whole site and only from `develop`. A push to `preview` deploys nothing:
  dispatch `deploy.yml` on `develop` after it.
- A text measure proven only on this machine is not proven: CI's Chromium hints text.

## The rest

- [working.md](working.md): how the work is run, and what it costs.
- [roadmap.md](roadmap.md): the plan and what "finished" means.
- [features.md](features.md): every feature, Core, Later or Out.
- [next-release.md](next-release.md): 1.1 and later.
- [pocket.md](pocket.md), [phone.md](phone.md): the phone. [glass-kit.md](glass-kit.md): the glass.
- [ledger.md](ledger.md): what went wrong and what was learned.
- [log-2026-12.md](log-2026-12.md): this file as it grew in December; a record, open it for a reason.
- [handoff/](handoff/README.md): the old app, for porting.
- [Decisions index](../process/decisions.md).
