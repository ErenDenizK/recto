/**
 * A place in the document's text (DSN-162), and the way between it and the page: a page and an
 * offset into its text on one side, a node of its text layer and an offset into that on the other.
 */
import { type PageText, TEXT_LAYER_ATTR } from '@pdf-editor/app-core/viewer';

export interface Mark {
  /** The page's index in the document. */
  readonly page: number;
  /** Into the page's text (`PageText.text`); Infinity is its end, on a page not read yet. */
  readonly offset: number;
}

/** A page's text as it is laid now. */
export interface Laid {
  readonly el: HTMLElement;
  readonly text: PageText;
  /** The page's displayed width, points. */
  readonly width: number;
}

/** Below 0 when `a` comes before `b`. */
export const compareMarks = (a: Mark, b: Mark): number =>
  a.page - b.page || (a.offset === b.offset ? 0 : a.offset - b.offset);

type Place = readonly [node: Node, offset: number];

/**
 * The node of a layer an offset is in. Between two lines it is the next one's start for the first
 * end of a selection and the last one's end for the second, so no empty end of a line is selected.
 */
export function placeOf({ el, text }: Laid, offset: number, side: 'from' | 'to'): Place {
  const { lines } = text;
  let at = lines.findLastIndex((line) =>
    side === 'from' ? line.start <= offset : line.start < offset,
  );
  if (at < 0) at = 0;
  const line = lines[at];
  if (side === 'from' && line && offset >= line.start + line.text.length && lines[at + 1]) at += 1;
  const div = el.children[at];
  if (div === undefined) return [el, 0];
  let left = Math.min(Math.max(0, offset - (lines[at]?.start ?? 0)), lines[at]?.text.length ?? 0);
  for (const span of div.children) {
    const node = span.firstChild;
    const length = span.textContent.length;
    if (node && left <= length) return [node, left];
    left -= length;
  }
  return [div, div.childNodes.length];
}

/** The place in the document's text of a node and an offset in it; undefined outside its layers. */
export function markOf(node: Node, offset: number): Mark | undefined {
  const own = node instanceof Element ? node : node.parentElement;
  const layer = own?.closest<HTMLElement>(`[${TEXT_LAYER_ATTR}]`);
  const text = layer && laidText.get(layer);
  if (!layer || !text) return undefined;
  const page = Number(layer.getAttribute(TEXT_LAYER_ATTR));
  if (own === layer) {
    const line = text.lines[offset];
    return { page, offset: line ? line.start : text.text.length };
  }
  const div = own?.closest('[data-line]');
  if (!div) return undefined;
  const line = text.lines[[...layer.children].indexOf(div)];
  const before = document.createRange();
  before.setStart(div, 0);
  before.setEnd(node, offset);
  return { page, offset: (line?.start ?? 0) + before.toString().length };
}

/** The text each layer shows. */
export const laidText = new WeakMap<Element, PageText>();
