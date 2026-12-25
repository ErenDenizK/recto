# Security

Recto runs in the browser. There is no server and no account, and a document is never uploaded.

## Report a fault

Report it privately through
[GitHub Security Advisories](https://github.com/ErenDenizK/recto/security/advisories/new), not in
a public issue or pull request. Say what happens and what it allows, the steps, your browser and
system, and add the smallest PDF that shows it, without personal data.

One person maintains Recto. You get an answer within a week, then we agree on when to publish.
You are credited in the advisory unless you prefer not to be.

## What is supported

Only the newest version: the app on the live site, the build of `develop` under `next/` beside it,
and the newest release. Fixes are not carried back to older ones, nor to the old app once it has
moved to `old/`.

## What counts

- A PDF that runs code, breaks the app for other open documents, or changes what they hold.
- Content of one document that appears in another, in a saved file it was not in, or in the
  browser's storage after "Forget everything".
- Any way to make the page run a script from a document, load something from another address, or
  send document data off the device.

## What does not

- Faults in the browser or its extensions, or a device that is already taken over.
- One tab that runs out of memory on a deliberately huge file.
- Missing response headers. The site is on GitHub Pages, which sends none of ours, so the content
  security policy is a tag in the page: it cannot forbid other sites to frame Recto, and a worker
  is not bound by it in every browser.

## Good to know

- A signature in Recto is a picture of one. It proves nothing about who signed.
- PDFs are read by PDFium, compiled to WebAssembly, in a worker. Its fixes reach Recto through
  the `@embedpdf/pdfium` package.
- The private keys in `tools/fixtures/keys/` and `test/fixtures/pki/` are made-up test data.
