# Notices

This prototype is one self-contained page. It ports the new app's own code and, through it,
constants and shader passages from third-party code under the MIT licence, and it embeds the
app's two typefaces. Each port is marked in a comment where it is used.

## Recto (own code)

- The glass: the shader and renderer of `apps/recto/src/glass/shader.ts` and `renderer.ts`,
  with one change: the sheets under the glass are drawn in the shader (paper and ruled lines,
  box-filtered per tap) instead of read from page canvases. The pointer's light (GLS-32) is
  not ported.
- The springs: `solve` and `spring` from `packages/app-core/src/motion`, the stepped `Spring`
  and `Fade` from `apps/recto/src/glass/springs.ts`.
- The shapes: `shapeOf`, `swellScale`, `gap`, `cohesion` and `budNeck` from
  `apps/recto/src/glass/shapes.ts`; the rail of way A is `flyoutShape` turned upright.
- The tokens, measures and icons: `apps/recto/src/design/tokens.css`, `system.ts`,
  `icons/index.tsx`; the drawn sky: `apps/recto/src/design/ground.ts`.
- The reader's column and the pages grid's measures: `apps/recto/src/reader/layout.ts`,
  `packages/app-core/src/pages/grid.ts`.

## Liquid Glass UI (bilalgursen/liquid-glass), MIT

Copyright (c) 2026 Bilal Abdullah Gürşen. https://github.com/bilalgursen/liquid-glass, as the
app's `apps/recto/src/glass/NOTICE.md` records it. Taken through the app: the SPRINGS values
press, slide, budOut and budIn; SWELL's scale; the LIGHT constants; COHESION's idea and reach;
BUD's seed and grown; the golden-angle Gaussian frost and the peaked neck falloff of the smooth
minimum. The reference credits Glass HQ's liquid-glass 0.0.2 (MIT) for LIGHT and Liquid Glass
Studio (MIT) for the fusion of glasses by a smooth union.

MIT License text (as in the reference's LICENSE):

    Permission is hereby granted, free of charge, to any person obtaining a copy of this
    software and associated documentation files (the "Software"), to deal in the Software
    without restriction, including without limitation the rights to use, copy, modify, merge,
    publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons
    to whom the Software is furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all copies or
    substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
    INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
    PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE
    FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
    OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
    DEALINGS IN THE SOFTWARE.

## Funnel Display and Funnel Sans, SIL Open Font License 1.1

The app's subsets (`apps/recto/src/design/fonts`, whose `OFL.txt` holds the licence), embedded
as data in the page's first style block.
