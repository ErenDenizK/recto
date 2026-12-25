#!/usr/bin/env bash
# Builds the public site into <out>, for .github/workflows/deploy.yml (PRC-50) and for looking at
# it on one's own machine. Run it in an installed checkout of `develop`.
#
#   tools/ci/site.sh <base> <out> [<released>]
#
# <base> is the site's address on its host (/recto/). <released> is an installed checkout of
# `main`, which exists from the first release on:
#
#   without it   <base> the old app         <base>next/ develop, on the storage that is to be the
#                                           released app's
#   with it      <base> the released app    <base>next/ develop, on a storage of its own
#                <base>old/ the old app, as it was at the release
#
# RECTO_SITE_ORIGIN (https://erendenizk.github.io) is the host: what a shared link shows needs it.
#
# What comes from `main` is stamped with its commit's time, so that it is the same build, byte for
# byte, however often `develop` deploys: a returning visitor's service worker finds nothing new.
set -euo pipefail
base=$1
mkdir -p "$2"
out=$(cd "$2" && pwd)
released=${3:-}

# <app> <checkout> <base> <folder of the site>. Both apps stamp the build with GITHUB_SHA, the
# commit that started the run; each is given the one it is built from.
build() {
  (
    cd "$2"
    GITHUB_SHA=$(git rev-parse HEAD)
    export GITHUB_SHA VITE_BASE_PATH=$3
    pnpm --filter "@pdf-editor/$1" build
  )
  test ! -e "$out/$4/index.html"
  mkdir -p "$out/$4"
  cp -R "$2/apps/$1/dist/." "$out/$4/"
}

if [ -z "$released" ]; then
  build web . "$base" .
  build recto . "${base}next/" next
else
  (
    SOURCE_DATE_EPOCH=$(git -C "$released" log -1 --format=%ct)
    export SOURCE_DATE_EPOCH
    build recto "$released" "$base" .
    build web "$released" "${base}old/" old
  )
  # Its page stays as it is but for this: a search leads to the app there is now.
  sed -i 's#<title>#<meta name="robots" content="noindex" />&#' "$out/old/index.html"
  grep -q 'content="noindex"' "$out/old/index.html"
  # GitHub Pages shows the root's page for an address that does not exist: the old app's plain one,
  # which leads to the app there is now.
  sed "s#\"${base}old/\"#\"$base\"#g" "$out/old/404.html" > "$out/404.html"
  RECTO_STORAGE_PREFIX=recto2-next: build recto . "${base}next/" next
fi
