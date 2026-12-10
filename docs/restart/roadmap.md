# Recto 1.0 roadmap

Lead's plan of 2026-12-10, in force. The owner read it and told the lead to run the work by it;
the three questions are unanswered, so the lead's defaults stand until the owner says otherwise.

This is the English text of the owner-facing page [roadmap/](roadmap/index.html), which is in
Turkish. Where the two differ, the page is the source. How the work is run day to day (lanes,
agents, budget) is in [working.md](working.md).

**Goal:** a finished PDF editor whose link the owner can send to a friend, a colleague or an
employer without writing an explanation next to it. This file says how we get there, what is in
and what is out, and what the lead asks of the owner.

## In short

- **What.** A 1.0 built on five jobs: read, mark up with the pen, edit text, fill and sign,
  organise pages. Each ends in a save you can trust.
- **How.** Design language first, then the jobs one at a time. Each closes on the preview
  address, with the owner's approval. The old app stays where it is until launch day.
- **How long.** The lead's estimate is 5 to 7 weeks. The owner's looks set the pace: about 16
  looks in total, each 5 to 10 minutes.
- **Now.** The scaffold and the fast checks are live. The engine bridge, the viewer core and the
  three layout directions are done and under review. The preview address and the glass
  prototype are in progress.
- **From the owner.** Approval of this plan and the three questions at the end. Where the owner
  does not answer, the lead goes ahead with its recommendation.

## Evaluation

### Why the old Recto never felt finished

Features were not missing; there were too many. The old app has 45 features, about 27 dialogs,
about 20 frame pieces, about 10 menus and 3,431 strings in two languages. Every new feature
added a surface. Every surface needed its own care: empty, loading, error, Turkish, English,
tablet and phone. The care was split across the surfaces and was enough for none of them.

Glass covered this up. With glass on every surface, in three kinds, the hierarchy was lost:
nothing was left to show what mattered. That is why it looked cheap.

### What is solid

The invisible part is in good shape and stays as it is. It took the longest; rewriting it would
be the real waste.

- **Engine** (57k lines): page rendering, standards-correct writing of marks, two-tier text
  editing (reuses the same font, reads the result back and verifies it), verification before
  save.
- **Document model** (9k lines): page layout, unlimited undo, recovery.
- **Pen system:** pressure-sensitive ink, saved pens, hold to snap to a shape, eraser, a test
  that measures latency, input rules that tell pen from finger.
- **Session recovery:** the document, the changes and the position come back even if the tab
  closes.

### What is different this time

- **A surface budget.** Every dialog and menu in 1.0 is counted. The budget is below.
- **Design before code.** The owner decides on real screens; code is written after that
  decision.
- **One visible job at a time.** Two unapproved piles never build up at once.
- **"Done" is written down.** Eleven criteria, each ticked with its evidence on launch day.
- **Order by the owner's priority.** Wherever we stop, we hold a whole product. At the end of
  phase 3 there is a complete "read and mark up with the pen" app.

### What the lead must say plainly

- The lead cannot try a real Apple Pencil or a real tablet. The pen's feel is measured in the
  owner's hand; short device looks are planned for it.
- The lead cannot make taste decisions. It prepares options and gives its pick and the reason.
- The biggest risk is not technical: it is the scope growing again. A rule for it is proposed
  under Risks.

## What "finished" means

On launch day each of these eleven is ticked with its evidence. If one is missing, there is no
launch.

1. **No explanation needed.** Someone arriving for the first time has opened their own PDF, or
   started trying the sample, within five seconds.
2. **No dead ends.** Every feature works end to end: open, change, save, open in another reader,
   see the same thing.
3. **No half-done work shows.** No "coming soon", no button that does nothing, no trial
   features.
4. **Every state of every screen is designed.** Empty, loading, error, offline, a very long
   file name, one page, five thousand pages.
5. **The pen writes like a notebook.** On a tablet it draws the moment the pen touches, the palm
   leaves no mark, there is no lag you notice.
