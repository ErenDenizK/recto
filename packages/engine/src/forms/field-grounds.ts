/**
 * Fields that lie under a mark, in a file that is written (DSN-170). MuPDF, PDFium and pdf.js draw
 * a form's fields after every other annotation, whatever the order in /Annots, so the ground of a
 * field (the colour behind its words, and its border) hid a signature put on it, and only Poppler
 * showed it. No order puts that right: here the ground leaves the field for the page, where it is
 * drawn in the same place, and the field keeps its words.
 *
 * - The ground is read from the field's own picture, so it looks as it did: what is painted
 *   outside the `/Tx` part of a text or choice field, before the first letter or image where there
 *   is no such part, and what every state of a button paints alike. An image, letters or another
 *   form outside that part end the ground: what follows them lies over them.
 * - /BG and /BC go from /MK, or a reader that draws the field again would lay its ground over the
 *   mark. The field stays a field, with its value.
 * - Only a field with a mark over it is changed. Its page keeps the ground when the mark goes, so
 *   it is there once, whoever opens the file next.
 *
 * What stays: the words of a field are over a mark in those readers, for only the field can hold
 * them. Where anything is in doubt the field stays as the file has it: a picture that cannot be
 * read, a button without a picture for "off", a list that does not say where its words are, a
 * signature, a field that stands in two places, a page whose content does not close what it opens.
 * None of it stops a save.
 */
import {
  beginMarkedContent,
  concatTransformationMatrix,
  decodePDFRawStream,
  drawObject,
  endMarkedContent,
  PDFArray,
  type PDFContext,
  PDFDict,
  type PDFDocument,
  PDFFlateStream,
  PDFName,
  PDFNull,
  PDFNumber,
  type PDFObject,
  type PDFPage,
  PDFRawStream,
  type PDFRef,
  PDFStream,
  popGraphicsState,
  pushGraphicsState,
} from '@cantoo/pdf-lib';
import type { Rect } from '@pdf-editor/document-model';

import { tokenize } from '../compress/content-scan';
import { intersects, rectOf } from '../redaction/pdf-util';
import type { FormField, FormFieldWidget } from '../types';
import { boxOps } from './field-appearance';
import { formOf } from './form-facts';

const name = (key: string) => PDFName.of(key);

/** A dictionary, and nothing where a broken file has something else. */
function dictOf(context: PDFContext, value: PDFObject | undefined): PDFDict | undefined {
  const found = context.lookup(value);
  return found instanceof PDFDict ? found : undefined;
}

/** Annotation flags that keep one off the page (Invisible, Hidden, NoView). */
const NOT_SHOWN = 1 | 2 | 32;
/** Annotations that are no marks. */
const NO_MARK = new Set<PDFObject | undefined>(['Widget', 'Link', 'Popup'].map(name));

