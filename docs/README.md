# Documents

Recto was rebuilt in December 2026. The first table is about the app as it is now. The rest is the
record of the old one, kept because decisions point to it.

## Recto now

| Document | What is in it |
| --- | --- |
| [restart/README.md](restart/README.md) | Where the work stands, what the app does, its known limits |
| [restart/features.md](restart/features.md) | What is in, what comes later, what stays out |
| [restart/next-release.md](restart/next-release.md) | What comes after 1.0, and why it waits |
| [releases/](releases/) | The notes of every release |
| [restart/pocket.md](restart/pocket.md) | The edition for the phone |
| [process/decisions.md](process/decisions.md) | Every decision in one line, with its reason behind the link |
| [restart/working.md](restart/working.md) | How the work runs: one person directs it, AI agents write most of the code |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | How to set it up and send a change |

## How it is built, in short

- `apps/recto` is the interface: React, and nothing that knows what a PDF is.
- `packages/app-core` is its logic without an interface: documents, saving, finding, the session
  that survives a reload.
- `packages/document-model` holds pages, commands and the history. It points at the pages of the
  opened files and never changes them.
- `packages/engine` runs PDFium in a worker: it draws pages, reads and edits text and images, and
  writes the saved file, which is always a new one.
- There is no server part. A static host is enough.

## The old app's record

`apps/web`, the first Recto, stays online as it was. These describe it, not the app of today:
[ARCHITECTURE.md](ARCHITECTURE.md), [VISION.md](VISION.md), [ROADMAP.md](ROADMAP.md), [adr/](adr/README.md),
[specs/](specs/), [design/](design/), [brand/](brand/README.md), [company/](company/),
[plan/](plan/), [qa/](qa/), [research/](research/), [family/](family/) and
[archive/](archive/README.md).
