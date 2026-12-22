# Recto on a phone

A study of 2026-12-22, not a build and not a decision. The owner asked for a real adaptation of the
design, not a port. The decision is his: one of two directions, below. PRD-45 still holds: on launch
day a phone reads; editing on a phone comes later. The plan at the end keeps to that order.

**How it was checked.** Playwright's Chromium with touch, scale 2, at 390×844 and 360×740, light and
night, on the preview build (`7df2992f` locally, `812669d` live). Not checked: a real phone, Safari,
a real software keyboard, Android's back gesture. Words like "should" below mark what follows from
the code or from a source, not from a phone in the hand.

## 1. What fails today

**The first finding is a bug on any narrow window, not only on phones.** The search and more piece
lies on top of the mode pill and takes its presses. Pressed on glass, nothing happens. Measured on
the live build in Turkish:

| Window width | Read | Edit | Pages |
| --- | --- | --- | --- |
| touch, 580 and wider | works | works | works |
| touch, 480 to 570 | works | works | **dead** |
| touch, about 370 to 470 | works | **dead** | **dead** |
| mouse, 470 to 540 | works | works | **dead** |
| mouse, about 360 to 460 | works | **dead** | **dead** |

At 370 and below Read is covered too. In English the limits are about 60 px lower, because "Saved"
is shorter than "Kaydedildi". At 1440 the buttons work on both builds. This matches the owner's
report that the pen and pages buttons did nothing; whether his window was that narrow is not known.

| Where | What fails | Measured |
| --- | --- | --- |
| Opening | Nothing. It fits | two sheets, 153×268 each with label, at 390 |
| Top bar | Four pieces need about 480 px and have 358. The name is cut to one letter | mode x 120 to 268, search x 182 to 282 |
| Reading | The page is small | page 342 of 390 px; 11 pt text is 6.3 px high at the 43 % fit |
| Reading | A double tap does not zoom. `zoom-controller.ts` has it; the reader does not call it | page 342 px before and after |
| Edit | The rail covers the start of every line | 52 wide, 44 of the page's 342 px |
| Edit | The rail is taller than what is left with a keyboard or a browser bar | 547 high; at a 510 high window it starts at y −20 |
| Edit | Entering it turns on Edit text, so a tap meant for looking opens an editor | default tool |
| Shapes | The tool pill leaves the screen; the last ink and all widths cannot be reached | 542 wide |
| Images | "Add image" is cut | 397 wide |
| Pen, text box | Fits at 390; at 360 it runs against the right edge, with no margin | 345 wide |
| Sign card | Cannot be used. Draw, Clear and **Save are off the screen** | 560 wide, x −84 to 476 |
| Pages | One column; two and a half pages on a screen | thumbnail 136×192 |
| Find | Works. It wraps to a second row by itself | field 100 wide for the text |
| Find, password, typed signature | Safari zooms the page when a field under 16 px takes the keyboard | our text is 15 px |
| Edit text | With the keyboard up nothing moves the line or the colour pill clear of it. The text box tool does move (`TextBoxLayer.tsx`); paragraph editing does not | from the code; a shorter window was tried, a real keyboard was not |
| Menu | Fits; it opens at the top, far from the thumb | 240×339 |

The dark box in the screenshots is the preview's chooser for the pages motion, not the app. The
screenshots and the mock pages are not in the repository.

## 2. What people do with a PDF on a phone

