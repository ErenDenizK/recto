# Features for the new app

The 45 features of the [feature table](feature-table/index.html), grouped as on that page. Each
starts from the lead's recommendation there; the owner's answers of 2026-12-10 change six of
them. Decision rows: PRD-44 (this list), PRD-43 (the restart).

Weight is the porting work: small, medium or large. "Experimental" marks a feature that was a
prototype or a Labs trial in the old app.

| Feature                                                           | Weight               | Decision                                                    | Source                     |
| ----------------------------------------------------------------- | -------------------- | ----------------------------------------------------------- | -------------------------- |
| **Open and read** (Aç ve oku)                                     |                      |                                                             |                            |
| Open a PDF                                                        | small                | **Core**                                                    | lead, owner did not object |
| Recent files and the sample PDF                                   | small                | **Core**                                                    | lead, owner did not object |
| Reading and zoom                                                  | large                | **Core**                                                    | lead, owner did not object |
| Select and copy text                                              | medium               | **Core**                                                    | lead, owner did not object |
| Find                                                              | medium               | **Core**                                                    | lead, owner did not object |
| Outline and links                                                 | small                | **Core**                                                    | lead, owner did not object |
| **Pages** (Sayfalar)                                              |                      |                                                             |                            |
| Page grid                                                         | large                | **Core**                                                    | lead, owner did not object |
| Page operations (rotate, delete, duplicate, extract, insert)      | medium               | **Core**                                                    | lead, owner did not object |
| Merge and tabs                                                    | medium               | **Core**                                                    | lead, owner did not object |
| Split, interleave, crop, resize                                   | medium               | **Later**                                                   | lead, owner did not object |
| **Markup** (İşaretleme)                                           |                      |                                                             |                            |
| Pen and eraser                                                    | large                | **Core**                                                    | lead, owner did not object |
| Highlighter and text marks                                        | medium               | **Core**                                                    | lead, owner did not object |
| Shapes                                                            | medium               | **Core**                                                    | lead, owner did not object |
| Text box and note                                                 | medium               | **Core**                                                    | lead, owner did not object |
| Selection and properties                                          | medium               | **Core**                                                    | lead, owner did not object |
| Comments panel (Yorumlar paneli)                                  | medium               | **Out**                                                     | owner                      |
| Stamps and images                                                 | medium               | **Later**                                                   | lead, owner did not object |
| Lasso (Kement)                                                    | medium               | **Later**                                                   | owner                      |
| **Text and forms** (Metin ve formlar)                             |                      |                                                             |                            |
| Text editing, of existing text (Metin düzenleme)                  | large                | **Core**                                                    | owner                      |
| Form filling                                                      | medium               | **Later**                                                   | lead, owner did not object |
| Form creation                                                     | medium               | **Out**                                                     | lead, owner did not object |
| **Signing and security** (İmza ve güvenlik)                       |                      |                                                             |                            |
| Signature (fill and sign)                                         | medium               | **Later**                                                   | lead, owner did not object |
| Certificate signing (Sertifikalı imza)                            | medium               | **Out**                                                     | lead, owner did not object |
| Redaction (Karartma)                                              | large                | **Later**                                                   | lead, owner did not object |
| Password protection                                               | small                | **Later**                                                   | lead, owner did not object |
| Document info and metadata                                        | medium               | **Later**                                                   | lead, owner did not object |
| Privacy and offline                                               | small                | **Core**                                                    | lead, owner did not object |
| **Save and export** (Kaydet ve dışa aktar)                        |                      |                                                             |                            |
| Save, save a copy, print                                          | large                | **Core**                                                    | lead, owner did not object |
| Smaller copy, flatten, save as images or text                     | medium               | **Later**                                                   | lead, owner did not object |
| Page numbers and watermark                                        | medium               | **Later**                                                   | lead, owner did not object |
| Bates numbers and header/footer                                   | medium               | **Out**                                                     | lead, owner did not object |
| **Convert and batch** (Dönüştürme ve toplu işler)                 |                      |                                                             |                            |
| PDF from images                                                   | medium               | **Later**                                                   | lead, owner did not object |
| Text and Markdown to PDF                                          | medium               | **Later**                                                   | owner                      |
| Word, Excel, PowerPoint to PDF (Office conversion)                | large, experimental  | **Later**, last in line; may be dropped when its turn comes | owner                      |
| Camera scan (Kamerayla tarama)                                    | medium, experimental | **Out**                                                     | lead, owner did not object |
| Batch and recipes                                                 | large                | **Out**                                                     | lead, owner did not object |
| Compare                                                           | large                | **Out**                                                     | lead, owner did not object |
| OCR (Metin tanıma)                                                | large                | **Later**                                                   | owner                      |
| **App and phone** (Uygulama ve telefon)                           |                      |                                                             |                            |
| Undo, history, autosave                                           | medium               | **Core**                                                    | lead, owner did not object |
| Settings: language and appearance                                 | medium               | **Core**                                                    | lead, owner did not object |
| Keyboard shortcuts                                                | small                | **Core**                                                    | lead, owner did not object |
| Command palette                                                   | small                | **Later**                                                   | lead, owner did not object |
| Phone edition                                                     | large                | **Later**                                                   | lead, owner did not object |
| Labs trials (Labs denemeleri)                                     | medium, experimental | **Out**                                                     | lead, owner did not object |
| Old glass and the cover Library (Cam efekti ve kapaklı kütüphane) | large                | **Out**                                                     | lead, owner did not object |

The last row is the old app's look. The new app's glass is a separate question (GLS-28).

## Core, in port order

1. Open: open a PDF; recent files and the sample PDF.
2. Read: reading and zoom; select and copy text; find; outline and links.
3. Organise pages: page grid; page operations; merge and tabs.
4. Mark up: pen and eraser; highlighter and text marks; shapes; text box and note; selection
   and properties.
5. Edit text: text editing of existing text.
6. Export: save, save a copy, print.
7. Cross-cutting, built along the way: privacy and offline; undo, history, autosave; settings
   (language and appearance); keyboard shortcuts.

## Later

Each arrives behind an in-app switch, off until the owner approves it (PRD-44). The phone
edition comes last of the main work; Office conversion is last in line.

Split, interleave, crop, resize; stamps and images; lasso; form filling; signature; redaction;
password protection; document info and metadata; smaller copy, flatten, images or text; page
numbers and watermark; PDF from images; Text and Markdown to PDF; OCR; command palette; phone
edition; Office conversion.

## Out

Comments panel; form creation; certificate signing; Bates numbers and header/footer; camera
scan; batch and recipes; compare; Labs trials; the old glass and cover Library.

Out means the feature is not built in the new app. Its code stays in the frozen app and the
engine; nothing is deleted from `packages/engine`.
