# What Recto takes from Liquid Glass UI

A study of 2026-12-22, not a build. The owner asked us to look at every component of the glass
library we saw at the start, how it is used and where, above all on the phone, and to bring what is
useful into our own system.

**The kit.** Liquid Glass UI, MIT, v3.4.26 of 2026-12-16. Its 21 components and its front page.
GLS-28 stands: we do not install it, we take what is good and build it on our own pieces.

**How it was looked at.** Every component was used on the live site and filmed, by mouse at 1100×800
and by touch at 390×844. Ours in the same way: develop at `30d89c75`, and Pocket as the lane
`p1-pocket` had it that afternoon. The numbers below come from the kit's source, not from the films:
the machine was slow and draws WebGL in software, so the films show the shapes and not the speed.
Not tried: a real phone, Safari, a screen reader, the kit's own dark theme in use. The keyboard, reduced motion
and the plain button under a finger were read in the source, not filmed. Moving glass in the film of
the select on the phone lagged; that may be this machine.

**How to read the numbers.** A spring is written speed/damping, as in `glass/look.ts`: 16/0.6 is
fast with a little bounce, 1 is no bounce.

Paths are under `apps/recto/src` unless they say otherwise.

## 1. In short

- Our glass is already the kit's glass, and better in three things: it reads the live page with no
  lag, it holds text at 4.5:1 over any page, and it stays off cards and lists.
- What we lack is **behaviour**, not glass: a message that offers Undo, a question that arrives and
  dims the page, a way to go to a page on the desktop, a slide that can be flicked.
- On the phone, Pocket's bar is the better idea. It takes four things: the late arrival of what
  is inside, the reel's flick, the ends that give, and Undo in the bar.
- Eight components have no place in Recto: select, switch, checkbox, slide to confirm, card,
  accordion, badge and sweep.

## 2. The table

Work: S is under a day of one lane, M is one to two days, L is more. Priority: 1 first, 2 after, 3
only with the feature it belongs to.

