/**
 * Decides, for every block of a page, where the article has it: set as text, inside a picture of
 * the page, or left out as a running head (PRD-48). Whatever is drawn and is no block's text is a
 * picture (PF-49); whatever text cannot be read truthfully in a row of words joins one; and where
 * the two cannot be told apart cleanly, the page is one whole picture. A page set wrong is worse
 * than its picture, so every doubt falls that way.
 */
import {
  bodySize,
  isBold,
  isDoubtful,
  isHidden,
  isMono,
  isSolid,
  lettersIn,
  type PageText,
  placeBlocks,
  type PlacedBlock,
  runningHeads,
  sheet,
} from './blocks';
import { area, covered, type Edges, gapTo, grown, overlapX, overlapY, shared, union } from './box';
import { isMark, type Pixels, type Shape, shapesOf } from './ink';
import type { PicturePiece } from './types';

export interface ArticleInput {
  readonly page: PageText;
  /** The two pages before it and the two after it, as far as the document has them. */
  readonly around: readonly PageText[];
  /** The whole page as displayed, its annotations with it, at about a pixel a point. */
  readonly pixels: Pixels;
}

export interface Picture {
  readonly shows: PicturePiece['shows'];
  readonly box: Edges;
  /** Something in it is drawn: it is more than letters that could not be set. */
  readonly drawn: boolean;
  /** The blocks whose letters stand in it. */
  readonly holds: readonly PlacedBlock[];
}

export interface Settled {
  readonly sheet: Edges;
  readonly body: number;
  readonly scan: boolean;
  /** The page's visible blocks in reading order; each is in exactly one of the three below. */
  readonly blocks: readonly PlacedBlock[];
  readonly set: ReadonlySet<PlacedBlock>;
  readonly pictures: readonly Picture[];
  readonly heads: ReadonlySet<PlacedBlock>;
  /** What a recognition read on a scan, in its order; empty when it cannot be trusted as words. */
  readonly read: readonly PlacedBlock[];
  /** Blocks whose bullet is drawn rather than written. */
  readonly bulleted: ReadonlySet<PlacedBlock>;
}

/** Pictures join across a gap of this much, points: the rows of a table first, then the rest. */
const JOINS = [12, 30];
/** A label stands this near what it names, points. */
const LABEL_REACH = 12;
/** One more line of a chart or a table: this near, along most of the picture and no longer. */
const RULE_REACH = 24;
/** A picture goes this far into a line of text, in the line's size, before it cuts the line. */
const CUTS = 0.25;
/** A stroke in the margin is no wider than this, points, and this little of its box is ink. */
const MARGIN = { width: 40, fill: 0.2 };
/** A drawing of so many parts is a page to look at, not to read. */
const MANY = 400;

const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}]/gu;
/** Letters without a meaning: private ones, the replacement character, control codes. */
const MEANINGLESS = /[\p{Co}\p{Cc}\p{Cn}\ufffd]/gu;

const letters = (blocks: Iterable<PlacedBlock>): number => {
  let n = 0;
  for (const { block } of blocks) n += lettersIn(block.text);
  return n;
};

/** The box takes letters off one of the block's lines, however many others it leaves whole. */
const cuts = (box: Edges, { lines, size }: PlacedBlock): boolean =>
  lines.some((line) => Math.min(overlapX(box, line), overlapY(box, line)) > CUTS * size);

/** The words of a page cannot be trusted: their order is not proven, or their letters are not read. */
function isUnreadable(blocks: readonly PlacedBlock[]): boolean {
  const text = blocks.map((b) => b.block.text).join('');
  const all = Math.max(1, lettersIn(text));
  const words = Math.max(1, text.match(/\p{L}/gu)?.length ?? 0);
  return (
    (text.match(RIGHT_TO_LEFT)?.length ?? 0) > 0.5 * words ||
    (text.replace(/\s/gu, '').match(MEANINGLESS)?.length ?? 0) > 0.05 * all
  );
}

