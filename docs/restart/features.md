# Features for the new app

The 45 features of the [feature table](feature-table/index.html), grouped as on that page, with
the changes of the [roadmap](roadmap.md) of 2026-12-10: "Stamps and images" is split into two
rows and "Outline editing" is added, so the table has 47 rows. Each row starts from the lead's
recommendation on the feature table; the owner's answers of 2026-12-10 and the roadmap change
some of them. The Source column says whose call each row is: "owner", "lead, owner did not
object", or "lead default, owner has not answered" for the roadmap's open questions. Decision
rows: PRD-44 (this list), PRD-43 (the restart).

Weight is the porting work: small, medium or large. "Experimental" marks a feature that was a
prototype or a Labs trial in the old app.

| Feature                                                           | Weight               | Decision                                                    | Source                                                    |
| ----------------------------------------------------------------- | -------------------- | ----------------------------------------------------------- | --------------------------------------------------------- |
| **Open and read** (Aç ve oku)                                     |                      |                                                             |                                                           |
| Open a PDF                                                        | small                | **Core**                                                    | lead, owner did not object                                |
| Recent files and the sample PDF                                   | small                | **Core**                                                    | lead, owner did not object                                |
| Reading and zoom                                                  | large                | **Core**                                                    | lead, owner did not object                                |
| Select and copy text                                              | medium               | **Core**                                                    | lead, owner did not object                                |
| Find                                                              | medium               | **Core**                                                    | lead, owner did not object                                |
| Outline and links                                                 | small                | **Core**                                                    | lead, owner did not object                                |
| Outline editing                                                   | small                | **Later**                                                   | lead, owner did not object                                |
| **Pages** (Sayfalar)                                              |                      |                                                             |                                                           |
| Page grid                                                         | large                | **Core**                                                    | lead, owner did not object                                |
| Page operations (rotate, delete, duplicate, extract, insert)      | medium               | **Core**                                                    | lead, owner did not object                                |
| Merge and tabs                                                    | medium               | **Core**                                                    | lead, owner did not object                                |
| Crop                                                              | medium               | **1.1**, built                                              | lead, 2027-01-02 (DSN-195)                                |
| Split, interleave, resize                                         | medium               | **Later**                                                   | lead, owner did not object                                |
| **Markup** (İşaretleme)                                           |                      |                                                             |                                                           |
| Pen and eraser                                                    | large                | **Core**                                                    | lead, owner did not object                                |
| Highlighter and text marks                                        | medium               | **Core**                                                    | lead, owner did not object                                |
| Shapes                                                            | medium               | **Core**                                                    | lead, owner did not object                                |
| Text box and note                                                 | medium               | **Core**                                                    | lead, owner did not object                                |
| Selection and properties                                          | medium               | **Core**                                                    | lead, owner did not object                                |
| Comments panel (Yorumlar paneli)                                  | medium               | **Out**                                                     | owner                                                     |
| Images: move, resize, replace, add                                | medium               | **Core**                                                    | owner, 2026-12-10 (PRD-45)                                |
| Stamps                                                            | medium               | **Later**                                                   | lead, owner did not object                                |
| Lasso (Kement)                                                    | medium               | **Core**                                                    | owner, 2026-12-22 (DSN-131)                               |
| **Text and forms** (Metin ve formlar)                             |                      |                                                             |                                                           |
| Text editing, of existing text (Metin düzenleme)                  | large                | **Core**                                                    | owner                                                     |
| Form filling                                                      | medium               | **Core**                                                    | owner, 2026-12-24 (PRD-46)                                |
| Form creation                                                     | medium               | **Out**                                                     | lead, owner did not object                                |
| **Signing and security** (İmza ve güvenlik)                       |                      |                                                             |                                                           |
| Signature (fill and sign)                                         | medium               | **Core**                                                    | owner (2026-12-10: "save it once, then tap to place")     |
| Certificate signing (Sertifikalı imza)                            | medium               | **Out**                                                     | lead, owner did not object                                |
| Redaction (Karartma)                                              | large                | **Later**                                                   | lead, owner did not object                                |
| Password protection                                               | small                | **Later**                                                   | lead, owner did not object                                |
| Document info and metadata                                        | medium               | **Later**                                                   | lead, owner did not object                                |
| Privacy and offline                                               | small                | **Core**                                                    | lead, owner did not object                                |
| **Save and export** (Kaydet ve dışa aktar)                        |                      |                                                             |                                                           |
| Save, save a copy, print                                          | large                | **Core**                                                    | lead, owner did not object                                |
| Smaller copy                                                      | medium               | **1.1**, built                                              | lead, 2027-01-02 (DSN-194)                                |
| Flatten, save as images or text                                   | medium               | **Later**                                                   | lead, owner did not object                                |
| Page numbers and watermark                                        | medium               | **Later**                                                   | lead, owner did not object                                |
| Bates numbers and header/footer                                   | medium               | **Out**                                                     | lead, owner did not object                                |
| **Convert and batch** (Dönüştürme ve toplu işler)                 |                      |                                                             |                                                           |
| PDF from images                                                   | medium               | **Core**, as photos opened                                  | owner, 2026-12-27 (PRD-49)                                |
| Text and Markdown to PDF                                          | medium               | **Later**                                                   | owner                                                     |
| Word, Excel, PowerPoint to PDF (Office conversion)                | large, experimental  | **Later**, last in line; may be dropped when its turn comes | owner                                                     |
| Camera scan (Kamerayla tarama)                                    | medium, experimental | **Out**                                                     | owner (2026-12-10)                                        |
| Batch and recipes                                                 | large                | **Out**                                                     | lead, owner did not object                                |
| Compare                                                           | large                | **Out**                                                     | lead, owner did not object                                |
| OCR (Metin tanıma)                                                | large                | **Core**                                                    | owner, 2026-12-27 (PRD-49)                                |
| **App and phone** (Uygulama ve telefon)                           |                      |                                                             |                                                           |
| Undo, history, autosave                                           | medium               | **Core**                                                    | lead, owner did not object                                |
| Settings: language and appearance                                 | medium               | **Core**                                                    | lead, owner did not object                                |
| Keyboard shortcuts                                                | small                | **Core**                                                    | lead, owner did not object                                |
| Command palette                                                   | small                | **Later**                                                   | lead, owner did not object                                |
| Phone edition                                                     | large                | **Later**                                                   | lead, owner did not object                                |
| Labs trials (Labs denemeleri)                                     | medium, experimental | **Out**                                                     | lead, owner did not object                                |
| Old glass and the cover Library (Cam efekti ve kapaklı kütüphane) | large                | **Out**                                                     | lead, owner did not object                                |

