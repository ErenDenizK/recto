# Recto Pocket Edition

A study of 2026-12-22 and a plan, not a build. The owner tried the app on his phone and asked for a
version made for the phone, "tamamen mobil". It goes with a clickable prototype that the lead shows
him. It replaces the two directions and the build plan of [phone.md](phone.md); that file's sources
and its order of jobs stand. [user-needs.md](user-needs.md) is about every device.

**What needs the owner's word.** PRD-45 says a phone reads on launch day and edits later (wave 3).
This plan keeps that order: lanes 1 to 3 are launch day, the rest waits for him. The prototype shows
all of it so that he can judge the whole. Share is new and is on no list yet. Since 1.1 the phone
edits (PRD-47): lanes 5, 7 and 8, and filling a form.

**How it was measured.** The live preview (`e028c9f`) in Playwright's Chromium with touch at 390×844,
360×740 and 430×932, light and night, Turkish, plus an unminified build of the same code for the
profiles. The preview's motion chooser adds 4 buttons to every count from reading on; the owner saw
it too. Not used: a real phone, Safari, a real keyboard, a real GPU. The machine draws WebGL in
software, so the share of glass is higher here than on a phone.

Paths are under `apps/recto/src` unless they say otherwise.

## 1. What is wrong on a phone today

### Too many things

| Screen    | Controls, chooser included | Pieces of glass | Share of the screen under glass, 390 |
| --------- | -------------------------- | --------------- | ------------------------------------ |
| Home      | 4                          | 1               |                                      |
| Reading   | 11                         | 5               | 9 %                                  |
| Menu open | 17                         | 5               | 34 %                                 |
| Edit      | 22                         | 6               | 18 %                                 |
| Pen       | 29                         | 7               | 23 %                                 |
| Shapes    | 33                         | 7               | 26 %                                 |
| Images    | 23                         | 7               | 25 %                                 |
| Sign      | 27                         | 6               |                                      |
| Pages     | 19                         |                 |                                      |

At 360 the menu takes 42 % and shapes 33 %.

**Cause.** One frame for every window. `app/ReadingFrame.tsx` always mounts all its pieces: name,
modes, cluster, button and page pill. `app/screen.ts:24` asks only whether the pointer is coarse, so
a phone is a small tablet. The one concession is a second row under 664 px (`barRows`,
`design/system.ts:166`).
**What ends it.** A shell of its own, with one piece of glass and at most six controls.

### Things that lie on each other

| What                                                                                                 | Measured                                    | Cause                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The menu lies on the mode pill. The modes do not answer, and their icons show through "Kopya kaydet" | 134×52 at 390, 116×52 at 360, 148×52 at 430 | `menu()` hangs 8 under its piece (`system.ts:261`), where the second row is. All glass is drawn under all icons, so one piece's glass cannot cover another's icons (`design/pieces/pieces.module.css`, `.glass` and `.chrome`) |
| The rail runs into the tool pill at 360                                                              | 52×31                                       | `rail()` centres by height and knows no neighbours (`system.ts:199`)                                                                                                                                                           |
| The rail covers the start of every line                                                              | 52×547 over a page 342 wide                 | the same                                                                                                                                                                                                                       |
| Shapes: the widths are off the screen                                                                | pill 542 wide                               | one row laid out for a tablet                                                                                                                                                                                                  |
| Images: "Görsel ekle" is cut                                                                         | 461 wide                                    | the same                                                                                                                                                                                                                       |
| Sign card: Çiz, Temizle and **Kaydet** are off the screen, and the card covers 6 tools               | 560 wide                                    | `CARD_W` is a constant (`system.ts:31`, `edit/SignCard.tsx:191`)                                                                                                                                                               |
| Pages: page 1 starts under the top bar                                                               | y 44 at 390, −8 at 360                      | the grid's scroll does not know about the second row                                                                                                                                                                           |

**What ends it.** Not better arithmetic. With one piece there is nothing to collide with: the bar
_becomes_ the menu, the tools or the card.

### The wordmark

Plain on the home page. Plain at the top of a document, then glass after about 100 px of scroll. In
pages it is plain at 360 and 390 and glass at 430. Coming back from pages it lies plain on the page
for 300 to 600 ms and then turns to glass.

**Cause.** `usePageBeneath` (`app/ReadingFrame.tsx:105`) turns the glass on when a page is under the
piece, and a page in flight does not count.
**What ends it.** The wordmark is on the home page only, in plain type, and scrolls away with it.
While reading there is a document, not a brand.

### Size and reach

