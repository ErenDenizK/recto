/**
 * What the select tool can take (DSN-116): every mark the app makes or can move, one entry per
 * kind. Each says which annotations are of it and how its box is sized: a corner keeps the
 * ratio; a text box is made wider or narrower from its sides and its lines flow again. A shape
 * (DSN-117) is sized as it was drawn (DSN-122): a rectangle or an ellipse from its corners and
 * from its four sides, which stretch it; a line or an arrow by its two ends, each moved alone.
 *
 * A placed signature is known by its mark (`isPlacedSignature`), before its ink or its picture
 * could be taken for a pen stroke or a picture. Hidden and locked marks are left out: nothing
 * may change them.
 */
import { isPictureStamp } from '@pdf-editor/app-core/images';
import { isPlacedSignature } from '@pdf-editor/app-core/signatures';
import type { Annotation } from '@pdf-editor/engine';

export type MarkKind = 'signature' | 'highlighter' | 'pen' | 'textbox' | 'picture' | 'shape';

/**
 * How a mark is sized: from its corners, keeping the ratio; wider from its sides; from its
 * corners and its sides (`sides`); or by its two ends (`ends`).
 */
export type Sizing = 'ratio' | 'width' | 'sides' | 'ends';

interface Kind {
  readonly kind: MarkKind;
  readonly is: (a: Annotation) => boolean;
  readonly sizing: Sizing;
}

/** In the order they are asked: a signature first, as its ink or picture is one of the others. */
const KINDS: readonly Kind[] = [
  { kind: 'signature', is: isPlacedSignature, sizing: 'ratio' },
  {
    kind: 'highlighter',
    is: (a) => a.kind === 'ink' && a.blendMode === 'multiply',
    sizing: 'ratio',
  },
  { kind: 'pen', is: (a) => a.kind === 'ink', sizing: 'ratio' },
  { kind: 'textbox', is: (a) => a.kind === 'free-text', sizing: 'width' },
  { kind: 'picture', is: (a) => a.kind === 'stamp' && isPictureStamp(a), sizing: 'ratio' },
  {
    kind: 'shape',
    is: (a) => a.kind === 'square' || a.kind === 'circle' || a.kind === 'line',
    sizing: 'ratio',
  },
];

/** The kind of a mark the select tool can take, or null for one it cannot. */
export function markKind(a: Annotation): MarkKind | null {
  if (a.flags?.hidden === true || a.flags?.locked === true) return null;
  return KINDS.find((k) => k.is(a))?.kind ?? null;
}

/** How a mark the select tool takes is sized: a shape as it was drawn, the others by kind. */
export function sizingOf(a: Annotation): Sizing {
  if (a.kind === 'line') return 'ends';
  if (a.kind === 'square' || a.kind === 'circle') return 'sides';
  return KINDS.find((k) => k.is(a))?.sizing ?? 'ratio';
}

/** The marks of `annotations` the select tool can take, in the page's order. */
export function selectable(annotations: readonly Annotation[]): Annotation[] {
  return annotations.filter((a) => markKind(a) !== null);
}