| Component        | Theirs in one line                                                                                     | Ours today                                                                               | What we take                                                                                                                               | Where in Recto                          | Where in Pocket                                    | Work | Priority |
| ---------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- | -------------------------------------------------- | ---- | -------- |
| Toast            | Comes with Undo, waits 5 s, stops waiting under the pointer, is swiped away                            | A white line that only tells errors and stays until closed                               | One message at a time, Undo, 5 s, pause, swipe. In from scale 0.8 on 16/0.6; out in 0.15 s where it stands. See 3.1                        | Home's remove; the pages mode's delete  | The same two, as a form of the bar                 | M    | 1        |
| Tabs             | The chosen pill turns to clear glass in the hand, grows 12 % wide and 35 % high; the track stays still | The puck slides, but the pill behind it swells too                                       | Being built (x12-lens, DSN-143). Two faults for that lane in 3.7                                                                           | Mode pill, rail, colour and width pills | The three looks in the menu, once the lens is done | -    | running  |
| Slider           | A white pill that turns to a wide clear lens when held; the number rolls                               | None on the desktop. "1 / 7" is text and cannot be pressed                               | The hold, the clamp at the ends, a taken-away touch that puts the value back, digits that roll. See 3.3                                    | The page pill                           | The page number and the ruler                      | L    | 1        |
| Date reel        | A wheel: friction, an exact landing, ends that give                                                    | Pocket's page number moves one page per step and has no flick                            | The physics only, not the wheel. See 3.3                                                                                                   | The page pill's scrubber                | The page number and the ruler                      | M    | 1        |
| Dialog           | Dims the page 0.3, comes from scale 0.92, has two equal buttons                                        | A 560 px white card. No dim, no arrival                                                  | Dim, arrival, width, equal buttons. See 3.2                                                                                                | The three questions, the password       | Nothing: the bar asks                              | S    | 1        |
| Menu             | The button is thrown out as a pill, spreads, and its rows come out of a blur                           | Grows from the same button on two springs; rows are small and sharp from the first frame | The rows' arrival. See 3.4                                                                                                                 | The top right menu                      | The bar's menu and its other forms                 | S    | 2        |
| Dropdown menu    | A few actions, opening over the button itself                                                          | The same menu                                                                            | Nothing beyond the menu's row                                                                                                              | -                                       | -                                                  | -    | no       |
| Popover          | A small card over its button; content blurred 5.5 px, then sharp                                       | Tool pills, no cards                                                                     | The same arrival, for the sign card only                                                                                                   | `edit/SignCard.tsx`                     | -                                                  | S    | 3        |
| Search           | Droplets for categories, a field that grows into its results                                           | Find in the top right piece; home's field, which shows the files themselves              | One lesson: old and new must cross. Our piece is empty for a moment in between. See 3.5                                                    | Find                                    | Nothing: Pocket already crosses them               | S    | 2        |
| Input            | Shakes ±2 px for 0.2 s on an error; the error floats under it and leaves after 2 s                     | The password field with an error that stays                                              | The shake, once. Not the leaving error: on the phone it also pushes the button down and up                                                 | The password card                       | The password form                                  | S    | 2        |
| Action button    | One button that turns from action to spinner to done                                                   | "Kaydet" keeps its word while it saves, then becomes "Kaydedildi"                        | The word changes in the same body: Kaydet, Kaydediliyor, Kaydedildi. Only if saving takes longer than 0.3 s. Not the droplet, not the glow | The save button                         | Share, which may have to write a file first        | S    | 2        |
| Button           | Clear glass; a press lights it and swells it 8 %, a pull drags it a few px                             | The same light and swell, held to 3 px                                                   | Nothing. The pull is play, and a tool that moves under the finger is a worse tool                                                          | -                                       | -                                                  | -    | have it  |
| Button group     | One body, one tab stop; on the phone the pressed icon shows its word                                   | Our pieces are that; the words are in tooltips                                           | Nothing now. The word on press is worth a look if icons prove unclear on the phone                                                         | -                                       | -                                                  | -    | have it  |
| Select           | A list that hangs from its field on a neck                                                             | No field with options                                                                    | Nothing. It is also their weakest: twice on the phone its glass stayed behind and the words stood on the page                              | -                                       | -                                                  | -    | no       |
| Switch, checkbox | A knob that swells to glass as it crosses; a small glass cap                                           | No setting that is on or off. The look has three choices                                 | Nothing. A switch without a setting is a knob                                                                                              | -                                       | -                                                  | -    | no       |
| Slide to confirm | A thumb pushed to the end of its track                                                                 | One act cannot be undone ("Her şeyi unut"), and it asks                                  | Nothing. A question is enough for something done once a year                                                                               | -                                       | -                                                  | -    | no       |
| Card             | Frosted glass over moving colour                                                                       | White paper                                                                              | Nothing (GLS-29). Their own page says it is not for long text or a flat background                                                         | -                                       | -                                                  | -    | no       |
| Accordion        | Rows that open in 0.45 s                                                                               | No long text to fold                                                                     | Nothing                                                                                                                                    | -                                       | -                                                  | -    | no       |
| Badge            | A tag with text running through it                                                                     | None                                                                                     | Nothing: ornament (DSN-100)                                                                                                                | -                                       | -                                                  | -    | no       |
| Sweep            | A wave of colour over the whole page, about 2 s                                                        | None                                                                                     | Nothing. It delays the person to celebrate                                                                                                 | -                                       | -                                                  | -    | no       |
| Front page       | One sentence, and the slide to confirm as its only control                                             | Home is the files                                                                        | Nothing: no intro pages (DSN-100)                                                                                                          | -                                       | -                                                  | -    | no       |

## 3. What we take, and how

### 3.1 One message that offers Undo

**Theirs.** 5 s. The clock stops under the pointer, with focus inside, and while the tab is hidden.
Leaving is fast and in place: 0.15 s, blur 10 px, scale 1.03. A swipe towards its edge takes 0.3 s.
An error interrupts a screen reader and the rest waits its turn. Their own advice is to keep it rare.

**Not theirs.** The page leans in and a wave runs through it as the message lands. On the phone the
text under it could not be read for that time. In a reader the page never moves. The pile of
messages goes too: a new one replaces the old one.

**Ours.**

- Two offers, no more: "Kira Sözleşmesi listeden kaldırıldı · Geri al" on home, and "3 sayfa silindi
  · Geri al" in the pages mode. Removing a file from the list has no way back today. Deleted pages
  can be undone, but only the corner says so.