6. **No data loss.** Zero known loss bugs. Work comes back even if the browser closes.
7. **Works everywhere.** Chrome, Edge, Safari (Mac and iPad), Firefox. Offline after the first
   visit.
8. **Both languages complete.** Turkish and English read as if written by hand; no mixed
   language.
9. **Accessible.** The main flow can be completed with the keyboard and a screen reader;
   contrast AA.
10. **The brand is consistent.** Type, colour, icons, the share image and the images in the
    README look as if made by one hand.
11. **The owner used it for a week in their own work** and felt no need to go back to another
    tool.

## The scope of 1.0

Updated to the owner's last message. The measure: when you open a PDF, you can touch every
aspect of it in the best way. Changed items are marked.

| Job             | In 1.0                                                                                                                  | Later, behind a switch                                                                                                  |
| --------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Open and read   | Opening a file, recent files, the sample PDF, scrolling and zoom, selecting and copying text, find, the outline, links  | Outline editing                                                                                                         |
| Pen and markup  | Pen, saved pens, eraser, highlighter, underline and strikethrough, shapes, text box, note, selection and properties     | Lasso (first in line), stamps                                                                                           |
| Text and images | Editing existing text, moving a paragraph, find and replace. Moving, resizing, replacing and adding images (question 2) |                                                                                                                         |
| Fill and sign   | Save the signature once, then tap and place (new). Form filling (question 1)                                            |                                                                                                                         |
| Pages           | Page grid, reorder, rotate, delete, duplicate, extract, insert, merge documents, tabs                                   | Split, crop, resize                                                                                                     |
| Save and trust  | Save, save a copy, share, print, autosave and recovery, unlimited undo, working offline, the "on this device" indicator | Redaction, password, document info, smaller copy, page numbers and watermark                                            |
| App             | Settings (language, appearance, motion), keyboard shortcuts                                                             | Command palette, phone edition                                                                                          |
| Convert         |                                                                                                                         | PDF from images, text and Markdown to PDF, OCR (moved to the end). Office last; the lead asks again when its turn comes |

Out: the comments panel, form creation, certificate signing, Bates numbers, camera scan, batch
jobs, compare, Labs trials, the old glass and the cover Library. Their code stays in the old app
and the engine; nothing is deleted.

The feature-by-feature list is [features.md](features.md).

### Surface budget

|                        | Old app                       | 1.0 target               |
| ---------------------- | ----------------------------- | ------------------------ |
| Features               | 45                            | 23                       |
| Windows and dialogs    | about 27                      | at most 8                |
| Menus                  | about 10                      | at most 4                |
| Tool surfaces          | palette, strip, capsule, dock | one toolbar, one sidebar |
| Strings (per language) | 3,431                         | under 900                |

The targets are limits the lead set. They become final when the design direction is chosen; from
then on, adding something means taking something out.

## Craft rules

Every design and code decision checks these ten rules. When two conflict, the higher one wins.

1. **Paper leads.** The interface stands around the document, not on top of it. While reading,
   most of the screen belongs to the document.
2. **Nothing is lost.** Every action can be undone. Unsaved work survives the browser closing.
3. **The pen does not wait.** No mode is chosen to start writing with the pen. The stroke starts
   under the tip.
4. **Every tool has one place.** No second route to the same job, except the keyboard.
5. **One main action per screen.** The eye knows where to look.
6. **Honest.** What cannot be done is said plainly: before typing if the font does not match,
   while signing if the signature is an image.
7. **Little ornament.** If glass stays, only on floating controls. Panels are flat. No texture,
   grain or sheen.
8. **Motion carries meaning.** A thing shows where it came from and where it goes. No motion for
   decoration. Reduced motion is respected.
9. **Short, concrete language.** A button says what it does. An error says what happened and
   what to do.
10. **The document does not leave the device.** No server, no measurement. This is visible and
    verifiable.

## Phases

The order follows the owner's priorities: after the reading frame come the pen, text editing and
the signature. Page work comes after them. Durations are estimates, in days.