| What | Source | Strength |
| --- | --- | --- |
| 46 % review documents on a phone, 27 % sign contracts there; four in five are at ease signing; nearly one in three is not at ease editing | [Adobe, 1,000 US employees, 2025](https://www.adobe.com/acrobat/resources/mobile-tech-troubles-research.html) | Vendor survey, read as a search summary |
| "a Letter or A4 page shrunk to a phone screen … roughly 45 % of its size", so 11 pt text is about 7 px | [Nextcloud viewer, issue 1635](https://github.com/nextcloud/files_pdfviewer/issues/1635) | First-hand, read. The same as our measurement |
| People move documents to a reader such as KOReader so that PDF text fits the screen | [F-Droid forum](https://forum.f-droid.org/t/pdf-click-to-reflow/34839) | First-hand, search summary |
| One person filled tax and pay forms on a phone in Apple's Preview; wrongly guessed fields could not be removed | [MacRumors forum](https://forums.macrumors.com/threads/preview-app-is-unusable-how-is-it-this-bad-right-before-release.2464740/) | First-hand, search summary |
| A form that took 3 minutes took an hour after an update, because taps opened the wrong box | [Acrobat reviews, Google Play](https://play.google.com/store/apps/details?id=com.adobe.reader&hl=en_US) | First-hand, search summary |
| "make it easier to hide the toolbar"; anger at being asked to sign in to look at a PDF | [App Store reviews](https://apps.apple.com/ph/app/acrobat-reader-pdf-editor/id469337564?see-all=reviews&platform=iphone), [review collection](https://justuseapp.com/en/app/469337564/acrobat-reader-pdf-editor/reviews) | First-hand, search summary |
| Half of the people seen used one hand (49 %), 36 % cradled the phone | [Hoober, 2013, about 1,300 people](https://www.uxmatters.com/mt/archives/2013/02/how-do-users-really-hold-mobile-devices.php) | Observation, old; he has since said the thumb zone is a weaker guide than it was taken for |

No independent count of phone tasks was found. Figures such as "63 % of views are on phones" repeat
across blogs without a method and are not used here.

**The order this gives our jobs on a phone** (our reading of the sources):

1. Open what someone sent, and read it.
2. Find a word or a page.
3. Sign it, and fill it in.
4. **Send it back.** On a phone, saving means sharing. We have no share action.
5. Mark a line.
6. Fix the pages: turn, delete, take one out.
7. Change a word in the text. Rare and slow with a thumb, but it is ours and few have it.

On the desktop our order is read, pen, text, sign, pages. On a phone sign and send move up; shapes,
images and the lasso move behind a plus.

## 3. Every piece: stays, changes or goes

Rules for all of them:

- **Edge.** 12 from the sides, not 16. The page keeps 8, so it is 374 wide at 390 (9 % larger).
- **Size.** Controls stay 44 and pieces 52. A row holds at most **six** controls: 292 px, which fits
  360. Nothing scrolls sideways.
- **Reach.** What is pressed often is at the bottom. The top holds the name, undo and the one solid
  button.
- **Safe areas.** Pieces rest on `env(safe-area-inset-*)`; the page is cut under the status bar so
  the clock stays readable. This needs `viewport-fit=cover`, which `index.html` does not set.
- **Keyboard.** The bottom row rides on `visualViewport`. Safari has no VirtualKeyboard API
  ([compat data](https://github.com/mdn/browser-compat-data/blob/main/api/VirtualKeyboard.json)) and
  iOS 26.0 could leave `visualViewport` shifted after the keyboard closed (WebKit 297779, reported in
  [this issue](https://github.com/longbridge/nsh/issues/6401)), so the place is measured again when
  the field loses focus.
- **Fields** are 16 px, or Safari zooms in: a 14 px field gave a zoom of 1.142 in the same issue.
- **Gestures.** One finger scrolls until a tool is chosen. Nothing is dragged from the left or right
  edge: that is Android's [back gesture](https://developer.android.com/training/gestures/gesturenav)
  and Safari's.

| Piece | Verdict | On a phone |
| --- | --- | --- |
| Opening sheets | Stays | The same two sheets and the same growth. "Open a PDF" moves down to the thumb |
| Wordmark | Goes while reading | It stays on the opening screen. Its place goes to the document's name |
| Name | Changes | Name, and the page number under it ("2 / 5") |
| Mode pill | Changes | Goes down and joins find and more in one bar of five, 249 wide |
| Rail | Goes | The bar turns into the tools. A side rail costs 13 % of the page, and its dock setting goes with it |
| Tools | Change | Pen, highlighter, eraser, edit text, sign, plus. Behind the plus: text box, shapes, image, select |
| Tool pills | Change | One row over the bar, shown when the chosen tool is tapped again; the tool wears its colour. At 360 the three widths become one control that steps. Shapes: the kind is chosen in the plus, so the row holds only inks |
| Page pill, zoom | Go | The number is under the name. Zoom is pinch and double tap; the readout is not needed |
| Save | Changes | The one solid button: Save, then Share when the file is up to date. In edit it reads Done |
| Undo, redo | Change | Top left while editing, where the name was |
| Find | Changes | The bar turns into the find row and rides on the keyboard; the field is about 200 wide at 390 |
| Menu | Changes | The same rows and the same 240, opening upwards from its control |
| Notices, print line | Change | Full width, over the bar, never under it. Same words |
| Sign card | Changes | A card at the bottom, full width: the pad 358×130 with the same ratio, one row under it. Saved signatures are a tap away. Turning the phone gives a wider pad |
| Placing a mark | Changes | Drag to move and corners to size stay. The pill beside the thing stays, clamped to the screen |
| Editing text | Changes | On the press the page zooms until the line's text is at least 16 px and brings it between the top row and the keyboard. Colours, bold and italic ride on the keyboard. Done puts the page back |
| Pages grid | Changes | Two columns up to 6 pages, three above. With pages selected the bar turns into rotate, duplicate, extract, delete, clear |
| Reorder | Stays | Hold and drag, as now (450 ms), scrolling at the top and bottom |
| Flights | Stay, shorter | The pages in view fly; the rest are there. On a phone the grid mounts fewer, so it should cost less than on a tablet; not measured |
| Tooltips | Go | No hover. Names stay for screen readers |
| Glass | Stays, less of it | Two pieces at rest and three at most. While reading, scrolling down takes them away and a tap brings them back; never with a screen reader, never in edit |
| Sky | Stays | It is drawn once per size. A phone page covers most of it |

## 4. Two directions

Static pictures with the app's tokens, icons and sample. The glass is an imitation in CSS.

**A. One bar.** Everything rests in one bar at the bottom. It holds the three modes, find and more,
and it *turns into* what the mode needs: tools, page actions, the find row, colours on the keyboard.
This is the app's own motion (DSN-119) and its own pieces, so the phone is the same product.

- For: every control is visible; one place to look; six controls fit 360; nothing covers the start
  of a line; both hands reach it.
- Against: two rows stand over the page while a colour is chosen. A stroke low on the page must be
  scrolled up first.

**B. The page first.** Reading shows three small things at the bottom: page number, find with more,
and one blue pen. The pen opens a short rail over the thumb. Pages is a sheet pulled up over the
page. A paragraph's colours stand beside the paragraph.

- For: the emptiest reading screen; the sheet keeps the page in sight.
- Against: the rail covers the end of lines, sits on Android's back edge and needs a mirror for the
  left hand; Pages hides behind a number, so it must be learnt; it adds a sheet and a floating
  button that the design does not have.

**The pick is A.** It answers the question asked, which is how our system lives on a phone, with the
pieces we already have. B looks calmer on its first screen and costs more on every other. One thing
is worth taking from B after A works: colours beside the paragraph when there is room.

**One question of taste for the owner:** whether the bar leaves while reading, or stays. The pick is
that it leaves on scrolling down.

## 5. Build plan

Each slice is one lane and closes on a real phone. One layout switch (`compact`, under 600 px wide)
decides; no second app.

| # | Slice | What the core needs |
| --- | --- | --- |
| 0 | **Now, for every window:** under 600 px no piece lies on another, and all three modes answer. A test presses each button at 600, 480, 390 and 360 | nothing |
| 1 | The frame: name with page number, the bar, the solid button, menu upwards, safe areas, notices | nothing; new rects in `system.ts` |
| 2 | Reading: page inset 8, double tap, pieces leave on scroll, find on the keyboard, 16 px fields | nothing; the double tap is in `zoom-controller.ts` |
| 3 | Share | a `shareDocument` beside `saveCopy`: `prepareExport`, then `navigator.share` with a file. The browser wants a fresh press, so a slow export must end in a second one |
| 4 | Pages: columns, the bar's actions, extract to share | nothing for the grid (`layoutPagesGrid` takes a width); extract hands its file to slice 3 |
| 5 | Sign: the bottom card, then share | nothing |
| 6 | Pen, highlighter, eraser; no tool on at entry; the plus | nothing; the input rules hold (`mark/input.ts`) |
| 7 | Edit text with the keyboard | a zoom request that lands a rect at a size and gives the old view back |
| 8 | Form filling, after its own approval (PRD-45) | the field store; the engine lists and sets fields already |

Slices 0 to 2 are launch day under PRD-45 (open, read, find). Slice 3 is small and makes reading
useful, so the lead may ask for it on launch day. Slices 4 to 7 need the owner's word to come forward
from wave 3.

**To measure on a real phone before slice 6:** first stroke, the glass's cost in a frame, memory with
a scanned file. iOS stops a page's graphics process near 300 MB; one reader app logged it between 300
and 455 MB with a scanned score ([readest 6526](https://github.com/readest/readest/pull/6526)). Our
page bitmaps are far under that (about 7 MB a page at 390 and scale 3, by arithmetic), but the images
inside a scan are decoded by PDFium in the worker, and that has not been measured.

## What could not be checked

- A phone, an iPhone above all; the keyboard, the back gesture and the glass on a real GPU.
- Adobe, app store and forum pages: this machine cannot open them. Those rows come from search
  summaries, as marked. GitHub pages and the compat data were read.
