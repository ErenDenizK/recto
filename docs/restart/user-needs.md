# What people want from a PDF editor, and where our engine is weak

A study of 2026-12-22. It adds nothing to the scope: [features.md](features.md) is unchanged, and
every verdict here is the author's advice to the owner.

**How to read the sources.** *Read* means the page itself was opened. *Summary* means this machine
could not open the site and only a search summary was seen, so the wording may be off. *Record*
means the old app's study, [02-market-and-ux.md](../research/02-market-and-ux.md) (September 2026),
which has its own links. *Tested* means it was run on our engine for this study.

## 1. What people ask for

| They ask for | Evidence | Us today |
| --- | --- | --- |
| **To change the text that is there.** The most repeated wish | Stirling-PDF's list sorted by votes: [form fields](https://github.com/Stirling-Tools/Stirling-PDF/issues/320) first, [edit text](https://github.com/Stirling-Tools/Stirling-PDF/issues/1141) second (read). BentoPDF: ["The first thing I was searching for and ended up a little disappointed"](https://github.com/alam00000/bentopdf/issues/144) (read). [Mozilla Connect](https://connect.mozilla.org/t5/discussions/edit-pdf-s-in-firefox-you-re-kidding-right/m-p/85956) (summary) | Have it |
| **To fill a form** | Two of Stirling's four most voted: [320](https://github.com/Stirling-Tools/Stirling-PDF/issues/320), [2157](https://github.com/Stirling-Tools/Stirling-PDF/issues/2157), and [265](https://github.com/Stirling-Tools/Stirling-PDF/issues/265), "Type into Fillable PDF" (read). The first two ask to *make* fields, the third to fill them | **Missing** |
| **Signing, with the signature kept** | [Stirling 151](https://github.com/Stirling-Tools/Stirling-PDF/issues/151) (read); [Mozilla Connect](https://connect.mozilla.org/t5/discussions/extra-pdf-edit-ideas/td-p/87280) (summary) | Have it |
| **Putting files together, moving pages** | [Mozilla Connect, delete, insert, split and merge](https://connect.mozilla.org/t5/ideas/pdf-editor-add-tool-to-delete-and-insert-pages-split-and-merge/idi-p/27119/page/2) (summary). Firefox now has it: reorder in 151, merge in 152, says [its maintainer](https://github.com/mozilla/pdf.js/discussions/17791) (read) | Half: insert, extract, reorder |
| **Several files open** | [Stirling 4750](https://github.com/Stirling-Tools/Stirling-PDF/issues/4750) and [6140, side by side](https://github.com/Stirling-Tools/Stirling-PDF/issues/6140) (read) | One at a time on screen |
| **The page I was on, when I come back** | [Stirling 5520](https://github.com/Stirling-Tools/Stirling-PDF/issues/5520), seventh by votes (read) | Have it, by the code (`rememberPosition`) |
| **An eraser that takes a part** | [Mozilla Connect, twice](https://connect.mozilla.org/t5/ideas/provide-eraser-in-pdf-viewer/idi-p/22387) (summary) | Have it (DSN-131) |
| **Text that can be read on a phone** | [Nextcloud 1635](https://github.com/nextcloud/files_pdfviewer/issues/1635) (read) | See [phone.md](phone.md) |

## 2. What people complain about

- **Pay after the work, small quotas, subscriptions for a simple tool.** "Used to be great, but now
  requires a subscription to do anything useful"
  ([Xodo, Google Play](https://play.google.com/store/apps/details?id=com.xodo.pdf.reader&hl=en_US&gl=CN),
  summary). The same is said of [PDF Expert on iPad](https://justuseapp.com/en/app/743974925/pdf-expert-pdf-editor-reader/reviews)
  (summary). Smallpdf, Sejda and others count tasks a day (record).
- **Uploads and tracking.** Stirling's
  [tracking pixel issue](https://github.com/Stirling-Tools/Stirling-PDF/issues/3283) is among its
  five most voted (read). Most new tools of 2025 and 2026 open with "nothing is uploaded" (record),
  so this alone no longer sets anyone apart.
- **Pushy surfaces.** Votes for turning off
  ["Upgrade to Pro"](https://github.com/Stirling-Tools/Stirling-PDF/issues/2974), login screens and
  the default-app question (read). Reviews of Acrobat name banners and the AI panel
  ([review](https://thebusinessdive.com/adobe-acrobat-review), summary).
- **Too much app.** BentoPDF's ["Simple Mode" not simple](https://github.com/alam00000/bentopdf/issues/69)
  (read); Acrobat "heavy", Stirling "clunky and cluttered for simple viewing" (record).
- **Tablets and pens.** Lag, and marks that move or vanish, in
  [Apple's Preview with a Pencil](https://discussions.apple.com/thread/256180055); handwriting made
  coarse on "Done" in [Acrobat](https://community.adobe.com/questions-15/poor-quality-annotation-linework-on-ipad-pro-with-apple-pencil-2-2217);
  Preview [jumping to page one](https://apps.apple.com/in/app/preview/id536344167) when the pen's
  colour changes (all summary).
- **Work damaged without a word.** A page tool that
  [destroys form fields](https://github.com/Stirling-Tools/Stirling-PDF/issues) (Stirling 8955,
  summary); black boxes that hide nothing, again in
  [2025](https://reason.com/volokh/2025/09/23/avoid-super-embarrassing-redaction-failures-3/)
  (summary).

**What this says about the vision.** It holds. People ask for four or five plain jobs done well,
without an account, and complain of everything added around them. The one plain job we lack is
filling a form.

These lists come from people who write in issue trackers and reviews. They lean towards technical
users, self-hosters and the angry. Vote order on GitHub is known; the counts were not shown.

## 3. The features on the table

Difficulty is for us, after a look at what `packages/engine` and `packages/document-model` already
do. "Low" means the engine part exists and was tested in the old app; every row still needs its
screen, its words in two languages and a real check.

| Feature | Value | Difficulty, and what exists | Fit | Verdict | The idea that keeps it easy |
| --- | --- | --- | --- | --- | --- |
| **Merge** | high | Low. `mergeDocuments`, `insertPdfPages`; bookmarks, links and form names are reconciled | yes | **Now** | No merge screen. Drop or choose several files and they land in Pages as stacks; drag, save |
| **Split** | medium | Low. `splitDocument`, `splitPartSizes`, extract works today | yes | Behind a switch | A cut line between two pages in Pages. Each cut shows the parts; saving gives one file each |
| **Crop** | low to medium | Low to write (`setPageCropBox`), medium to do well on turned pages. A crop **hides, it does not remove** ([Adobe says so too](https://helpx.adobe.com/vn_vi/acrobat/classic/crop-pdf-pages.html), summary) | edge | Behind a switch | Handles on one page, "this page / all pages", and one plain line that the rest stays in the file |
| **Several files at once** | medium | Medium. The core holds many; the frame shows one, and memory grows with each | edge | Behind a switch | No tab bar. The open files are sheets on the opening screen. Side by side: no |
| Interleave | low | Low. `interleave`, `reversePages` | edge | No | Real for people who scan both sides ([Stirling 1432](https://github.com/Stirling-Tools/Stirling-PDF/issues/1432), summary), rare for ours |
| Resize pages | low | Low. `resizePages` | no | No | |
| **Form filling** | high | Medium. The engine lists and sets fields; the field screens are not ported. Scripts and XFA stay out | yes | **Now**, first after 1.0 (PRD-45) | No tool. Fields show in reading; tap and type, tab to the next |
| Redaction | high for a few, and serious | Large on screen; the engine removes, scrubs and checks the saved file. Text-clip pages are not guarded (PF-29) | yes | Behind a switch | Mark, then one button that says what will be gone, then proof: "searched, not found" |
| Password | medium | Low. qpdf (3 MB, loaded on use) | yes | Behind a switch | One row in the menu, one field |
| Document info | low | Low | edge | Behind a switch | One card: the facts, and "remove them" |
| Outline editing | low | Low. Reading the outline has no panel yet; that comes first | edge | No | |
| Page numbers, watermark | low to medium | Low, overlays exist | edge | No | A settings sheet by nature |
| Smaller copy | medium | Medium. A whole pipeline exists; quality needs judging by eye | yes | Behind a switch | A second line under Save a copy: "Smaller, about 2 MB" |
| Flatten, save as images or text | low | Low | no | No | |
| Stamps | low | Low | no | No | A picture placed once does the same |
| Command palette | low | Low | no | No | If it is needed, the screens have failed |
| Phone edition | high | Large | yes | In slices, [phone.md](phone.md) | |
| PDF from images | medium | Low. `insertImagePage` | yes | Behind a switch | The same drop as merge: a picture becomes a page |
| Text and Markdown to PDF | low | Medium, exists | no | No | |
| OCR | medium | Large. 13 MB of data, slow on weak devices | edge | No, last wave as planned | |
| Office to PDF | medium | Very large; the converter alone is far bigger than our app | no | No | |

**The owner's question, answered.** Merging is sensible and nearly free: the engine does it, Pages is
the right place, and Firefox now does it too, so its absence will be noticed. Splitting is cheap and
fits the same place, but extract covers most of it. Cropping is easy to write and easy to
misunderstand. Several files at once is the one that swells the app: tabs touch the frame, the
session, memory and the phone. The switch exists in the way of working already (PRD-44).

## 4. PDFium's weak places that touch us

The main one is how it writes a page back. When one word changes, PDFium writes the **whole page
stream** again from what it remembers, and what it cannot write is lost. Another project measured
stock PDFium on 3,085 files: 1,671 first-line edits changed something else on the page, and a newer
version does not help ([MegaPDF 119](https://github.com/SlyWombat/MegaPDF/issues/119), read). Our
build (`@embedpdf/pdfium` 2.15.1) is a fork, so it was tested here: one letter edited on a page that
also held one other thing, the page compared before and after, live and
saved.

| The other thing on the page | After the edit |
| --- | --- |
| Letter and word spacing, narrow text, CMYK, an ICC colour, gradients, patterns, Type 3 fonts, inline images, blend, soft mask, dashes | kept |
| **Spot colour** (`Separation`, `DeviceN`): shape, line or text | **turns black, and we say nothing** |
| **`Indexed` and `Lab` colour** on a shape | **turns black, and we say nothing** |
| Text used as a clip | would be lost; we refuse the page (PF-29) |

So our fork is much better than the stock one, and one hole is open. Spot colours are common in
brand and print files. Removing an image did the same damage in the same five cases. The test is a
scratch file, not in the repository: small hand-made pages, not real files, and the ICC case had an
empty profile, so it shows the fallback only.

| Area | Weakness | Evidence | What we could do |
| --- | --- | --- | --- |
| **Colour on rewrite** | Above | Tested. The same fault and its repair: [MegaPDF 122](https://github.com/SlyWombat/MegaPDF/issues/122) (read) | First refuse such a page, as PF-29 does. Then either report it to the fork, or keep our own patched build |
| **Text editing** | The writer reports success for letters the font cannot draw; 1,533 of 3,085 edits did not read back in [MegaPDF 116](https://github.com/SlyWombat/MegaPDF/issues/116) (read) | We read back, use exact codes and say which letter is missing (`text-edit/`, `edit_refused_chars`) | Keep. It is our real advantage |
| **No reflow** | PDFium places letters; it knows no lines or paragraphs. Said by a [PDFium developer](https://groups.google.com/g/pdfium/c/NhnL6HrAw6o/m/my-groups) (summary) | We do our own (`linebreak.ts`, `paragraph-edit.ts`) | Size and font change next, if any |
| **Fonts** | An embedded subset lacks the letters nobody typed | `fonts/substitutes.ts`, the "set in {family}" line | More families only when a real file needs one |
| **Ink** | Round ends only; the highlighter shows it | README, "Known and open"; `ink-outline.ts` draws the outline itself | Write the highlighter as an outline too |
| **Forms** | Fields can be set; scripts and XFA cannot be relied on | `types.ts`, `form-finalize.ts` | Say it on opening such a file, and leave it unchanged |
| **Colour on screen** | CMYK goes through PDFium's own table; colours can differ from Acrobat ([comparison](https://github.com/yuroyami/KitePDF/issues/299), summary) | Not tested | Nothing. We are not a proofing tool |
| **Transparency** | Knockout groups are not drawn as the standard says ([a developer's note](https://github.com/meziantou/Meziantou.Framework/pull/3567), summary) | Not tested; rare | Nothing |
| **Large files** | One thread per worker, and its memory never shrinks while it lives. The old app went from 478 to 1,466 MB with one 300-page file, before its fixes; 1,300 MB after the bitmap cap | [perf-2026-10.md](../research/perf-2026-10.md), PF-18, PF-19 | Measure the new app on the same file. A phone's limit is far lower ([readest 6526](https://github.com/readest/readest/pull/6526), read) |
| **Print** | Ours, not PDFium's: pages print as pictures, 72 to 150 dpi | PF-32 | Leave, until a real printer shows a fault |

**The lasting repair** is not to let PDFium write the page: change only the bytes of the edited text
in the original stream. It would end this whole class of loss, PF-29's refusals with it. MegaPDF
names it and did not build it. It is weeks of work and a second way to commit an edit, so it is
worth a study only if real files are often refused.

## 5. Five recommendations

1. **Close the colour hole before anything new.** Refuse a page with these colours, with a test for
   text and image edits; then decide on the repair. A file damaged in silence costs more trust than
   any missing feature.
2. **Form filling first after 1.0,** in reading, without a tool. It is the plain job we lack, and
   half of what a phone is for.
3. **Merge without a merge screen:** several files or pictures dropped at once become stacks in
   Pages.
4. **Share beside Save,** first on phones, with "a smaller copy" behind a switch.
5. **Redaction behind a switch,** built on the engine's own proof, after the first point is closed.
   It is the one hard feature where being local and honest matters most.

Left out on purpose: tabs, a palette, stamps, page numbers, conversions.

## What could not be checked

- Reddit, Hacker News, app stores, Trustpilot and Google's PDFium tracker cannot be opened from this
  machine. No Reddit thread is quoted for that reason. PDFium's own tracker was not read; its faults
  here come from our test and from other projects' issues.
- How often real files hold spot, `Indexed` or `Lab` colours on a page people want to edit.
- Any of this with our own users. Five people with their own files would be worth more than this page.