| #   | Phase                        | Estimate     |
| --- | ---------------------------- | ------------ |
| 0   | Foundation                   | mostly done  |
| 1   | Identity and design language | 2–4 days     |
| 2   | Open and read                | 3–5 days     |
| 3   | Pen and markup               | 5–8 days     |
| 4   | Text and images              | 4–7 days     |
| 5   | Fill and sign                | 3–4 days     |
| 6   | Pages                        | 3–5 days     |
| 7   | Save and trust               | 3–5 days     |
| 8   | Polish                       | 5–8 days     |
| 9   | Launch                       | 2–3 days     |
| 10  | After 1.0                    | wave by wave |

### 0. Foundation (mostly done)

**Aim.** Ground on which the new app can grow beside the old one without touching it, and a
cheap, fast set of checks.

**Done.**

- The new app and the UI-free core package are set up beside the old one (PR #201, merged).
- Pull-request checks went from 40 minutes to a few minutes. The old large test suite runs only
  by hand and on `main`.
- The engine bridge moved into the new core: it opens a real PDF and draws a page (PR #202, in
  checks).
- The glass study and trial, the brand lab, the feature table, the decision rows.

**In progress.**

- The viewer and motion core: done, under review.
- Three layout directions, three screens each: ready; the lead reviews them and sends them to the
  owner.
- The preview address: erendenizk.github.io/recto/next/, with a version stamp.
- The prototype of our own glass engine.

**Remaining.** The file and workspace core, the in-app feature switches panel, the translation
scaffold.

**Exit gate.** The owner opens the preview address on their tablet, the new app loads, and it
says which version it is.

### 1. Identity and design language (2–4 days)

**Aim.** Every later screen is built from the same small kit. The owner approves the look once,
on real screens.

**Contents.**

- Type: Funnel Display (logo and headings), Funnel Sans (interface). One scale of six sizes.
- Colour: the "Öğle" blue, greys tilted slightly to blue, a light theme and its night
  counterpart, four meaning colours (danger, success, warning, info).
- Layout: one of three directions (Single dock, Top strip, Side rail). Each direction comes with
  the opening, reading and markup screens.
- Glass: yes or no after the prototype. If yes, only on floating controls.
- Measures: one row height (40 px on desktop, 48 px on touch), an 8 px spacing grid, two corner
  radii, two shadows.
- Parts: button, icon button, toolbar, menu, dropdown, dialog, text field, slider, picker,
  notification, tooltip. That is all.
- Icons: one family, one stroke weight, about 40 icons. Candidates side by side.
- Motion: three springs (fast, soft, elastic) and a plain counterpart for each.
- The pen toolbar: because it is the heart of the product, the layout of pens, colours, width
  and eraser comes here as a separate options study.
- Brand: the word "recto", the tab icon, the app icon, the share image.
- Language: short writing rules for Turkish and English.
- The system page: every colour, measure and part lives inside the preview app. That is the one
  source.

**The owner's looks.** Three: layout direction and glass; the pen toolbar and icons; three
screens built from real parts.

**Exit gate.** The owner has approved the three main screens built from real parts. Colour and
measure are defined in one file only, and a check enforces it. Contrast is measured in both
themes.

**How it runs.** Options are produced in parallel. Decisions are made in order; each rests on the
one before.

### 2. Open and read (3–5 days)

**Aim.** Someone who clicks the link is reading their own PDF within seconds. This is the frame
every other job sits in.

**Contents.**

- Opening screen: drag and drop, choose a file, recent files, the sample PDF. No intro page.
- Reading: continuous scroll, pinch and wheel zoom, fit to width and to page, page indicator, go
  to page.
- Text: select and copy.
- Find: results list, next and previous, highlight on the page.
- Sidebar: thumbnails, outline and find in one place.
- Links: inside the document and external.
- Settings, first version: language; light, night or system; reduce motion.
- Privacy indicator: "on this device".
- Hard files: password-protected, damaged, very large. A proper screen for each.
- Keyboard: the basic shortcuts.

**The owner's looks.** Two: on desktop and on tablet.

**Exit gate.** In a 500-page document the first page arrives in under 1.5 seconds. No blank page
shows while scrolling fast. After zooming, the page is sharp within 150 ms. The same in Chrome,
Safari and Firefox. The numbers are targets; they become final at the first measurement.

**How it runs.** The UI-free core is already being ported (engine, viewer, files). The interface
is one lane.

### 3. Pen and markup (5–8 days)

**Aim.** With a pen in hand, Recto behaves like a notebook app. The pen draws, the finger
scrolls, the palm is ignored.

**Contents.**

- Input rule: with the pen you write without choosing a mode. With mouse and trackpad the tool
  is chosen explicitly. The old app's 22 input tests are ported with it.
- Pen: pressure-driven width, saved pens, recent colours, eyedropper, hold to turn the stroke
  into a straight line, rectangle, ellipse or arrow.
- Highlighter: freehand and over selected text. Underline, strikethrough.
- Eraser: stroke eraser.
- Shapes: rectangle, ellipse, line, arrow.
- Text box and note.
- Selection: tap, move, resize, change colour and width, delete. One small bar next to the
  selected thing.
- Undo: for every stroke.
- Thin save: a plain "save a copy" comes in this phase. What you draw is really in the file.

**The owner's looks.** Three: the pen's feel on day one (drawing only, no interface), the
toolbar, the final state.

**Exit gate.** The owner writes a page by hand on an iPad: no lost strokes, no palm marks, no lag
they notice. The saved file looks the same in Apple Preview, Acrobat and Chrome. The toolbar is
reachable with one hand in landscape and portrait.

**Worth knowing.** As far as the lead knows, Safari does not expose the Apple Pencil double-tap
gesture to web apps. Switching between pen and eraser is one tap on the toolbar.

### 4. Text and image editing (4–7 days)

**Aim.** Fix a sentence in the document, where it is written, in the font it is written in.

**Contents.**

- Editing in place: double-click or tap the text, type.
- Paragraph: lines reflow, the paragraph moves.
- Font: the document's font is reused first and the result is read back and verified. If that
  fails, a fallback font is used, and this is said before typing.
- Find and replace.
- Images (question 2): select, move, resize, replace, delete, add a new image.
- Limits: text kinds that cannot be edited are refused in one sentence. Recto does not try to
  act like a word processor.

**The owner's looks.** Two.

**Exit gate.** The test suite of real PDFs is green. The edited file opens the same in three
readers. ğ, ş, İ, ı are written correctly at every tier.

### 5. Fill and sign (3–4 days)

**Aim.** Save the signature once. Then, in every document, tap and place.

**Contents.**

- Creating a signature: draw with the pen, type, or upload a photo. Stored on the device; there
  can be several; one is the default.
- Placing: the sign button, then one tap on the page. It moves and resizes, and stays sharp at
  every zoom.
- Form filling (question 1): text field, checkbox, option, dropdown. Tab moves between fields.
- Honesty: it says plainly that this is a visual signature, not a certified one.
- A new idea, if the owner wants it: initials. Puts the saved initials in the same corner of
  every page in one step. A common need in contracts in Turkey.

**The owner's looks.** One.

**Exit gate.** With a saved signature, from opening a contract to saving the signed copy takes at
most five taps and 30 seconds. Filled fields show in Acrobat and Preview.

### 6. Pages (3–5 days)

**Aim.** Arrange the document's pages like sheets of paper spread on a table.

**Contents.**

- Grid: all pages. Select by click, by sweep and by marquee. On touch, by long press.
- Reorder: drag; the other pages make way.
- Operations: rotate, delete, duplicate, extract to a new document, insert a blank page or pages
  from a file.
- Merge: several documents open in tabs, pages move between them, all merge into one document.
- Keyboard: a shortcut for every operation.

**The owner's looks.** One.

**Exit gate.** Reordering 200 pages is smooth. When three files merge, the outline, links and
form fields are kept. Every page operation can be undone.

### 7. Save and trust (3–5 days)

**Aim.** The user trusts, without thinking, that their work will not be lost and that the file is
written correctly.

**Contents.**

- Save: over the file where the browser allows it. Save a copy, share (on touch), print.
- Verification: the file is checked before it is handed over. If there is no problem, it is
  invisible.
- Autosave and recovery: the tab closes or crashes; on return the same documents, changes, undo
  history and position are there.
- What is stored on this device: visible, and cleared with one tap.
- Signed files: open locked; unlocking warns.
- Offline: the app can be installed, works without internet after the first visit, and an
  update asks "ready"; it does not change by itself.

**The owner's looks.** One.

**Exit gate.** In a test the browser is closed 20 times in the middle of editing; 20 times the
work comes back. No network request leaves for anything but our own address. The offline test is
green.

### 8. Polish (5–8 days)

**Aim.** The phase that gives the feeling of care. The old Recto never managed it, because there
was too much surface. This phase is not shortened.

**Contents.**

- State inventory: for every screen, empty, loading, error, offline, long name, one page, five
  thousand pages. As a table, with screenshots.
- First encounter: a new sample PDF designed in the brand's voice. It teaches by doing: "fix
  this sentence", "sign here", "delete this page".
- Small interactions: hover, press, focus and drag states for every part. Durations
  consistent.
- Error sentences: every error code has a sentence and a next step.
- Accessibility: the main flow by keyboard from start to end, screen reader names, contrast AA,
  44 px touch targets, high contrast mode.
- Performance budgets: first load size, start time, scrolling, pen latency and memory are
  measured on every check run.
- Browsers: full test on Chrome, Edge, Safari (Mac and iPad), Firefox.
- Language pass: every string is read on its screen, in both languages.
- Fresh eyes: an independent critic who did not do the work reviews every screen against the
  criteria. Then the owner.
- A week of use: the owner uses it with their own real documents. Anything that sends them back
  to another tool is fixed before launch.

**The owner's looks.** Two, plus a week of use.

**Exit gate.** Items 1 to 10 of the "finished" list are ticked with their evidence.

### 9. Launch (2–3 days)

**Aim.** The new Recto is at the main address. Everything around it has the same care as the
product.

**Contents.**

- Switch-over: the new app comes to the main address; the old one is removed.
- Phone: as decided in question 3.
- Material for the README: screenshots and a short screen recording. The owner writes the text;
  the lead only prepares the images and the correct facts.
- Brand files: the share image, the icon set, the repository description.
- Repository tidy-up: old docs to the archive, a short contribution guide, the licence and
  third-party notices (PDFium, fonts).
- Release: the 1.0.0 tag and a short release note.
- What the lead will ask that day: whether the owner wants their own domain, and what to do about
  the documents the old app stored on devices.

**The owner's looks.** One, the last check before launch.

**Exit gate.** All eleven items are ticked. The owner sends the link to someone.

### 10. After 1.0 (wave by wave)

**Rule.** Every feature comes behind a switch inside the app. It is turned on when the owner has
seen and approved it. One at a time.

- **Wave 1.** Closest to PDF editing: lasso, redaction, split, crop, resize, password, document
  info, outline editing.
- **Wave 2.** Page numbers and watermark, smaller copy, flatten, save as images, stamps, command
  palette.
- **Wave 3.** The phone edition, with editing.
- **Wave 4.** Conversion: PDF from images, text and Markdown to PDF, OCR. Office last; it may be
  dropped.

## How a slice closes

No visible job is called "done" until it passes these eight steps. After the owner's approval,
nothing that changes the look merges without being shown to the owner.

1. It works end to end on the preview address, with a real file.
2. The lead has looked at the desktop (1440×900) and tablet (1180×820, touch) screenshots.
3. The empty, loading and error states exist.
4. Turkish and English are complete.
5. It can be done with the keyboard; names are right in a screen reader.
6. The logic has a test and the flow has an end-to-end test; the checks are green.
7. An independent design critic has looked, and what they found is fixed.
8. The owner has seen it and said yes.

## Working order

Lanes, what runs in parallel and the agent budget: [working.md](working.md).

Memory: the decisions and this roadmap live in the repository under `docs/restart/`. They are
updated when each phase closes. A new session can carry on from where we stopped by reading that
folder only.

## Risks

| Risk                              | Measure                                                                                                                                                                             |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The scope grows again             | The 1.0 list freezes with the owner's approval. A new idea goes on the "later" list. For something to enter 1.0, something must leave.                                              |
| The project is left half-done     | Every phase ends in a usable state on the preview address. Because the order follows the owner's priorities, wherever we stop there is a whole product.                             |
| The design does not settle        | Options come as real screens, two or three of them. If it has not settled after two rounds, the lead changes method: the owner shows apps they like and the lead builds from there. |
| The pen lags on iPad              | Measured on the owner's device on the first day of phase 3, before the interface is built. If there is a problem, the fix is sought that day, not left to the end.                  |
| The lead cannot try a real device | The owner's short device looks and the version stamp. The lead works with touch emulation and WebKit tests; the owner sees the rest.                                                |
| Expectations of text editing      | The limits are said plainly in the interface. The test suite of real PDFs runs on every change.                                                                                     |
| Glass slows things down           | Decided after the owner has seen the prototype on their own tablet. The state without glass is designed from the start as an option, not a fallback look.                           |
| Debt carried over from old code   | Code is copied slice by slice and cleaned. The new app imports nothing from the old one. An independent review looks at risky ports.                                                |
| Two apps at the same address      | Separate storage keys are set up. Keeping the old app's cache from covering the preview is the preview lane's job.                                                                  |

## The owner's part

The lead leaves no manual work to the owner. What it asks is to look, choose and try on a device.

| Phase   | What the owner looks at                                                   | Looks |
| ------- | ------------------------------------------------------------------------- | ----- |
| 1       | Layout direction and glass; the pen toolbar and icons; three real screens | 3     |
| 2       | Opening and reading, desktop and tablet                                   | 2     |
| 3       | The pen's feel, the toolbar, the final state                              | 3     |
| 4       | Text editing, images                                                      | 2     |
| 5, 6, 7 | Signature and forms, pages, save                                          | 3     |
| 8       | The polish pass, then a week of use in their own work                     | 2     |
| 9       | The last check before launch                                              | 1     |

Beyond these, only the README is the owner's. When something looks wrong, a screenshot and one
sentence are enough; the lead reads from the stamp which version the owner was looking at.

## Questions

Unanswered. Where the owner does not answer, the lead goes ahead with its recommendation.

### 1. Form filling in 1.0?

- **Yes, in the same phase as the signature.** Lead default, owner has not answered. Most
  documents that get signed also have fields to fill. The engine side is solid; the interface
  is a medium-sized job.
- Later, behind a switch.

### 2. Image editing in 1.0?

- **Yes.** Lead default, owner has not answered. If "touch every aspect" covers text and pages,
  it covers images too: move, resize, replace, add.
- Later, behind a switch.

### 3. What does someone arriving on a phone see on launch day?

- **Open, read and find in the new design; no editing.** Lead default, owner has not answered.
  The reading frame is built to fit a narrow screen anyway, so the extra cost is low. The full
  phone edition comes in wave 3.
- The old phone edition stays a while longer.
- A single screen that says "open on a tablet or a computer".

## Assumptions

Unless the owner objects, the lead assumes:

- Type: Funnel Display and Funnel Sans. Blue: "Öğle". Light theme first, with its night
  counterpart.
- Lasso after 1.0, at the start of the first wave.
- OCR in the last wave; camera scan is out.
- The phase order as above: reading, pen, text, signature, pages, save.

If the owner approves, the lead:

- records this roadmap in the repository and freezes the 1.0 list;
- runs the core lanes marked "next" in parallel until Saturday 2026-12-12 07:00 (Istanbul);
- brings the owner's first look: the three layout directions and the glass prototype, both the
  same day.