- An offer leaves by itself after 5 s. **An error does not**: it stays until it is closed, as today.
- No message for what the eye already sees: a stroke, a move, a save (the button says it).
- On the desktop it stands where the line stands, 16 above the bottom edge, as wide as its words, up
  to 560. In the pages mode the selection bar leaves with the deleted pages, so the place is free.
- In Pocket it is a form of the bar, never a second piece (DSN-141). It is pushed **down** to
  dismiss, because sideways belongs to the browser and to the page number. The push follows the
  finger; it lets go past half its height or at 0.11 px/ms, and springs back otherwise.
- Every gesture has a button: the close button stays.

### 3.2 A question that arrives

**Theirs.** 20 rem wide, radius 38 (14 of padding and 24 of button), text inset 22, buttons 48 high
and equal, Cancel first. In on 16/0.6 from 0.92, out in 0.15 s to 0.97. The page behind dims by 0.3.

**Ours.** The three questions (close with unsaved changes, write over the file, forget everything)
and the password. Take the dim, the arrival and the two equal buttons, 400 wide in place of 560. Keep
the paper: a question is read, so it is not glass. Keep the careful focus on Vazgeç that we have.
With reduced motion it fades only.

### 3.3 Going to a page

This is the largest gap on the desktop. A far page is reached by scrolling or through the pages mode,
and the scroll bars are hidden while their replacement is undecided. One control answers both.

**What it is.** The page pill's number becomes pressable. A press opens the pill into a ruler with
the page's small picture above it, as Pocket has it now. Pocket's idea is better than the kit's
slider and wheel, because it shows the page itself and not only its number.

**What the kit adds to both:**

| Behaviour           | Number                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A flick keeps going | Speed falls as e^(-3t), so it travels a third of the speed at release                                                                |
| It lands on a page  | The landing page is chosen at release and the curve is fitted to end on it; the last part settles on 17.5/1.04                       |
| The ends give       | Past the first or last page the handle follows at half the finger, 3 steps at most, and returns                                      |
| One jump            | The document moves once, when the handle rests. Until then only the small page changes                                               |
| A lost touch        | If the browser takes the touch, the page is the one it began on (Pocket does this already)                                           |
| The number rolls    | Each digit on its own drum, only while sliding. It is the one piece of play we take: it shows the direction. Try it, drop it if busy |
| Keyboard            | Arrows one page, PageUp and PageDown a tenth, Home and End                                                                           |

**A fault seen in Pocket.** On a fast slide the small page is an empty white sheet until its picture
is ready. Keep the last picture and change the number, then swap.

**Not taken:** the wheel's look. A drum of numbers hides the pages and needs 250 px of height.

### 3.4 What is inside arrives after the body

**Theirs.** The body leads. The rows are hidden for the first 0.3 of the way, then come from a blur
of 8 px and a scale of 1.22, held at the edge nearest the button, and are sharp at 0.7. On closing
they are gone in 0.12 s, before the body has shrunk. No frame shows a sharp word cut by an edge.

**Ours, desktop.** The menu's rows shrink with it and are sharp at two thirds of their size. Our
close is already short. Take the window from 0.3 to 0.7 and the blur, not their pace: theirs settles
in about 0.6 s and ours must stay under DSN-123's 160 ms.

**Ours, Pocket.** The bar's menu stands at its final width while the body is still narrow, so
"English" and the dark choice are cut at the left edge on the way. Fade the content in only after the
body has 0.6 of its width, and let it come from the control that was pressed.

**From the finger's place.** Where a held sheet on Pocket's home will open "Kaldır", the bar takes
that form; no menu opens at the finger. One piece of glass is the rule, and a menu under a thumb is a
menu one cannot see.

### 3.5 Find

Desktop: when the piece widens or closes, it is an empty pill for a moment. The old controls go at
once and the field has not come. Cross them as Pocket's bar does: old out in 90 ms, new in from 40 ms
while the body moves.

Pocket: nothing. The field grows out of the bar and stays one line over the keyboard. The kit's
categories and its result list take the room the page needs.

**A question for the owner.** "saturn" does not find "Satürn". It is on purpose (`case-fold.ts`: "kış"
must not find "kiş"), but home's search does find it. A middle way: when nothing matches exactly, look
again without the marks.

