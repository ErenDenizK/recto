# After 1.0

What comes after 1.0 and why it waits. The owner's rule (2026-12-24, PRD-46): a release is a whole.
`main` holds what is out and stands still, the work goes on in `develop`, and an update comes at
regular times with a few important, finished things and a note that says what came and what is
fixed. Not one hotfix after another. Only a fault that loses work or stops the app goes out alone.

## 1.1: the editor goes deeper, and the phone edits

The first part is on `restart/v1.1`, away from `develop` until 1.0 is out and the owner has seen
it (PRC-52). The slot at `/recto/preview/` shows it, with files and settings of its own.

| What | State | Decisions |
| --- | --- | --- |
| Editing on the phone: draw, highlight, fill in a form, change a paragraph, arrange pages, all behind one Edit button | Built | PRD-47, DSN-174 to 179 |
| Reading as text on the phone: a page's words at the size of the screen, pictures and tables as they are | Built; the desk later | PRD-48, DSN-180 |
| Four pens, each with a colour and a width of its own | Built; free colours later | DSN-187 |
| A file keeps its password when it is saved | Built | PF-51 |
| Find and replace | Built | TXT-34, DSN-182 |
| Notes on a page, on the desk and the tablet | Built; the phone shows them on the page and does not open them yet | PF-50, DSN-184 |
| Photos become pages: opened as a document, or put among the pages of one | Built | PRD-49, DSN-189 |
| Text recognition on the phone, its words under the picture of the page; a page on its side is turned | Built; the rest of recognition is in 1.0 | DSN-193, PF-58 |
| A smaller copy: one press, pictures at 180 dpi | Built; not on the phone | DSN-194, PF-56 |
| Crop pages: cut a table's edge off a photo, or wide margins off an article | Built; not on the phone | DSN-195, PF-59 |
| Letters of Chinese, Japanese and Korean whose font is not in the file | Not begun: 8 MB, fetched only when needed; today the app says that they are missing | |
| Accessibility tags kept after pages, text, pictures or marks of the file were changed | Not begun; today they stay only when nothing but new marks was added | |
| Microsoft Store | Needs the final address and an account of the owner's | |

Known and left open:

- WebKit, Firefox and the tablet ran it on 2027-01-02, with emulated touch: what failed was in the
  tests, not in the app. No real phone yet.
- Recognition was measured on photos made for the test, not taken by a phone. Handwriting is not
  read. On a page that lay on its head, the words of each line are copied from the last to the first.
- A word drag with the phone's highlighter follows the file's own order of text, as selecting does:
  where a footer is stored before the text, sliding onto it marks nearly the whole page. The wash
  shows it live, and one undo takes it back.
- The phone's grid of pages has one row height, so a document of mixed page sizes has loose rows.
- The pen's choices close without their movement when Text is chosen while they are open.
- A form that was cropped, saved, opened again and made whole shows the fields that had been cut off
  only once it is saved and opened again.
- Another person's note that was deleted and brought back has the plain look of a note.

Before it goes out: the owner tries it on his own phone (keyboard, holding against scrolling, the
share sheet with a locked file), the browser matrix runs on it, and the 1.0 list of accepted limits
in the [README](README.md) is gone through again.

## Later, not promised

Redaction, splitting pages, page numbers and a watermark,
stamps, Office files last. The order is decided when 1.1 is out, by what
people ask for.

## Weighed again for 1.0

Each line above was asked one question: would someone who opens 1.0 meet a dead end or lose
something without it? The password came closest. It stays in 1.1 because the app asks before it
saves without one. Two things moved the other way, into 1.0: basic form filling, and a blank page.
