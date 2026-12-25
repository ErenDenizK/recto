/**
 * Where a signature belongs on a page: a field of its form that is for one (the phone alone,
 * DSN-172), else what its text says, the word that asks for one and the run of underscores or dots
 * at it. The phone brings a signature there (DSN-156) and so does the keyboard (DSN-158). The
 * engine keeps the text of the page being read, so this costs little. A line that is only drawn,
 * with no word at it, is not found; the signature then comes to the middle of what is seen.
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import { type Box, type PageFrame, userRectToCss } from '@pdf-editor/app-core/viewer';
import { type SourceId, workspaceStore } from '@pdf-editor/app-core/workspace';

/** A run of text on the page as shown, points, y down; `glyphs` are its letters' edges. */
export interface Run {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly glyphs?: readonly { readonly left: number; readonly right: number }[];
}

/** A field of the page's form that a signature could stand in: its box on the page as shown, points. */
export interface Field extends Box {
  /** It is there for a signature, by its kind or its name. */
  readonly signs: boolean;
  /** Something is in it already. */
  readonly filled: boolean;
}

/** A place to sign: a signature stands on `y`, from `left` to `right`. */
export interface Line {
  readonly left: number;
  readonly right: number;
  readonly y: number;
  /** A word there asks for a signature. */
  readonly asked: boolean;
  /** The form has a field for it there: surer than any word. */
  readonly field?: true;
}

const RULE = /_{5,}|\.{12,}|…{4,}/g;
/** The words that ask for one, with little beside them: not a sentence about signing. The
 * capital İ has no small letter `i` stands for in a pattern. */