/** Operators that paint an area or a line (`sh` its clip). */
const AREA = new Set(['f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's', 'sh']);
/** Letters, images and forms. */
const OTHER = new Set(['Tj', 'TJ', "'", '"', 'Do', 'BI']);
/** What a page's content may leave open, and what closes it. */
const CLOSES: Readonly<Record<string, string>> = { Q: 'q', ET: 'BT', EMC: 'BMC' };

/** One painting operator of a content stream. */
interface Paint {
  /** Where its operands begin, and the byte after it. */
  readonly from: number;
  readonly end: number;
  readonly area: boolean;
  /** Its place among `Picture.ops`. */
  readonly op: number;
  /** In the part of the words, `/Tx BMC … EMC`. */
  readonly words: boolean;
  /** What a `Do` draws. */
  readonly draws?: string;
}

interface Picture {
  readonly dict: PDFDict;
  readonly data: Uint8Array;
  /** Every operator with its operands; several `q` in a row are one, for they save one state. */
  readonly ops: readonly string[];
  readonly paints: readonly Paint[];
  readonly parted: boolean;
}

/** A picture in two: what goes to the page, and what the field keeps. */
interface Parts {
  readonly ground: PDFRef;
  readonly rest: PDFObject;
}

const LATIN = new TextDecoder('latin1');

function readOps(data: Uint8Array): Pick<Picture, 'ops' | 'paints' | 'parted'> {
  const ops: string[] = [];
  const paints: Paint[] = [];
  const parts: boolean[] = [];
  let parted = false;
  let operand = '';
  let from = 0;
  for (const token of tokenize(data)) {
    if (token.kind !== 'op') {
      if (token.kind === 'name') operand = token.value;
      continue;
    }
    const { value: op, end } = token;
    const text = LATIN.decode(data.subarray(from, end)).trim();
    if (text !== 'q' || ops.at(-1) !== 'q') ops.push(text);
    if (op === 'BMC' || op === 'BDC') {
      parts.push(operand === 'Tx');
      parted ||= operand === 'Tx';
    } else if (op === 'EMC') parts.pop();
    else if (AREA.has(op) || OTHER.has(op)) {
      paints.push({
        from,
        end,
        area: AREA.has(op),
        op: ops.length - 1,
        words: parts.includes(true),
        ...(op === 'Do' ? { draws: operand } : {}),
      });
    }
    from = end;
  }
  return { ops, paints, parted };
}

function bytesOf(value: PDFObject | undefined): Uint8Array | undefined {
  if (value instanceof PDFRawStream) return decodePDFRawStream(value).decode();
  return value instanceof PDFFlateStream ? value.getUnencodedContents() : undefined;
}

function pictureOf(value: PDFObject | undefined): Picture | undefined {
  const data = bytesOf(value);
  return data && { dict: (value as PDFStream).dict, data, ...readOps(data) };
}

/** `data` without `gone`: an area leaves its path unpainted, which still clips. */
function without(data: Uint8Array, gone: readonly Paint[]): Uint8Array {
  const out: Uint8Array[] = [];
  let at = 0;
  for (const { from, end, area } of gone) {
    out.push(data.subarray(at, from), new TextEncoder().encode(area ? ' n ' : ' '));
    at = end;
  }
  out.push(data.subarray(at));
  const whole = new Uint8Array(out.reduce((sum, part) => sum + part.length, 0));
  let to = 0;
  for (const part of out) {
    whole.set(part, to);
    to += part.length;
  }
  return whole;
}

const ENCODING = new Set(['Length', 'Filter', 'DecodeParms', 'StructParent', 'StructParents']);

/** The form of `picture` with other content, and other forms to draw. */
function formLike(
  context: PDFContext,
  { dict }: Picture,
  data: Uint8Array,
  draws?: { readonly key: string; readonly ref: PDFObject },
): PDFRef {
  const entries = dict.entries().filter(([key]) => !ENCODING.has(key.decodeText()));
  const form = context.flateStream(
    data,
    Object.fromEntries(entries.map(([key, value]) => [key.decodeText(), value])),
  );
  if (draws) {
    const resources = form.dict.lookup(name('Resources'), PDFDict).clone(context);
    const forms = resources.lookup(name('XObject'), PDFDict).clone(context);
    forms.set(name(draws.key), draws.ref);
    resources.set(name('XObject'), forms);
    form.dict.set(name('Resources'), resources);
  }
  return context.register(form);
}

/** The one picture of a field; undefined when it paints no ground. `list`: it has rows. */
function partPicture(
  context: PDFContext,
  value: PDFObject | undefined,
  list: boolean,
  depth = 0,
): Parts | undefined {
  const picture = pictureOf(value);
  if (!picture) return undefined;
  const { data, paints, parted } = picture;
  const other = paints.findIndex((paint) => !paint.area && !paint.words);
  const ground = paints.filter(
    (paint, i) => paint.area && !paint.words && (other < 0 || i < other),
  );
  if (ground.length > 0) {
    // One of its areas may be the colour of the chosen row.
    if (list && !parted) return undefined;
    const rest = paints.filter((paint) => !ground.includes(paint));
    return {
      ground: formLike(context, picture, without(data, rest)),
      rest: formLike(context, picture, without(data, ground)),
    };
  }
  // A picture that only draws another: ours, taken in and given back by PDFium.
  const key = paints.length === 1 ? paints[0]?.draws : undefined;
  if (key === undefined || depth > 3) return undefined;
  const forms = context.lookup(
    dictOf(context, picture.dict.get(name('Resources')))?.get(name('XObject')),
  );
  const inner =
    forms instanceof PDFDict
      ? partPicture(context, context.lookup(forms.get(name(key))), list, depth + 1)
      : undefined;
  return (
    inner && {
      ground: formLike(context, picture, data, { key, ref: inner.ground }),
      rest: formLike(context, picture, data, { key, ref: inner.rest }),
    }
  );
}

/** The pictures of a button, one for each state: its ground is what all of them paint first. */
function partStates(context: PDFContext, states: PDFDict): Parts | undefined {
  const pictures = states.entries().map(([key, v]) => [key, pictureOf(context.lookup(v))] as const);
  const off = pictures.find(([key]) => key === name('Off'))?.[1];
  if (!off) return undefined;
  const same = (picture: Picture, key: string) =>
    String(context.lookup(picture.dict.get(name(key)))) ===
    String(context.lookup(off.dict.get(name(key))));
  let alike = off.paints.findIndex((paint) => !paint.area);
  if (alike < 0) alike = off.paints.length;
  for (const [, picture] of pictures) {
    if (!picture || !same(picture, 'BBox') || !same(picture, 'Matrix')) return undefined;
    if (openIn([picture.data]) === undefined) return undefined;
    // An area is alike when all that is said before it is: its colour, width, place and clip.
    // A name may stand for another thing in other resources.
    const named = !same(picture, 'Resources');
    const other = off.ops.findIndex(
      (op, i) => op !== picture.ops[i] || (named && op.includes('/')),
    );
    const differs = off.paints.findIndex(
      ({ op }, i) => (other >= 0 && op >= other) || picture.paints[i]?.op !== op,
    );
    if (differs >= 0) alike = Math.min(alike, differs);
  }
  if (alike === 0) return undefined;
  const rest = states.clone(context);
  for (const [key, picture] of pictures) {
    if (!picture) return undefined;
    const kept = without(picture.data, picture.paints.slice(0, alike));
    rest.set(key, formLike(context, picture, kept));
  }
  return { ground: formLike(context, off, without(off.data, off.paints.slice(alike))), rest };
}

/** The `cm` that maps a picture (its /BBox through its /Matrix) onto the widget's /Rect. */
export function appearanceTransform(
  rect: readonly number[],
  bbox: readonly number[],
  matrix: readonly number[] = [1, 0, 0, 1, 0, 0],
): [number, number, number, number, number, number] | undefined {
  const [x0, y0, x1, y1] = bbox as [number, number, number, number];
  const [a, b, c, d, e, f] = matrix as [number, number, number, number, number, number];
  const corners = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ].map(([x, y]) => [
    a * (x as number) + c * (y as number) + e,
    b * (x as number) + d * (y as number) + f,
  ]);
  const xs = corners.map((p) => p[0] as number);
  const ys = corners.map((p) => p[1] as number);
  const bx0 = Math.min(...xs);
  const by0 = Math.min(...ys);
  const bw = Math.max(...xs) - bx0;
  const bh = Math.max(...ys) - by0;
  const [r0, s0, r1, s1] = rect as [number, number, number, number];
  const rx = Math.min(r0, r1);
  const ry = Math.min(s0, s1);
  const rw = Math.abs(r1 - r0);
  const rh = Math.abs(s1 - s0);
  if (bw <= 0 || bh <= 0 || rw <= 0 || rh <= 0) return undefined;
  const sx = rw / bw;
  const sy = rh / bh;
  return [sx, 0, 0, sy, rx - sx * bx0, ry - sy * by0];
}

function numbers(context: PDFContext, value: PDFObject | undefined): number[] {
  const array = context.lookup(value);
  if (!(array instanceof PDFArray)) return [];
  return array.asArray().flatMap((item) => {
    const n = context.lookup(item);
    return n instanceof PDFNumber ? n.asNumber() : [];
  });
}

/** The ground of a field on its way to the page. */
interface Ground {
  readonly form: PDFRef;
  readonly cm: NonNullable<ReturnType<typeof appearanceTransform>>;
  /** Takes it from the field. */
  readonly leave: () => void;
}

function groundOf(
  context: PDFContext,
  field: FormField,
  widget: FormFieldWidget,
  dict: PDFDict,
): Ground | undefined {
  const ap = dictOf(context, dict.get(name('AP')));
  const normal = context.lookup(ap?.get(name('N')));
  const look = dictOf(context, dict.get(name('MK')))?.clone(context);
  const { rect } = widget;
  let parts: (Pick<Parts, 'ground'> & Partial<Parts>) | undefined;
  if (normal === undefined) {
    // Drawn by the reader, from /MK: in a colour we cannot tell, it stays the reader's.
    const { background, border } = widget.look ?? {};
    const told = (key: string, colour?: string) =>
      colour !== undefined || numbers(context, look?.get(name(key))).length === 0;
    if (!told('BG', background) || !told('BC', border)) return undefined;
    const ops = boxOps(field, widget);
    const box = { BBox: [0, 0, rect.width, rect.height] };
    if (ops.length > 0) parts = { ground: context.register(context.formXObject(ops, box)) };
  } else if (normal instanceof PDFDict) parts = partStates(context, normal);
  else parts = partPicture(context, normal, field.kind === 'listbox');
  if (!parts) return undefined;

  const drawn = context.lookup(parts.ground, PDFStream).dict;
  const matrix = numbers(context, drawn.get(name('Matrix')));
  const bbox = numbers(context, drawn.get(name('BBox')));
  const cm =
    bbox.length === 4
      ? appearanceTransform(
          [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
          bbox,
          matrix.length === 6 ? matrix : undefined,
        )
      : undefined;
  if (!cm) return undefined;
  // Copies: a file may share them between fields.
  const pictures = parts.rest && ap?.clone(context);
  if (parts.rest) pictures?.set(name('N'), parts.rest);
  look?.delete(name('BG'));
  look?.delete(name('BC'));
  return {
    form: parts.ground,
    cm,
    leave: () => {
      if (pictures) dict.set(name('AP'), pictures);
      if (look) dict.set(name('MK'), look);
    },
  };
}

/** How many `q` the content leaves open; undefined when anything else in it is not closed. */
function openIn(streams: readonly Uint8Array[]): number | undefined {
  const open: Record<string, number> = { q: 0, BT: 0, BMC: 0 };
  for (const stream of streams) {
    for (const token of tokenize(stream)) {
      if (token.kind !== 'op') continue;
      const op = token.value === 'BDC' ? 'BMC' : token.value;
      const closes = CLOSES[op];
      if (closes !== undefined) open[closes] = (open[closes] ?? 0) - 1;
      else if (open[op] !== undefined) open[op] += 1;
      if (closes !== undefined && (open[closes] ?? 0) < 0) return undefined;
    }
  }
  return open.BT === 0 && open.BMC === 0 ? open.q : undefined;
}

const absent = (value: PDFObject | undefined) => value === undefined || value === PDFNull;

/** What `dict` or its parents hold for `key`. */
function inherited(context: PDFContext, dict: PDFDict, key: string): PDFObject | undefined {
  const seen = new Set<PDFDict>();
  for (let at: PDFDict | undefined = dict; at && !seen.has(at); ) {
    const found = context.lookup(at.get(name(key)));
    if (!absent(found)) return found;
    seen.add(at);
    at = dictOf(context, at.get(name('Parent')));
  }
  return undefined;
}

/**
 * Lays `grounds` at the end of the page's content, or changes nothing. The page's /Contents and
 * /Resources become its own: another page may use the same ones.
 */
function layOn(context: PDFContext, node: PDFDict, grounds: readonly Ground[]): void {
  const own = node.get(name('Contents'));
  const found = context.lookup(own);
  const streams = (found instanceof PDFArray ? found.asArray() : own ? [own] : []).filter(
    (item) => !absent(context.lookup(item)),
  );
  const bytes = streams.flatMap((item) => bytesOf(context.lookup(item)) ?? []);
  const open = bytes.length === streams.length ? openIn(bytes) : undefined;
  const copy = (value: PDFObject | undefined) => {
    if (absent(value)) return context.obj({});
    return value instanceof PDFDict ? value.clone(context) : undefined;
  };
  const resources = copy(inherited(context, node, 'Resources'));
  const forms = resources && copy(context.lookup(resources.get(name('XObject'))));
  if (open === undefined || !resources || !forms) return;

  const ops = Array.from({ length: open + 1 }, popGraphicsState);
  for (const { form, cm } of grounds) {
    const key = forms.uniqueKey('FieldGround');
    forms.set(key, form);
    ops.push(
      beginMarkedContent('Artifact'),
      pushGraphicsState(),
      concatTransformationMatrix(...cm),
      drawObject(key),
      popGraphicsState(),
      endMarkedContent(),
    );
  }
  resources.set(name('XObject'), forms);
  const contents = context.obj([
    context.getPushGraphicsStateContentStream(),
    ...streams,
    context.register(context.contentStream(ops)),
  ]);
  node.set(name('Contents'), contents);
  node.set(name('Resources'), resources);
  for (const { leave } of grounds) leave();
}

function annotsOf(page: PDFPage): PDFObject[] {
  const annots = page.doc.context.lookup(page.node.get(name('Annots')));
  return annots instanceof PDFArray ? annots.asArray() : [];
}

/** Where the marks of a page are. */
function marksOf(page: PDFPage): Rect[] {
  const { context } = page.doc;
  return annotsOf(page).flatMap((item) => {
    const dict = context.lookup(item);
    if (!(dict instanceof PDFDict) || NO_MARK.has(context.lookup(dict.get(name('Subtype'))))) {
      return [];
    }
    const flags = context.lookup(dict.get(name('F')));
    if (flags instanceof PDFNumber && (flags.asNumber() & NOT_SHOWN) !== 0) return [];
    return rectOf(context, dict.get(name('Rect'))) ?? [];
  });
}

/** What `make` makes; nothing where the file is too broken for it. */
function attempt<T>(make: () => T): T | undefined {
  try {
    return make();
  } catch (error) {
    console.warn('A field under a mark stays as it is', error);
    return undefined;
  }
}

/** Lays the ground of every field under a mark on its page. Never throws. */
export function layGrounds(doc: PDFDocument): void {
  const { catalog, context } = doc;
  if (!catalog.has(name('AcroForm'))) return;
  attempt(() => {
    const pages = doc.getPages();
    const marks = pages.map(marksOf);
    if (marks.every((here) => here.length === 0)) return;
    const places = pages.flatMap((page) => annotsOf(page).map((item) => context.lookup(item)));
    const once = new Set<PDFObject | undefined>();
    const again = new Set(places.filter((place) => once.size === once.add(place).size));
    const grounds = new Map<number, Ground[]>();
    for (const { field, widgets, fields } of formOf(doc).fields) {
      if (field.kind === 'signature' && fields.some((dict) => dict.has(name('V')))) continue;
      field.widgets?.forEach((widget, i) => {
        const { pageIndex } = widget;
        const dict = widgets[i];
        // One a layer may switch off keeps what goes with it.
        if (!dict || widget.hidden || dict.has(name('OC'))) return;
        if (!marks[pageIndex]?.some((mark) => intersects(mark, widget.rect))) return;
        // On another page too, it would lose there what only this one gets.
        if (again.has(dict)) return;
        const ground = attempt(() => groundOf(context, field, widget, dict));
        if (ground) grounds.set(pageIndex, [...(grounds.get(pageIndex) ?? []), ground]);
      });
    }
    for (const [index, here] of grounds) {
      const node = pages[index]?.node;
      if (node) attempt(() => layOn(context, node, here));
    }
  });
}
