<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/media/wordmark-night.svg">
    <img src=".github/media/wordmark-day.svg" height="44" alt="recto">
  </picture>
</h1>

<p align="center">
  A PDF editor that runs in your browser. The file stays on your device.<br>
  <b><a href="https://erendenizk.github.io/recto/">Open Recto</a></b>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/media/hero-night.webp">
  <img src=".github/media/hero-day.webp" width="100%" alt="In Recto, the misprinted title Erata is corrected to Errata, a missing ring is drawn round Saturn, and a skull is moved from the tail of a skeleton to its neck">
</picture>

Free, open source, no account, no watermark. It works without a network after the first visit.

## Change the words that are already there

<img src=".github/media/text.webp" width="100%" alt="Words inside a paragraph are changed, and its lines flow again">

Click a paragraph and type. It keeps its typeface where the file allows it, and the lines flow again.
Where a text cannot be changed faithfully, Recto says so and leaves it alone.

## Fill it in and sign it

<img src=".github/media/sign.webp" width="100%" alt="A name, a tick and a date go into a form, then a signature lands on its line">

Draw a signature, type it, or take a photo of one on paper. It is kept on your device for next time.

## Select the words of a scan

<img src=".github/media/scan.webp" width="100%" alt="The text of a scanned letter is recognised, and the hours in it are selected and highlighted">

Open a scan or a photo of a page and choose "Recognize text". Recto reads it on your device, in nine
languages, and puts the words where they stand, in a few seconds a page: find them, mark them, copy
them. A page photographed at an angle or lying on its side is no trouble. Its first use fetches what
it needs from the same address; after that it works without a network too.

## Put the pages in order

<img src=".github/media/pages.webp" width="100%" alt="All pages fly into a grid, page 5 is dragged behind page 4, and reading goes on">

Move, turn, duplicate, remove or extract pages, and add those of another PDF.

Also: pen, highlighter, eraser, shapes, text boxes, images, find, and undo for all of it.

## On a phone

<p align="center"><img src=".github/media/phone.webp" width="88%" alt="Recto on a phone: the home page, a page being read, and a signature being placed"></p>

The phone has a small edition of its own, for reading, finding, signing and sharing. Add it to your
home screen and it opens like an app.

## Why

You have something to do with a PDF, so you look for a tool. It says free. Then it wants an account,
or it puts a watermark on your page, or it asks for money once you are done. Or it does not even do
the job properly. And the program that does costs a ridiculous amount.

For what? Most of the time you only want to read it, write on it, change a line, put two together or
take a page out. Nobody should have to wander around odd sites, sign up or pay for that, or upload
their file anywhere.

So I made this, for myself and for the people around me. It runs on your own device, your file stays
with you, and it is all open source. Anyone can use it.

## Where your file goes

Nowhere. There is no server to send it to. The page may only talk to the address it came from
([the rule](apps/recto/index.html), `connect-src 'self'`), and you can watch that yourself: open the
network panel of your browser, or switch the network off and keep working. There are no cookies and
no statistics. Unsaved work is kept in the browser's own storage, and "Forget everything" in the
menu clears it.

## What it does not do

- Black out content for good, compare files, or open Office files.
- Read handwriting. And what it reads off a photo can have mistakes.
- Prove who signed. A signature here is a picture, not a certificate.
- Calculate in forms, or fill the ones made only for Adobe's XFA.
- Keep a password on the saved file. It tells you before you save.

The [release notes](docs/releases/) have the full list, and [what comes next](docs/restart/next-release.md)
is written down too.

## Run it yourself

Every [release](https://github.com/ErenDenizK/recto/releases) has a zip: put its content on any
static host. Or build it, with Node.js 22:

```sh
corepack enable
pnpm install
pnpm dev
```

It stands on [PDFium](https://pdfium.googlesource.com/pdfium/), React and
[others](NOTICE). One person directs it and AI agents write most of the code, in the open:
[how to take part](CONTRIBUTING.md), [how to report a security fault](SECURITY.md).

[Apache-2.0](LICENSE)