export function settle({ page, around, pixels }: ArticleInput): Settled {
  const on = sheet(page.frame);
  const placed = placeBlocks(page);
  const others = around.map((o) => ({ blocks: placeBlocks(o), sheet: sheet(o.frame) }));
  const body = bodySize([placed, ...others.map((o) => o.blocks)]);
  // Hidden letters are no text to set; what they lie on is drawn, and that is found as ink.
  const blocks = placed.filter((b) => !isHidden(b));
  const visible = letters(blocks);
  const scan = visible === 0 || letters(placed) - visible > visible;
  const shapes = shapesOf(
    pixels,
    on.x1,
    blocks.map((b) => b.box),
  );
  const base = {
    sheet: on,
    body,
    blocks,
    read: [] as readonly PlacedBlock[],
    set: new Set<PlacedBlock>(),
    bulleted: new Set<never>(),
  };
  const hidden = placed.filter(isHidden);
  const whole = (): Settled => ({
    ...base,
    scan,
    read: scan && !isUnreadable(hidden) ? hidden : [],
    pictures: [{ shows: 'whole', box: on, drawn: true, holds: blocks }],
    heads: new Set(),
  });
  if (blocks.length === 0 && shapes.length === 0) {
    return { ...base, scan: false, pictures: [], heads: new Set() };
  }
  if (scan || isUnreadable(blocks) || shapes.length > MANY) return whole();

  const heads = new Set(runningHeads(blocks, on, others, body));
  const rest = blocks.filter((b) => !heads.has(b));
  const sorted = sort(rest, body);
  const { solid, short } = sorted;
  const { bulleted, ticked } = marksBefore(rest, shapes);
  for (const b of ticked.keys()) {
    solid.delete(b);
    short.delete(b);
    sorted.doubt.add(b);
  }
  const { figures, marks } = sortShapes(shapes, solid, rest);
  findRows(sorted);

  const makes = new Pictures(sorted, marks, body, on);
  for (const box of figures) makes.add('figure', box);
  for (const b of sorted.doubt) {
    const tick = ticked.get(b);
    makes.add(showsOf(b), tick === undefined ? b.box : union(b.box, tick), b);
  }
  makes.grow();
  const pictures = makes.list;

  // A head that stands inside a picture is seen there.
  for (const head of [...heads]) {
    const over = pictures.find((p) => covered(p.box, head.box) > 0.5);
    if (over === undefined) continue;
    heads.delete(head);
    over.holds.push(head);
  }

  // The safety net.
  const set = new Set([...solid, ...short]);
  const firm = letters(solid) + letters([...short].filter((b) => b.block.kind === 'heading'));
  const clash = pictures.some(
    (p, i) =>
      [...set].some((b) => cuts(p.box, b)) ||
      pictures.some((q, j) => j > i && shared(p.box, q.box) > 0),
  );
  const pictured = pictures.reduce((sum, p) => sum + area(p.box), 0) / area(on);
  const fewLines = pictures.length === 0 && solid.size === 0 && set.size <= 12;
  if (
    clash ||
    pictured > 0.7 ||
    (solid.size === 0 && shapes.length > 0) ||
    (!fewLines && firm < 0.5 * letters(rest))
  ) {
    return whole();
  }
  return { ...base, scan, set, pictures, heads, bulleted };
}

interface Sorted {
  /** Certainly running text. */
  readonly solid: Set<PlacedBlock>;
  /** Headings and short lines: text, unless a picture stands beside them. */
  readonly short: Set<PlacedBlock>;
  /** Letters that only make sense where they stand: they become pictures. */
  readonly doubt: Set<PlacedBlock>;
}

function sort(blocks: readonly PlacedBlock[], body: number): Sorted {
  const sorted: Sorted = { solid: new Set(), short: new Set(), doubt: new Set() };
  for (const b of blocks) {
    if (isSolid(b, body)) sorted.solid.add(b);
    else if (isDoubtful(b)) sorted.doubt.add(b);
    else sorted.short.add(b);
  }
  return sorted;
}

function showsOf(b: PlacedBlock): 'figure' | 'table' | 'code' {
  if (b.block.kind === 'cell') return 'table';
  if (isMono(b.block)) return 'code';
  // A line beside another line is a row; turned, drawn or mathematical letters are a drawing.
  return isDoubtful(b) ? 'figure' : 'table';
}

/**
 * Small marks drawn just left of a block's first line. A filled one is a bullet. A hollow one is a
 * box to tick: whether it is ticked is part of what the line says, so the two stay together.
 */
function marksBefore(blocks: readonly PlacedBlock[], shapes: readonly Shape[]) {
  const bulleted = new Set<PlacedBlock>();
  const ticked = new Map<PlacedBlock, Edges>();
  for (const { box, fill } of shapes) {
    const side = Math.max(box.x1 - box.x0, box.y1 - box.y0);
    if (side > 20 || side < 1.5) continue;
    const middle = (box.y0 + box.y1) / 2;
    const block = blocks.find(
      ({ block: { kind }, upright, start, size }) =>
        upright &&
        (kind === 'paragraph' || kind === 'list-item') &&
        middle > start.y - 0.9 * size &&
        middle < start.y + 0.2 * size &&
        box.x1 <= start.x + 0.5 &&
        start.x - box.x1 < 2.5 * size,
    );
    if (block === undefined) continue;
    if (side >= 7 && fill < 0.7) ticked.set(block, box);
    else if (side <= 12 && block.block.marker === undefined) bulleted.add(block);
  }
  return { bulleted, ticked };
}