### 3.6 Save and share

The word and the state live in one body. The label crosses in 0.15 s and the body takes the new
width on our slide spring. Nothing spins if the work ends within 0.3 s. Share on the phone needs it
more than save: the file is written first, and the share sheet opens only afterwards.

### 3.7 For the lens lane

Seen in our films, not designed here:

- On the rail the blue puck passes under icons that stay dark. In the kit a label changes colour at
  the lens's edge as it passes.
- At the end of a long way the puck overshoots out of the rail's top for a moment. The kit's lens
  overshoots too, but it is larger than the track all the way, so it does not look like an accident.

## 4. Where glass sits in the kit

- Controls are glass; what holds text is almost opaque: 0.6 of white or black, blur 10 px, with 11 %
  of the sharp page let through. We hold this line already (GLS-29).
- Their demos stand on an empty grey sheet with a thin grid. Their glass has little to bend there,
  and nothing to hide. A PDF page is the hard case, and their changelog says so: clear inputs went
  back to frosted because they could not be read on a busy page.
- On the phone the components do not change shape; only the button group drops its words. There is no
  phone design to copy. That is why Pocket goes further than the kit.
- Three lessons for Safari from their changelog: a blur under 2 device px draws badly; a canvas that
  reaches past the screen widens the page; a long press can draw a dark selection box over a control.

## 5. The order of building

Each lane has one outcome. All but the first two need the owner's eye before they merge.

| Order | Lane                                    | It holds when                                                                                      | Files it owns                                                                                                                            | Waits for         |
| ----- | --------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 1     | Find is never empty                     | No frame between the two states lacks both the old controls and the field                          | `find/Find.tsx`, `find/find.module.css`                                                                                                  | -                 |
| 2     | Save says what it does                  | A slow save shows three words in one body; a fast one shows two                                    | the save button in `app/ReadingFrame.tsx`, `design/pieces/Button.tsx`, `messages/`                                                       | -                 |
| 3     | Undo is offered                         | A removed file and deleted pages come back with one press within 5 s; errors still stay            | `app/Notices.tsx`, a new `app/offer.ts`, `app/Shell.tsx`, the notice in `pages/PagesFrame.tsx`, `packages/app-core/src/files` (put back) | -                 |
| 4     | A question arrives                      | The page dims, the card comes on its spring, both answers are equal; the wrong password shakes     | the cards in `app/Notices.tsx`, their part of `app/shell.module.css`                                                                     | 3 (same file)     |
| 5     | The phone's page number can be flicked  | A flick lands on a page, the ends give, the small page is never blank                              | `pocket/read/slide.ts`, `Ruler.tsx`, `SmallPage.tsx`                                                                                     | p1-pocket         |
| 6     | The bar's content arrives after the bar | No frame shows a word cut by the bar's edge; Undo is a form of the bar, pushed down to dismiss     | `pocket/bar/Bar.tsx`, `bar.module.css`, `trays.tsx`                                                                                      | p1-pocket, 3      |
| 7     | The page pill goes to a page            | From page 1 to page 300 in one move, by mouse, finger and keyboard; answers the hidden scroll bars | `design/pieces/PagePill.tsx`, a new `reader/PageRuler.tsx`, and the flick of lane 5 moved to `packages/app-core/src/motion`              | 5, and his choice |
| 8     | The menu's rows come out of a blur      | Rows are hidden until 0.3 of the way and sharp at 0.7, inside 160 ms                               | `design/pieces/Menu.tsx`, `MENU` in `glass/look.ts`                                                                                      | x12-lens          |

Share comes with its own feature and uses lane 2's button. The three looks in Pocket's menu get the
lens once x12-lens is finished.

## 6. What to doubt

- **Lane 7 is a new control**, and the roadmap does not name it. It needs the owner's word, and it
  should be shown next to the other answers to the scroll bars.
- **Lane 8 may not be worth it.** In 160 ms at 60 frames there are about ten frames; four of them
  would be blurred. Look at it on a tablet before keeping it.
- Blurring text while it moves costs more on a phone than fading it. Lane 6 therefore fades and does
  not blur.
- 5 s is the kit's number. Someone who reads slowly may need more; the history still has the deleted
  pages, but a removed file is gone from the list once the message leaves.