const WORD =
  /(?:^|[\s(/])(?:[iıİ]mza(?:s[ıi])?|signature|signed|sign here|unterschrift)(?=$|[\s:()/_.…])/iu;
const FEW = 40;
/** What else a field may be named after with one of those words in it. */
const NOT_SIGNED = /date|tarih|datum|name/iu;
/** Room for a signature where only a word asks for one, points. */
const ROOM_W = 150;
const ROOM_H = 34;
/** A rule shorter than this is for a date. */
const SHORT = 50;
/** Nearer than this on one row, two runs are one text. */
const JOINED = 7;

const right = (run: Run) => run.left + run.width;
const foot = (run: Run) => run.top + run.height;
const sameRow = (a: Run, b: Run) =>
  Math.abs(a.top + a.height / 2 - b.top - b.height / 2) < Math.max(a.height, b.height) / 2;

/** Whether a field's name or tooltip asks for a signature: `hirer_signature`, `Signature1`. */
export function namesSignature(said: string): boolean {
  const words = said.replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ').replace(/[^\p{L}]+/gu, ' ');
  return (
    words.length <= FEW &&
    !NOT_SIGNED.test(words) &&
    (WORD.test(words) || /^\s*sign\s*$/iu.test(words))
  );
}

/** The run that says what `field` is for: the nearest one before it, over it or under it. */
function labelOf(field: Box, runs: readonly Run[]): Run | undefined {
  const bottom = field.top + field.height;
  const near = runs
    .map((run) => {
      const beside = field.left - right(run);
      const aligned = run.left < field.left + field.width && right(run) > field.left;
      const away = aligned
        ? Math.max(field.top - foot(run), run.top - bottom)
        : beside >= 0 && beside < ROOM_W / 3 && run.top < bottom && foot(run) > field.top
          ? beside
          : ROOM_H;
      return { run, away };
    })
    .filter(({ away }) => away < ROOM_H)
    .sort((a, b) => a.away - b.away);
  return near[0]?.run;
}

/** Every place to sign the runs and the form's fields of a page show. */
export function signLines(all: readonly Run[], fields: readonly Field[] = []): Line[] {
  const runs = all.filter((run) => run.text.trim() !== '');
  const words = (run: Run) => run.text.replace(RULE, ' ').trim();
  const labels = runs.filter((run) => {
    const text = words(run);
    if (text.length > FEW || !WORD.test(text)) return false;
    // A word of a sentence has its neighbours on the row.
    return !runs.some(
      (other) =>
        other !== run &&
        words(other) !== '' &&
        sameRow(other, run) &&
        other.left - right(run) < JOINED &&
        run.left - right(other) < JOINED,
    );
  });

  const lines: Line[] = [];
  const answered = new Set<Run>();
  for (const field of fields) {
    if (field.width < SHORT) continue;
    const label = labelOf(field, runs);
    const asks = label !== undefined && labels.includes(label);
    if (asks) answered.add(label);
    if ((!asks && !field.signs) || field.filled) continue;
    const { left, width, top, height } = field;
    lines.push({ left, right: left + width, y: top + height, asked: true, field: true });
  }
  for (const run of runs) {
    for (const found of run.text.matchAll(RULE)) {
      const from = found.index;
      const to = from + found[0].length;
      const part = (at: number) => run.left + (run.width * at) / Math.max(1, run.text.length);
      const start = run.glyphs?.[from]?.left ?? part(from);
      const end = run.glyphs?.[to - 1]?.right ?? part(to);
      if (end - start < SHORT) continue;
      const y = foot(run);
      const label = labels.find(
        (word) =>
          (word === run && WORD.test(run.text.slice(0, from))) ||
          (sameRow(word, run) && word.left < start && start - right(word) < ROOM_W / 3) ||
          (word.left < end &&
            right(word) > start &&
            word.top - y < ROOM_H &&
            y - foot(word) < ROOM_H * 1.6),
      );
      if (label !== undefined) answered.add(label);
      // A line that asks for a name or a date.
      const before =
        run.text.slice(0, from).trim() ||
        (runs.find(
          (other) =>
            other !== run &&
            sameRow(other, run) &&
            right(other) <= start + 1 &&
            start - right(other) < ROOM_W / 3,
        )?.text ??
          '');
      if (label === undefined && /:\s*$/.test(before)) continue;
      lines.push({ left: start, right: end, y, asked: label !== undefined });
    }
  }
  for (const word of labels) {
    if (answered.has(word)) continue;
    const at = (left: number, y: number): Line => ({ left, right: left + ROOM_W, y, asked: true });
    const beside = at(right(word) + 6, foot(word));
    const over = at(word.left, word.top - 2);
    const under = at(word.left, foot(word) + ROOM_H + 2);
    const order = /:\s*$/.test(word.text) ? [beside, under, over] : [over, under, beside];
    const free = order.find((line) => !runs.some((run) => run !== word && covers(line, run)));
    if (free !== undefined) lines.push(free);
  }
  return lines;
}

/** Whether `run` stands where a signature on `line` would. */
const covers = (line: Line, run: Run): boolean =>
  run.left < line.right &&
  right(run) > line.left &&
  run.top < line.y &&
  foot(run) > line.y - ROOM_H;

/** How plainly the page asks for a signature on `line`. */
const sure = (line: Line): number => Number(line.asked) + Number(line.field ?? false);

/**
 * The line nearest to a point of the page, no further than `within`: a field's before the others,
 * then one that is asked for before one that is not. Undefined when there is none.
 */
export function nearestLine(
  lines: readonly Line[],
  at: { readonly x: number; readonly y: number },
  within: number,
): Line | undefined {
  const near = lines
    .map((line) => {
      const aside = Math.max(0, line.left - at.x, at.x - line.right);
      return { line, away: Math.abs(line.y - at.y) + aside * 0.25 };
    })
    .filter(({ away }) => away < within)
    .sort((a, b) => sure(b.line) - sure(a.line) || a.away - b.away);
  return near[0]?.line;
}

/** A signature stands on its line as if written there: this much of it lies under, points. */
const SINK = 3;
/** Room between a signature and one it comes under. */
const APART = 16;

/** A line of a page shown at `page`, `k` px a point, in the px `page` is in. */
export const lineIn = (
  line: Line,
  page: { readonly left: number; readonly top: number },
  k: number,
): Line => ({
  ...line,
  left: page.left + line.left * k,
  right: page.left + line.right * k,
  y: page.top + line.y * k,
});

/**
 * The middle and the width of a signature that stands on `line`: `w` wide, or as wide as the line
 * is long when that is less, but never under `least`; `ratio` times as high. In px, `k` a point.
 */
export function standOn(line: Line, k: number, w: number, ratio: number, least: number) {
  const own = Math.max(least, Math.min(w, line.right - line.left));
  return { w: own, x: (line.left + line.right) / 2, y: line.y + SINK * k - (own * ratio) / 2 };
}

/**
 * How high the middle of a signature `w` by `h` comes to be that is brought to `at` with no line
 * to stand on: on another signature it is no better placed, so under that one.
 */
export function clearOf(
  signed: readonly Box[],
  at: { readonly x: number; readonly y: number },
  w: number,
  h: number,
): number {
  const over = signed.find(
    (one) =>
      Math.abs(one.left + one.width / 2 - at.x) < (one.width + w) / 2 &&
      Math.abs(one.top + one.height / 2 - at.y) < one.height / 2 + 8,
  );
  return over === undefined ? at.y : over.top + over.height + h / 2 + APART;
}

/** Whether a signature in `box` is the one `line` asks for: it is not the next one to sign. */
export const signs = (box: Box, line: Line): boolean =>
  box.left < line.right &&
  box.left + box.width > line.left &&
  box.top < line.y &&
  box.top + box.height > line.y - 12;

interface SourcePage {
  readonly source: SourceId;
  readonly index: number;
}

/** What `read` comes to, or undefined when it is not there within `patience` ms. */
const inTime = <T>(patience: number, read: Promise<T>): Promise<T | undefined> =>
  Promise.race([
    read,
    new Promise<undefined>((done) => {
      setTimeout(() => done(undefined), patience);
    }),
  ]);

/** A page's text, as `signLines` reads it: nothing when it is not there within `patience` ms. */
export async function runsOf(frame: PageFrame, page: SourcePage, patience: number): Promise<Run[]> {
  const text = await inTime(patience, getEngineService().getPageText(page.source, page.index));
  if (!text?.ok) return [];
  return text.value.map((run) => ({
    text: run.text,
    ...userRectToCss(frame, run.rect),
    glyphs: run.glyphs.map(({ rect }) => {
      const { left, width } = userRectToCss(frame, rect);
      return { left, right: left + width };
    }),
  }));
}

/** The fields of a page's form that `signLines` reads, waited for as its text is. */
export async function fieldsOf(
  frame: PageFrame,
  page: SourcePage,
  patience: number,
): Promise<Field[]> {
  if (!workspaceStore.getState().workspace.sources[page.source]?.flags.hasAcroForm) return [];
  const read = getEngineService()
    .editor()
    .then((editor) => editor.listFormFields(page.source))
    .catch(() => []);
  const fields = (await inTime(patience, read)) ?? [];
  return fields
    .filter(({ kind }) => kind === 'signature' || kind === 'text')
    .flatMap(({ kind, name, tooltip, value, signature, widgets = [] }) =>
      widgets
        .filter(({ pageIndex, hidden }) => pageIndex === page.index && !hidden)
        .map(({ rect }) => ({
          ...userRectToCss(frame, rect),
          // Of a full name its own part: its parents name the group it is in.
          signs:
            kind === 'signature' ||
            [name.slice(name.lastIndexOf('.') + 1), tooltip ?? ''].some(namesSignature),
          filled: signature !== undefined || (typeof value === 'string' && value.trim() !== ''),
        })),
    );
}