/**
 * Which drawings are pictures; the others (rules, marks, grounds, frames) belong to the text, or
 * mean nothing away from it: the stroke of a pen in the margin.
 */
function sortShapes(
  shapes: readonly Shape[],
  solid: ReadonlySet<PlacedBlock>,
  blocks: readonly PlacedBlock[],
) {
  const figures: Edges[] = [];
  const marks: Edges[] = [];
  const [left, right] = [
    Math.min(...blocks.map(({ box }) => box.x0)),
    Math.max(...blocks.map(({ box }) => box.x1)),
  ];
  const within = (list: Iterable<PlacedBlock>, box: Edges) =>
    [...list].some((b) => covered(box, b.box) > 0.8);
  for (const { box, fill, varied } of shapes) {
    const mark = isMark(box);
    const panel = varied < 0.03 && (area(box) < 6000 || within(blocks, box));
    const frame = fill < 0.05 && within(solid, box);
    const beside = box.x1 < left || box.x0 > right;
    const stroke = beside && box.x1 - box.x0 < MARGIN.width && fill < MARGIN.fill;
    (mark || panel || frame || stroke ? marks : figures).push(box);
  }
  return { figures, marks };
}

/** The nearest solid text above or below that shares the box's stretch across the page. */
function columnOf(box: Edges, solid: Iterable<PlacedBlock>): Edges | undefined {
  let best: Edges | undefined;
  let least = Infinity;
  for (const b of solid) {
    if (overlapX(b.box, box) <= 0.5 * (box.x1 - box.x0)) continue;
    const gap = Math.max(0, -overlapY(b.box, box));
    if (gap < least) {
      least = gap;
      best = b.box;
    }
  }
  return best;
}

/** The two stand in different columns of text. */
function apart(a: Edges, b: Edges, solid: ReadonlySet<PlacedBlock>): boolean {
  if (overlapX(a, b) > 0) return false;
  const one = columnOf(a, solid);
  const other = columnOf(b, solid);
  return one !== undefined && other !== undefined && overlapX(one, other) <= 0;
}

/**
 * Lines that stand side by side in one column are a row, as in a table drawn without lines; so is
 * a short paragraph close beside a doubt. Both become doubts, until nothing changes.
 */
function findRows({ solid, short, doubt }: Sorted): void {
  const beside = (a: Edges, b: Edges) =>
    overlapX(a, b) <= 0 && overlapY(a, b) > 0.4 * Math.min(a.y1 - a.y0, b.y1 - b.y0);
  const toDoubt = (b: PlacedBlock) => {
    solid.delete(b);
    short.delete(b);
    doubt.add(b);
  };
  const isLine = (b: PlacedBlock) => b.block.lines.length === 1;
  for (let again = true; again; ) {
    again = false;
    for (const b of [...short, ...solid]) {
      const line = short.has(b) || isLine(b);
      if (!line && b.block.lines.length > 6) continue;
      const others = [...doubt, ...(line ? [...short, ...[...solid].filter(isLine)] : [])];
      const row = others.find((other) => {
        if (other === b || !beside(b.box, other.box)) return false;
        if (!line && -overlapX(b.box, other.box) > 2.5 * b.size) return false;
        if (apart(b.box, other.box, solid)) return false;
        const both = union(b.box, other.box);
        return ![...solid].some((s) => s !== b && s !== other && covered(both, s.box) > 0.1);
      });
      if (row === undefined) continue;
      toDoubt(b);
      if (!doubt.has(row)) toDoubt(row);
      again = true;
    }
  }
}

interface Growing {
  shows: 'figure' | 'table' | 'code';
  box: Edges;
  drawn: boolean;
  readonly holds: PlacedBlock[];
}

/** The pictures of a page as they gather what belongs to them. */
class Pictures {
  readonly list: Growing[] = [];

  constructor(
    private readonly text: Sorted,
    private readonly marks: Edges[],
    private readonly body: number,
    private readonly on: Edges,
  ) {}

