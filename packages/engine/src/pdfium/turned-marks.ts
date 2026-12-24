/**
 * Underline and strikethrough of text that is turned on its page (DSN-164): a file may
 * draw its words up or down the page and stand it up again with /Rotate. The appearance PDFium
 * generates always runs along the unturned page, so its line crossed such words. Here the text
 * under each quad says which way it runs, and the line and the quad's corner order (which
 * followed /Rotate) follow it. Text that runs along the page looks as it did.
 */
import type { Rect } from '@pdf-editor/document-model';

import { RawText } from '../text-edit/raw';
import type { MarkupAnnotation } from '../types';
import { setAnnotationAppearance, withAnnotation } from './host/annot-appearance';
import type { RawAccess } from './host/hosted-engine';

/** Quarter turns against the clock from the page's own direction. */
type Turn = 0 | 1 | 2 | 3;

/** The direction the text runs, per quarter turn. */
const ALONG = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
/** The line's width, and how far above the quad's foot an underline runs: PDFium's own. */
const LINE = 1;

const n = (v: number) => String(Math.round(v * 1000) / 1000);

function colour(hex: string | undefined): string {
  const at = (i: number) => Number.parseInt((hex ?? '#000000').slice(i, i + 2), 16) / 255;
  return [1, 3, 5].map((i) => n(at(i))).join(' ');
}

/** The quarter turn of the text under each quad (0 where there is none). */
function turnsOf(access: RawAccess, pageIndex: number, quads: readonly Rect[]): Turn[] {
  const raw = new RawText(access.module, access.memory);
  const page = access.doc.acquirePage(pageIndex);
  try {
    return raw.withTextPage(page.pagePtr, (text) => {
      const turns = quads.map((): Turn | undefined => undefined);
      const count = raw.charCount(text);
      for (let i = 0; i < count && turns.includes(undefined); i++) {
        if (raw.charObject(text, i) === 0) continue;
        const box = raw.charBox(text, i);
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        const at = quads.findIndex(
          (q, k) =>
            turns[k] === undefined &&
            x >= q.x &&
            x <= q.x + q.width &&
            y >= q.y &&
            y <= q.y + q.height,
        );
        if (at < 0) continue;
        // PDFium's angle runs with the clock.
        const clockwise = Math.round(access.module.FPDFText_GetCharAngle(text, i) / (Math.PI / 2));
        turns[at] = ((4 - (((clockwise % 4) + 4) % 4)) % 4) as Turn;
      }
      return turns.map((turn) => turn ?? 0);
    });
  } finally {
    page.release();
  }
}

/** A point of `quad`: how far from its middle along the text and up from it, in halves. */
function pointOf(quad: Rect, turn: Turn, along: number, up: number): [number, number] {
  const [dx, dy] = ALONG[turn];
  const x = dx * along - dy * up;
  const y = dy * along + dx * up;
  return [
    quad.x + quad.width / 2 + (x * quad.width) / 2,
    quad.y + quad.height / 2 + (y * quad.height) / 2,
  ];
}

/** Draws underline or strikethrough `name` along its text. */
export function alignTextMark(access: RawAccess, name: string, mark: MarkupAnnotation): void {
  const turns = turnsOf(access, mark.pageIndex, mark.quads);
  const { module: m, memory: mem } = access;
  const lines = mark.quads.map((quad, i) => {
    const turn = turns[i] ?? 0;
    const height = turn % 2 === 0 ? quad.height : quad.width;
    const up = mark.kind === 'strikeout' || height <= 0 ? 0 : (2 * LINE) / height - 1;
    const [from, to] = [pointOf(quad, turn, -1, up), pointOf(quad, turn, 1, up)];
    return `${from.map(n).join(' ')} m ${to.map(n).join(' ')} l`;
  });
  withAnnotation(access, mark.pageIndex, name, (annot) => {
    mark.quads.forEach((quad, i) => {
      const turn = turns[i] ?? 0;
      const corners = [
        [-1, 1],
        [1, 1],
        [-1, -1],
        [1, -1],
      ] as const;
      mem.withMem(32, (p) => {
        mem.heap().HEAPF32.set(
          corners.flatMap(([along, up]) => pointOf(quad, turn, along, up)),
          p >> 2,
        );
        m.FPDFAnnot_SetAttachmentPoints(annot, i, p);
      });
    });
  });
  const gs = (mark.opacity ?? 1) < 1 ? '/GS gs ' : '';
  setAnnotationAppearance(access, mark.pageIndex, name, {
    content: `${gs}${colour(mark.color)} RG ${LINE} w\n${lines.join('\n')} S`,
  });
}
