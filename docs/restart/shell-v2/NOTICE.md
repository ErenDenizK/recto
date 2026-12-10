# Notices

This prototype ports constants and shader passages from third-party MIT-licensed code. Each
port is marked in a comment where it is used.

## Liquid Glass UI (bilalgursen/liquid-glass), MIT

Copyright (c) 2026 Bilal Abdullah Gürşen. https://github.com/bilalgursen/liquid-glass
(source read from `src/components/liquid-glass/engine.ts` and `glass-layer.tsx`).

Taken from it:

- `src/look.ts`: the SPRINGS values press, slide, budOut and budIn; PRESS_SCALE (1.08); the
  LIGHT constants (size, sizeMin, sizeMax, rise, riseBounce, fade); the PULL constants;
  COHESION's idea and its reach (a softness eased in as the gap closes); BUD's seed and grown;
  the MENU constants (open/close spring periods and bounces, round, roundFrom, roundUntil,
  labelFrom/To, contentFrom/To, frostFrom/To).
- `src/shapes.ts`: `rubberBand`.
- `src/shader.ts`: the 32-tap golden-angle Gaussian frost (`frosted`) with a mip per tap, and
  the peaked neck falloff of the smooth minimum (`blobSoft`).

The reference itself credits, for the parts used here:

- Glass HQ's liquid-glass 0.0.2 (MIT, https://github.com/Glass-HQ/liquid-glass): the numbers
  of LIGHT, PULL and MENU.
- Liquid Glass Studio (MIT, https://github.com/iyinchao/liquid-glass-studio): the fusion of
  glasses by a smooth union of their distance fields (COHESION).
- Glisse (MIT, https://github.com/0kzh/glisse): bezel bend optics (read, not ported here).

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

- `src/springs.ts`: `solve` and `spring` from `apps/web/src/motion/springs.ts`.
- `src/shader.ts`: the bezel slope, Snell pull, rim light and legibility floor from
  `apps/web/src/glass-gpu/shaders.ts`; the smooth-min grouping from `apps/web/lab/glass/t2-gl.ts`.
- `src/renderer.ts`: page textures keyed by revision with mips, one scissored triangle per
  group, `legibilityBound`, from `apps/web/src/glass-gpu/renderer.ts` and `geometry.ts`.