- The page is 342 of 390 px wide (`PAD_X = 24`, `reader/layout.ts:16`). 11 pt text is 6.3 px high.
- A double tap does nothing. The core has it; `reader/Reader.tsx` does not ask for it.
- 6 of the 11 controls while reading are in the top third. The menu and the find row open there.
- Pages shows one column of 136 px thumbnails at 390 and 360.
- Edit turns on "edit text" by itself (`edit/store.ts:63`), so a touch meant to scroll or look opens
  an editor.
- The home page shows 4 files (`RECENTS_SHOWN`, `app/shelf.ts:11`). The fifth cannot be reached.

### Keyboard and screen edges

- `app/screen.ts` reads `window.innerHeight` and never `visualViewport`. Only the text box tool
  makes room for the keyboard (`textbox/TextBoxLayer.tsx:161`).
- `index.html` has no `viewport-fit=cover` and no rule uses the safe areas.
- Fields are 15 px (`design/tokens.css:110`). Safari zooms the page for a field under 16.

### Stutter

Longest frame in ms / frames over 34 ms, at 390×844, scale 3. "Without" is the app's solid setting.

| Step             | 1× glass | 1× without | 4× glass | 4× without | 6× glass  | 6× without |
| ---------------- | -------- | ---------- | -------- | ---------- | --------- | ---------- |
| Open a document  | 100 / 5  | 67 / 2     | 467 / 15 | 317 / 16   | 1217 / 19 | 500 / 21   |
| Reading to pages | 300 / 10 | 100 / 1    | 683 / 9  | 633 / 10   | 1133 / 9  | 783 / 15   |
| Pages to reading | 117 / 15 | 100 / 2    | 583 / 14 | 467 / 12   | 917 / 9   | 750 / 14   |
| Reading to edit  | 150 / 12 | 33 / 0     | 300 / 12 | 267 / 5    | 633 / 15  | 300 / 20   |
| Open the menu    | 233 / 4  | 50 / 1     | 333 / 7  | 283 / 7    | 383 / 7   | 517 / 9    |

While scrolling the middle frame is 17 ms at 1× and 4× and 33 ms at 6×, with single stops of up to
250 ms at 4× and 233 ms at 6×.

So the owner's question, "is it the app or the transition", has an answer: **the app**. There are two
costs.

1. **One long freeze at the start of a transition, with glass or without.** Reading to pages, 4×
   without glass: the browser's own style, layout and paint 1,467 ms in all, React 284, page
   painting 134, the flights themselves 49. React builds the next screen and the pages are painted
   in the frames where the flight should start.
2. **Many short bad frames from glass.** At 1× the bad frames go from 1 to 10. A piece over a page is
   drawn again on every scrolled frame, because the page's place is part of its picture
   (`glass/renderer.ts:484`). Each page canvas is also sent to the GPU with all its smaller copies on
   the main thread when it changes (`renderer.ts:243`): 194 ms on opening at 4×, 253 at 6×. One more
   cost, `drawImage` (`renderer.ts:454`), is this machine's software path; do not count it.

Canvases while reading: three pages of 1026×1451 (about 5.7 MB each, and about 7.6 MB again as a
texture). The sky is drawn at one px for each CSS px by day and 1.5 at night (`design/ground.ts:47`),
which is stretched 3× and 2× on such a phone: this is why the stars look soft.

**What ends it.** The next screen is ready before the finger lifts; a flight moves only transforms;
no page is painted during one; and one piece of glass that the browser blurs, with no page textures.

## 2. The Pocket Edition

### What a phone is for

1. Open what someone sent, and read it.
2. Find a word or a page.
3. Sign it.
4. Send it back.
5. Mark a line, or draw on it.
6. Fix the pages: move, turn, delete, take out.
7. Correct a sentence.

### What it does not have

Shapes, images, text boxes and the lasso. A rail and its dock. A zoom readout. Two documents side by
side. Tooltips. A mode switch. Settings beyond appearance, language and forgetting everything. A file
that needs one of the missing tools opens and shows what was made with them; it is edited on a larger
screen.

### Rules

1. **One piece of glass.** It is at the bottom and changes shape. Nothing opens over it.
2. **At most six buttons** in the bar, 44 px each; the widest row is 278, which fits 360. The menu is a
   column of rows and may hold more, as long as it fits the smallest phone (320 × 568, upright and
   lying down) whole, with nothing to scroll (DSN-167).
3. **The page is the full width**, 390 of 390.
4. **The bar gets out of the way.** Scrolling down folds it to "3 / 5"; scrolling up or a tap brings
   it back. It leaves while a stroke comes near it.
5. **One blue thing**, the next step. Share turns blue when something has changed since it was sent.
6. **No dialogs and no messages elsewhere.** A question, an error and an "undo" are said in the bar.
7. **Nothing is lost.** Deleting never asks; it offers undo. Only "forget everything" asks.
8. **Every gesture has a button** that does the same, for those who never find the gesture.
9. **Nothing is dragged from the left or right edge**: that is the phone's own back.
10. **The phone's back** closes the innermost thing: tray, tool, pages, document. Not in the
    prototype.