  add(shows: Growing['shows'], box: Edges, block?: PlacedBlock): void {
    const holds = block === undefined ? [] : [block];
    this.list.push({ shows, box, drawn: block === undefined, holds });
  }

  /** Joins, then takes in what stands around, until nothing changes. */
  grow(): void {
    let again = true;
    while (again) {
      this.takeCovered();
      again = JOINS.some((gap) => this.join(gap)) || this.takeLabels() || this.takeMarks();
    }
  }

  /**
   * The box, with the pictures it runs into, takes letters off text that stands on its own:
   * running text, a real heading, a longer line.
   */
  private hits(alone: Edges): boolean {
    const { solid, short } = this.text;
    let box = alone;
    for (let next: Growing | undefined; ; box = union(box, next.box)) {
      next = this.list.find((p) => shared(box, p.box) > 0 && covered(box, p.box) < 0.999);
      if (next === undefined) break;
    }
    for (const b of solid) if (cuts(box, b)) return true;
    for (const b of short) {
      const firm =
        (b.block.kind === 'heading' && b.size >= 1.15 * this.body) || b.block.text.length >= 60;
      if (firm && cuts(box, b)) return true;
    }
    return false;
  }

  private takeCovered(): void {
    for (const picture of this.list) {
      for (const from of [this.text.short, this.text.solid]) {
        for (const b of from) {
          if (covered(picture.box, b.box) > 0.6) this.take(picture, b, from);
        }
      }
    }
  }

  private take(picture: Growing, b: PlacedBlock, from: Set<PlacedBlock>): void {
    from.delete(b);
    picture.box = union(picture.box, b.box);
    picture.holds.push(b);
  }

  private join(across: number): boolean {
    let joined = false;
    for (const [i, a] of this.list.entries()) {
      for (let j = i + 1; j < this.list.length; j++) {
        const b = this.list[j];
        if (b === undefined) break;
        if (shared(a.box, b.box) === 0) {
          if (-overlapY(a.box, b.box) > across || apart(a.box, b.box, this.text.solid)) continue;
          if (this.hits(union(a.box, b.box))) continue;
        }
        const kinds = [a.shows, b.shows];
        a.shows = kinds.includes('figure') ? 'figure' : kinds.includes('table') ? 'table' : 'code';
        a.box = union(a.box, b.box);
        a.drawn ||= b.drawn;
        a.holds.push(...b.holds);
        this.list.splice(j, 1);
        joined = true;
        j = i;
      }
    }
    return joined;
  }

  /** Short lines at a picture's edge are its labels: an axis, a legend, a column's head. */
  private takeLabels(): boolean {
    const { short } = this.text;
    let taken = false;
    for (const picture of this.list) {
      for (const b of short) {
        const { text, kind } = b.block;
        if (text.length >= 60 || (kind === 'heading' && b.size >= 1.15 * this.body)) continue;
        const reach = b.size < 0.95 * this.body || text.length < 12 ? LABEL_REACH : 2;
        if (shared(grown(picture.box, reach), b.box) === 0) continue;
        if (shared(picture.box, b.box) === 0 && this.hits(union(picture.box, b.box))) continue;
        this.take(picture, b, short);
        taken = true;
      }
    }
    return taken;
  }

  private isItsRule(box: Edges, mark: Edges): boolean {
    const along = overlapX(box, mark) / (box.x1 - box.x0);
    return mark.y1 - mark.y0 < 8 && along > 0.6 && mark.x0 > box.x0 - 12 && mark.x1 < box.x1 + 12;
  }

  /** A table's lines, the grounds and frames behind what is in the picture. */
  private takeMarks(): boolean {
    let taken = false;
    for (const picture of this.list) {
      for (const mark of [...this.marks]) {
        const reach = this.isItsRule(picture.box, mark) ? RULE_REACH : 8;
        if (shared(grown(picture.box, reach), mark) === 0) continue;
        const far = gapTo(picture.box, mark);
        if (this.list.some(({ box }) => gapTo(box, mark) < far)) continue;
        const both = union(picture.box, mark);
        const inside = covered(picture.box, mark) >= 0.99;
        if (!inside) {
          if (this.hits(both) || apart(picture.box, mark, this.text.solid)) continue;
          if (area(both) > 0.95 * area(this.on)) continue;
          picture.box = both;
          taken = true;
        }
        this.marks.splice(this.marks.indexOf(mark), 1);
      }
    }
    return taken;
  }
}

/** The whole line is bold, as a heading set at the size of the text is. */
export const isBoldLine = (b: PlacedBlock): boolean =>
  b.block.lines.length === 1 && isBold(b.block);
