/**
 * Fields that lie under a mark, in a file that is written (DSN-170). MuPDF, PDFium and pdf.js draw
 * a form's fields after every other annotation, whatever the order in /Annots, so the ground of a
 * field (the colour behind its words, and its border) hid a signature put on it, and only Poppler
 * showed it. No order puts that right: here the ground leaves the field for the page, where it is
 * drawn in the same place, and the field keeps its words.
 *
 * - The ground is read from the field's own picture, so it looks as it did: what is painted
 *   outside the `/Tx` part of a text or choice field, before the first letter or image where there
 *   is no such part, and what every state of a button paints alike.
 * - /BG and /BC go from /MK, or a reader that draws the field again would lay its ground over the
 *   mark. The field stays a field, with its value.
 * - Only a field with a mark over it is changed. Its page keeps the ground when the mark goes, so
 *   it is there once, whoever opens the file next.
 *
 * What stays: the words of a field are over a mark in those readers, for only the field can hold
 * them. One whose picture cannot be read, or a button without a picture for "off", is left as it is.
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

/** Operators that build a path, and those that paint an area or a line (`sh` its clip). */
const PATH = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're', 'W', 'W*']);
const AREA = new Set(['f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's', 'sh']);
/** Letters, images and forms. */
const OTHER = new Set(['Tj', 'TJ', "'", '"', 'Do', 'BI']);
const COLOR = new Set(['g', 'rg', 'k', 'sc', 'scn', 'G', 'RG', 'K', 'SC', 'SCN']);

/** One painting operator of a content stream. */
interface Paint {
  /** Where its operands begin, and the byte after it. */
  readonly from: number;
  readonly end: number;
  readonly area: boolean;
  /** An area with its path and colours, to know it again in another picture. */
  readonly key: string;
  /** In the part of the words, `/Tx BMC … EMC`. */
  readonly words: boolean;
  /** What a `Do` draws. */
  readonly draws?: string;
}

interface Picture {
  readonly dict: PDFDict;
  readonly data: Uint8Array;
  readonly paints: readonly Paint[];
  readonly parted: boolean;
}

/** A picture in two: what goes to the page, and what the field keeps. */
interface Parts {
  readonly ground: PDFRef;
  readonly rest: PDFObject;
}

function paintsOf(data: Uint8Array): Pick<Picture, 'paints' | 'parted'> {
  const text = (from: number, to: number) => String.fromCharCode(...data.subarray(from, to));
  const paints: Paint[] = [];
  const parts: boolean[] = [];
  const colors = { fill: '', stroke: '' };
  let parted = false;
  let operand = '';
  let from = 0;
  let path = 0;
  for (const token of tokenize(data)) {
    if (token.kind !== 'op') {
      if (token.kind === 'name') operand = token.value;
      continue;
    }
    const { value: op, end } = token;
    if (op === 'BMC' || op === 'BDC') {
      parts.push(operand === 'Tx');
      parted ||= operand === 'Tx';
    } else if (op === 'EMC') parts.pop();
    else if (COLOR.has(op)) {
      colors[op === op.toUpperCase() ? 'stroke' : 'fill'] = text(from, end).trim();
    } else if (AREA.has(op) || OTHER.has(op)) {
      const area = AREA.has(op);
      paints.push({
        from,
        end,
        area,
        key: area ? [colors.fill, colors.stroke, text(path, end).trim()].join(' ') : '',
        words: parts.includes(true),
        ...(op === 'Do' ? { draws: operand } : {}),
      });
    }
    from = end;
    if (!PATH.has(op)) path = end;
  }
  return { paints, parted };
}

function pictureOf(value: PDFObject | undefined): Picture | undefined {
  if (!(value instanceof PDFStream)) return undefined;
  try {
    const data =
      value instanceof PDFRawStream
        ? decodePDFRawStream(value).decode()
        : value instanceof PDFFlateStream
          ? value.getUnencodedContents()
          : undefined;
    return data && { dict: value.dict, data, ...paintsOf(data) };
  } catch {
    return undefined;
  }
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

/** The one picture of a field; undefined when it paints no ground. */
function partPicture(
  context: PDFContext,
  value: PDFObject | undefined,
  depth = 0,
): Parts | undefined {
  const picture = pictureOf(value);
  if (!picture) return undefined;
  const { data, paints, parted } = picture;
  const other = paints.findIndex((paint) => !paint.area);
  const ground = paints.filter(
    (paint, i) => paint.area && !paint.words && (parted || other < 0 || i < other),
  );
  if (ground.length > 0) {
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
      ? partPicture(context, context.lookup(forms.get(name(key))), depth + 1)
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
  const rest = states.clone(context);
  let alike = off.paints.findIndex((paint) => !paint.area);
  if (alike < 0) alike = off.paints.length;
  for (const [, picture] of pictures) {
    if (!picture) return undefined;
    while (off.paints.slice(0, alike).some((p, i) => p.key !== picture.paints[i]?.key)) alike -= 1;
  }
  if (alike === 0) return undefined;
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

/** Lays the ground of one widget on its page. */
function lay(page: PDFPage, field: FormField, widget: FormFieldWidget, dict: PDFDict): void {
  const { context } = page.doc;
  const ap = dictOf(context, dict.get(name('AP')));
  const normal = context.lookup(ap?.get(name('N')));
  const { rect } = widget;
  let parts: (Pick<Parts, 'ground'> & Partial<Parts>) | undefined;
  if (normal === undefined) {
    // Drawn by the reader, from /MK.
    const ops = boxOps(field, widget);
    const box = { BBox: [0, 0, rect.width, rect.height] };
    if (ops.length > 0) parts = { ground: context.register(context.formXObject(ops, box)) };
  } else if (normal instanceof PDFDict) parts = partStates(context, normal);
  else parts = partPicture(context, normal);
  if (!parts) return;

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
  if (!cm) return;
  page.pushOperators(
    beginMarkedContent('Artifact'),
    pushGraphicsState(),
    concatTransformationMatrix(...cm),
    drawObject(page.node.newXObject('FieldGround', parts.ground)),
    popGraphicsState(),
    endMarkedContent(),
  );
  // Copies: a file may share them between fields.
  if (ap && parts.rest) {
    const pictures = ap.clone(context);
    pictures.set(name('N'), parts.rest);
    dict.set(name('AP'), pictures);
  }
  const look = dictOf(context, dict.get(name('MK')))?.clone(context);
  if (!look) return;
  look.delete(name('BG'));
  look.delete(name('BC'));
  dict.set(name('MK'), look);
}

/** Where the marks of a page are. */
function marksOf(page: PDFPage): Rect[] {
  const { context } = page.doc;
  const annots = context.lookup(page.node.get(name('Annots')));
  if (!(annots instanceof PDFArray)) return [];
  return annots.asArray().flatMap((item) => {
    const dict = context.lookup(item);
    if (!(dict instanceof PDFDict) || NO_MARK.has(context.lookup(dict.get(name('Subtype'))))) {
      return [];
    }
    const flags = context.lookup(dict.get(name('F')));
    if (flags instanceof PDFNumber && (flags.asNumber() & NOT_SHOWN) !== 0) return [];
    return rectOf(context, dict.get(name('Rect'))) ?? [];
  });
}

/** Lays the ground of every field under a mark on its page. */
export function layGrounds(doc: PDFDocument): void {
  if (!doc.catalog.has(name('AcroForm'))) return;
  const pages = doc.getPages();
  const marks = pages.map(marksOf);
  if (marks.every((here) => here.length === 0)) return;
  for (const { field, widgets } of formOf(doc).fields) {
    field.widgets?.forEach((widget, i) => {
      const [page, dict] = [pages[widget.pageIndex], widgets[i]];
      // One a layer may switch off keeps what goes with it.
      if (!page || !dict || widget.hidden || dict.has(name('OC'))) return;
      if (!marks[widget.pageIndex]?.some((mark) => intersects(mark, widget.rect))) return;
      lay(page, field, widget, dict);
    });
  }
}
