# Notices

The glass ports constants and shader passages from third-party MIT-licensed code. Each port is
marked "MIT" in a comment where it is used.

## Liquid Glass UI (bilalgursen/liquid-glass), MIT

Copyright (c) 2026 Bilal Abdullah Gürşen. https://github.com/bilalgursen/liquid-glass
(source read from `src/components/liquid-glass/engine.ts`, `glass-layer.tsx` and
`glass-lens.tsx`).

Taken from it:

- `look.ts`: the SPRINGS values press, slide, budOut and budIn; SWELL's scale (PRESS_SCALE,
  1.08); the LIGHT constants (size, sizeMin, sizeMax, rise, riseBounce, fade); COHESION's idea
  and its reach (a softness eased in as the gap closes); BUD's seed and grown; the MENU constants
  (open/close spring periods and bounces, round, roundFrom, roundUntil, contentFrom/To,
  frostFrom/To); HOVER's lean, the share by which the rim light turns towards the cursor (its
  cursor light, `uLightMix * 0.4`).
- `shader.ts`: the golden-angle Gaussian frost (`frosted`) with a mip per tap, and the peaked
  neck falloff of the smooth minimum (`blobSoft`); the rim's two lobes aimed at the cursor.
- `lens.ts`: the clear drop's optics and their numbers (the bevel's height, the magnified middle,
  the bend and its split of colours, the top's reflection, the inner shading, the rim's light, the
  shadow, the frosting over into the flat colour), from the shader's `main` and `glass-lens.tsx`.
- `design/pieces/slide.ts`: how near its place a travelling drop closes, and how long a press is
  held before the drop opens under it, from `glass-lens.tsx`.

The reference itself credits, for the parts used here:

- Glass HQ's liquid-glass 0.0.2 (MIT, https://github.com/Glass-HQ/liquid-glass): the numbers of
  LIGHT and MENU.
- Liquid Glass Studio (MIT, https://github.com/iyinchao/liquid-glass-studio): the fusion of
  glasses by a smooth union of their distance fields (COHESION).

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

## Recto (own code)

- `springs.ts` steps app-core's `solve` (the old app's `motion/springs.ts`).
- `shader.ts`: the bezel slope, Snell pull, rim light and legibility floor from the old app's
  `apps/web/src/glass-gpu/shaders.ts`; the smooth-min grouping from `apps/web/lab/glass/t2-gl.ts`.
- `renderer.ts`: page textures keyed by revision with mips, one scissored triangle per group,
  `legibilityBound`, from `apps/web/src/glass-gpu/renderer.ts` and `geometry.ts`.