11. Words are at least 14 px and fields 16. Day and night follow the phone.

### Screens and states

| Screen             | What is there                                                                               | The bar                                         |
| ------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **Home**           | The last document, large, then every file three across, by "this week" and "older"          | search, **Open a PDF**, more                    |
| Home, empty        | One blank sheet to tap                                                                      | the same                                        |
| Home, search       | The shelf narrows as one types                                                              | field over the keyboard                         |
| Home, a sheet held | The sheet lifts                                                                             | share, remove, cancel                           |
| Home, more         |                                                                                             | appearance, language, forget everything         |
| **Reading**        | The page. The name stands above page 1 and scrolls away                                     | documents, find, page number, undo, edit, share |
| Reading, folded    | The page                                                                                    | "3 / 5"                                         |
| Page number        | A tap opens the ruler, and under it the pages. A slide runs through the document with a small page over the thumb       |                                                 |
| Double tap         | The column of text fills the screen; again goes back                                        |                                                 |
| **Find**           | The hit is brought above the keyboard                                                       | field, "2 / 7", up, down, close                 |
| **Edit**           | Four large choices; press, slide and lift takes one in one movement                         | draw, highlight, edit text, sign                |
| Draw               | One finger draws, two move the page                                                         | undo, three inks, eraser, done                  |
| Highlight          | Snaps to words                                                                              | undo, three colours, eraser, done               |
| Edit text          | A tap on a sentence brings it into the bar over the keyboard; the page changes as one types | the sentence, bold, italic, three colours, done |
| Sentence held      |                                                                                             | highlight, edit, copy, cancel                   |
| **Sign**           | The pad is the bar grown tall. Then the signature is dragged and sized on the page          | clear, place; then delete, done                 |
| **Pages**          | Three across, two for a short document. Hold and drag moves; hold and let go chooses        | undo, add, done                                 |
| Pages chosen       |                                                                                             | turn, duplicate, share, delete, close           |
| **Share**          | The page, the name, what changed                                                            | **Send**, save to the phone, print              |

States the prototype does not show and a build must have, each in the bar: opening a slow file (the
sheet stands blank and fills, "Reading…"); a password (field and open); a damaged file (one sentence
and home); a full phone (what is not kept, and share); an image signature or a font that cannot be
matched, said before typing; a page still being drawn at a new zoom (the old picture, never white); a
document in landscape; a screen reader (the bar never folds).

### Two ways to read

The prototype has one switch, top right on the home page.

- **Akış** (flow): pages follow each other downwards. The pick: it is what everyone knows, and the
  page is largest.
- **Sayfa** (page): one whole page at a time, turned with the thumb, with the bar in the free strip
  under it. Nothing ever lies on the page. It is calmer, and it suits a contract or a slide; long
  text needs more turning, and a page is 366 wide, not 390.

One of them goes. The switch is not a feature.

### Glass

The bar is one element with the browser's own blur (`backdrop-filter`) over a nearly solid colour,
not the WebGL glass. This is a proposal to look at on a phone: it cannot bend the page as our glass
does, but it needs no page textures and no wake on scroll, and words on it stay readable over any
page. If the owner misses the real glass, the WebGL renderer can draw this one shape.

### What is shared and what is new

|                                      | Modules                                                                                                                                                                                                                                      |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **As they are**                      | `packages/engine`, `packages/document-model`; all of `packages/app-core`: files, workspace and undo, session, search, save and print, annotations, ink, signatures, text-edit, pages, viewer (`zoom-controller` with its double tap), motion |
| **From `apps/recto`, as they are**   | tokens, fonts, icons, `design/ground.ts` and `design/sky`, `reader/canvases.ts`, `reader/tiles.ts`, `reader/PageSheet.tsx`, `mark/draw.ts`, `mark/erase.ts`, `edit/signing.ts`, `find/hits.ts`, messages                                     |
| **Changed a little**                 | `reader/Reader.tsx` (insets from outside, double tap), `reader/layout.ts` (`PAD_X`, `GAP` as arguments), `textbox` stays out                                                                                                                 |
| **New**, in `apps/recto/src/pocket/` | `Pocket.tsx` (shell and screens), `bar/` (one body, its forms, its spring), `keyboard.ts` (`visualViewport` and safe areas), `home/`, `read/`, `pages/`, `sentence/`, `sign/`, `share.ts`                                                    |
| **Not loaded on a phone**            | `app/Shell.tsx`, `app/ReadingFrame.tsx`, `app/Opening.tsx`, `glass/`, `design/pieces/`, `design/system.ts`, `shapes/`, `textbox/`, `lift/`, `pages/flight.ts`, `edit/EditRail.tsx`, `edit/SignCard.tsx`                                      |

