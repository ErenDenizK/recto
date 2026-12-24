# Contributing

Recto is a PDF editor that runs in the browser. One person directs it and AI agents write most of
the code, in the open. People are welcome too. Answers can take a week.

## Before you start

- A fault: open an issue with the steps and, if you can, a PDF that shows it. Never attach a file
  that holds personal data. For a security fault, see [SECURITY.md](SECURITY.md).
- A small fix: send it. Anything larger, or anything a person would see: open an issue first. The
  [feature list](docs/restart/features.md) says what is in, what comes later and what stays out.
- Code, comments, commits and issues are in English. The words of the app are in English and
  Turkish, in `apps/recto/messages/`.

## Set up

Node.js 22 (`.nvmrc`) and pnpm, which Corepack brings.

```sh
corepack enable
pnpm install
pnpm dev                                    # the app at http://localhost:5173
pnpm exec playwright install chromium       # once, for the tests
```

## Where things are

- `apps/recto`: the app. `packages/app-core`: its logic, without React.
- `packages/engine`: PDFium in a worker. `packages/document-model`: pages, commands, history.
- `apps/web`: the old app. It is kept working and takes no changes.
- [CLAUDE.md](CLAUDE.md) holds the code rules, and `docs/process/decisions.md` what was decided.

## Send a change

- Branch from `develop`, where all work lands, and open the pull request into it. It is merged
  with a merge commit when `checks / ok` is green. A merge is live at `/recto/next/`, the build in
  progress; the app at `/recto/` changes only with a release.
- One subject for each pull request. A changed behaviour comes with a test, and a changed screen
  with pictures before and after.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/), for example
  `fix(recto): keep the zoom when the window turns`.
- Run `pnpm format:check`, `pnpm lint`, `pnpm typecheck` and
  `pnpm --filter @pdf-editor/recto --filter @pdf-editor/app-core test`.
- A new package that ships with the app has to be named in [NOTICE](NOTICE), or the build fails.

## Releases

`main` holds the released version and stands still between releases. A release is made by hand from
`develop` when the maintainer decides: the version in `apps/recto/package.json`, the notes in
`docs/releases/<version>.md`, then the Release workflow, which moves `main` forward, tags it and
puts it live. Nobody commits to `main`.

Be kind; the [code of conduct](CODE_OF_CONDUCT.md) applies. Contributions are under
[Apache-2.0](LICENSE).
