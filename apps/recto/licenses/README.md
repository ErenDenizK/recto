# Licence texts the packages do not carry

`tooling/licenses.ts` writes `licenses.txt` into every build of the app: the licence of each
package and font that is really in the bundle. A package's own licence file is read from the
package. This folder holds what a package leaves out, one folder for each `<name>@<version>`, and
the build fails when a shipped package has moved on to a version that has no folder yet.

The texts are copies, unchanged. Do not edit or retype them.

## `@embedpdf/pdfium@2.15.1`

The package's `pdfium.wasm` is the file in `packages/pdfium/src/vendor/` of
[embedpdf/embed-pdf-viewer](https://github.com/embedpdf/embed-pdf-viewer), branch `v2`, commit
`dfb2df81` (sha256 `5e4cd023c3dad4a895b3571ca573d3fc51bac6de48360d95283134385b954eaa` for both). At
that commit the PDFium source is [embedpdf/pdfium](https://github.com/embedpdf/pdfium) at
`73a041a5c1aaffa09ebb64f1981ff501cb91a41c` (2026-09-16), built without V8, XFA and Skia by
Emscripten 3.1.70. Its `BUILD.gn` files and includes give the parts below; its `DEPS` gives their
revisions.

| File | Taken from |
| --- | --- |
| `Anti-Grain-Geometry.txt` | the PDFium source, `third_party/agg23/copying` |
| `FreeType.txt` | the PDFium source, `third_party/freetype/FTL.TXT` |
| `LittleCMS.txt` | the PDFium source, `third_party/lcms/LICENSE` |
| `OpenJPEG.txt` | the PDFium source, `third_party/libopenjpeg/LICENSE` |
| `Abseil.txt` | abseil/abseil-cpp at `20260526.rc2`, `LICENSE` |
| `fast_float.txt` | fastfloat/fast_float at `cb1d42aa` (the revision in `DEPS`), `LICENSE-MIT` |
| `ICU.txt` | unicode-org/icu at `release-78.3`, `LICENSE` |
| `libjpeg-turbo.txt` | libjpeg-turbo/libjpeg-turbo at `3.1.3`, `LICENSE.md` |
| `Independent-JPEG-Group.txt` | libjpeg-turbo/libjpeg-turbo at `3.1.3`, `README.ijg` |
| `libpng.txt` | pnggroup/libpng at `v1.6.43` (the version in the wasm), `LICENSE` |
| `zlib.txt` | madler/zlib at `v1.3.1` (the version in the wasm), `LICENSE` |
| `Chromium.txt` | chromium/chromium, `LICENSE`: Chromium's changes to zlib and its build files |
| `Apache-PDFBox.txt` | apache/pdfbox, `NOTICE.txt`: `cpdf_cloudy_border.cpp` is derived from it |
| `Emscripten.txt` | emscripten-core/emscripten at `3.1.70`, `LICENSE` |
| `musl.txt`, `libc++.txt`, `libc++abi.txt`, `compiler-rt.txt` | the same, under `system/lib/` |

PDFium takes Abseil, ICU, libjpeg-turbo, libpng and zlib from Chromium's own copies on
`chromium.googlesource.com`, which could not be reached when these were gathered (2026-12-24). The
texts above are from the projects those copies come from; Chromium's copies may add notices of
their own. Emscripten's allocator, dlmalloc, is in the public domain.

## `qpdf@12.4.2`

`packages/engine/qpdf/dist/` is built by us (`build.sh` there; `BUILD-INFO.txt` names the versions),
so there is no package to read a licence from.

| File | Taken from |
| --- | --- |
| `LICENSE.txt`, `NOTICE.md` | qpdf/qpdf at `v12.4.2` |
| `zlib.txt` | madler/zlib at `v1.3.1`, `LICENSE` |
| `libjpeg-turbo.txt` | libjpeg-turbo/libjpeg-turbo at `3.1.2`, `LICENSE.md` |
| `Independent-JPEG-Group.txt` | libjpeg-turbo/libjpeg-turbo at `3.1.2`, `README.ijg` |
| `Emscripten.txt` | emscripten-core/emscripten at `6.0.10`, `LICENSE` |
| `musl.txt` | the same, `system/lib/libc/musl/COPYRIGHT` |
| `libc++.txt`, `libc++abi.txt`, `compiler-rt.txt` | the same, `LICENSE.TXT` under `system/lib/` |

Fetched on 2026-12-26.

## `brotli@1.3.3`, `dfa@1.2.0`

Both packages say "MIT" and hold no licence text. The files here say so.