The last row is the old app's look. The new app's glass is a separate question (GLS-28).

## Core, in port order

The roadmap's phase order ([roadmap.md](roadmap.md), phases 2 to 7).

1. Open and read: open a PDF; recent files and the sample PDF; reading and zoom; select and copy
   text; find; outline and links.
2. Pen and markup: pen and eraser; highlighter and text marks; shapes; text box and note;
   selection and properties.
3. Text and images: text editing of existing text; images (move, resize, replace, add).
4. Sign: signature, saved once and placed with a tap.
5. Pages: page grid; page operations; merge and tabs.
6. Save and trust: save, save a copy, print.
7. Cross-cutting, built along the way: privacy and offline; undo, history, autosave; settings
   (language and appearance); keyboard shortcuts.

## Later

After 1.0, in the four waves of the roadmap's phase 10. Each arrives behind an in-app switch, off
until the owner approves it (PRD-44), one at a time.

1. Wave 1, closest to PDF editing: redaction; split, interleave,
   resize; password protection; document info and metadata; outline editing.
2. Wave 2: page numbers and watermark; smaller copy, flatten, images or text; stamps; command
   palette.
3. Wave 3: the phone edition, with editing.
4. Wave 4, conversion: Text and Markdown to PDF; Office conversion last,
   and it may be dropped when its turn comes.

## Out

Comments panel; form creation; certificate signing; Bates numbers and header/footer; camera
scan; batch and recipes; compare; Labs trials; the old glass and cover Library.

Out means the feature is not built in the new app. Its code stays in the frozen app and the
engine; nothing is deleted from `packages/engine`.