One place chooses the shell, once at start: a coarse pointer and a shorter side under 600 px. The
other shell is never downloaded. A phone turned sideways stays in Pocket.

**The core needs two new things.** `shareDocument` beside `saveCopy`: it prepares the export, then
calls `navigator.share` with the file; the browser wants a fresh touch, so a slow export ends in a
second one. And editing a _sentence_: `text-edit` has lines and paragraphs, so a sentence is a range
put back into its paragraph. If that proves weak, the bar takes the whole paragraph.

## 3. Build plan

The build starts after the desktop's glass and type are settled. Each lane closes on a real phone in
the hand, an iPhone and a middle Android.

| #   | Lane                                                                                       | Owns                                                                               | Proof                                                                                                                                                         | After       |
| --- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 1   | **Shell and bar.** The choice of shell, the bar and its shapes, safe areas, keyboard, back | `pocket/Pocket.tsx`, `pocket/bar/`, `pocket/keyboard.ts`, `main.tsx`, `index.html` | One glass element and at most 6 controls in every form at 360, 390 and 430; nothing off the screen; the bar is above a 300 px keyboard; back closes one thing |             |
| 2   | **Reading and find.** Full width, folding, double tap, number and slide                    | `pocket/read/`, `reader/Reader.tsx`, `reader/layout.ts`                            | Pinch and double tap keep the point under the finger; no hit under the bar; desktop reader tests unchanged                                                    | 1           |
| 3   | **Home.** Shelf, search, hold, empty, the flight to and from a page                        | `pocket/home/`                                                                     | 20 files are reachable; undo after remove; the shelf is ready before a pull starts                                                                            | 1           |
|     | _Launch day under PRD-45 ends here_                                                        |                                                                                    |                                                                                                                                                               |             |
| 4   | **Share**                                                                                  | `pocket/share.ts`, `packages/app-core/src/save/share.ts`                           | The shared file opens again with its changes; a refused share offers saving                                                                                   | 1, his word |
| 5   | **Draw and highlight**                                                                     | `pocket/mark/`                                                                     | A stroke is under the finger in the same frame; two fingers never leave a mark                                                                                | 2, his word |
| 6   | **Sign**                                                                                   | `pocket/sign/`                                                                     | A signature kept, placed, sized, undone, and forgotten with everything                                                                                        | 5           |
| 7   | **Pages**                                                                                  | `pocket/pages/`                                                                    | Move, turn, delete, extract and undo with a finger; scrolls at the edges of a drag                                                                            | 2, his word |
| 8   | **Edit a sentence**                                                                        | `pocket/sentence/`, a splice in `app-core/src/text-edit`                           | The rest of the paragraph is unchanged; the sentence stays in sight above the keyboard                                                                        | 2, his word |

2 and 3 can run together; so can 5 and 7. Every lane brings touch tests at the three sizes, day and
night, and a screen for each new state. One test holds the rules for all: it opens every state and
counts glass and controls.

### Budgets

|                                                  | Budget                                  | Today                                |
| ------------------------------------------------ | --------------------------------------- | ------------------------------------ |
| Home, everything downloaded before the first tap | 250 KB                                  | 330 KB                               |
| First page of a small file, 4× slowed            | 1 s after the tap                       | not measured alone                   |
| Scrolling, 4× slowed                             | no frame over 34 ms                     | up to 250 ms                         |
| Any transition, 4× slowed                        | longest frame 100 ms, then none over 34 | 300 to 683 ms                        |
| Page canvases                                    | 3 pages, 20 MB                          | 17 MB, and 23 MB of textures that go |
| The whole tab with a 50-page scan                | under 250 MB on an iPhone               | not measured                         |

The prototype on the same machine, for comparison. It has no engine, so it proves the shell and not
the app:

| Longest frame in ms | 1×  | 4×  | 6×  |
| ------------------- | --- | --- | --- |
| Open                | 17  | 133 | 183 |
| Scroll              | 17  | 33  | 33  |
| Reading to pages    | 33  | 100 | 167 |
| Bar opens the tools | 17  | 50  | 50  |
| Pinch               | 17  | 167 | 200 |

The bar's body animates its width and height, not only its transform, so that its corners stay
round; it is one contained element. That is the "bar opens" row.

## 4. What is not known

- How any of this feels on a phone. No real phone, Safari, keyboard or GPU was used.
- Whether `backdrop-filter` in Safari keeps 60 frames while the bar changes size over a page.
- Whether `visualViewport` settles after the keyboard closes on iOS 26 (see phone.md).
- Whether page text at the full width (about 7 px) is enough before the double tap, or a document
  should open at the width of its text.
- What a scan costs in memory: PDFium decodes the images in the worker.
