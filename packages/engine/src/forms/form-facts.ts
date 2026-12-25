/**
 * The form of a document as its field tree says it, read with pdf-lib (PF-47).
 *
 * PDFium lists fields too, but only with a form-fill environment, and loading a page into one
 * rewrites the appearance of its fields: a file was changed by looking at it. It also leaves out
 * what filling needs: the tab order, the size and side of the words, a /MaxLen a parent carries
 * and the export side of /Opt.
 */
import {
  decodePDFRawStream,
  type PDFContext,
  PDFArray,
  PDFBool,
  PDFDict,
  type PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFRawStream,
  PDFString,
} from '@cantoo/pdf-lib';
import type { Rect, Rotation } from '@pdf-editor/document-model';

import { pageFaceFor } from '../fonts/page-faces';
import { apart } from './field-layout';
import type { FormFacts, FormField, FormFieldKind, FormFieldLook, FormFieldWidget } from '../types';

const name = (key: string) => PDFName.of(key);
const OFF = name('Off');

/** Annotation flags that keep a widget off the page (Invisible, Hidden, NoView). */
const NOT_SHOWN = 1 | 2 | 32;

/** Field flags, /Ff (ISO 32000-2 tables 227, 229, 231 and 233). */
const FF = {
  readOnly: 1,
  required: 2,
  multiline: 1 << 12,
  password: 1 << 13,
  radio: 1 << 15,
  push: 1 << 16,
  combo: 1 << 17,
  edit: 1 << 18,
  multiSelect: 1 << 21,
  comb: 1 << 24,
  unison: 1 << 25,
} as const;

/** Every widget and field dictionary behind one full name. */
export interface FieldDicts {
  readonly field: FormField;
  /** Where /T stands and /V belongs; two when a file has the name twice. */
  readonly fields: readonly PDFDict[];
  /** In the order of `field.widgets`. */
  readonly widgets: readonly PDFDict[];
}

function text(value: PDFObject | undefined): string | undefined {
  if (value instanceof PDFString || value instanceof PDFHexString) return value.decodeText();
  if (value instanceof PDFRawStream) {
    return PDFHexString.fromBytes(decodePDFRawStream(value).decode()).decodeText();
  }
  return value instanceof PDFName ? value.decodeText() : undefined;
}

function number(value: PDFObject | undefined): number | undefined {
  return value instanceof PDFNumber ? value.asNumber() : undefined;
}

/** What a key should hold, and nothing where the file has something else: one broken box is no
 * reason to lose the form. */
function dictOf(context: PDFContext, value: PDFObject | undefined): PDFDict | undefined {
  const found = context.lookup(value);
  return found instanceof PDFDict ? found : undefined;
}

function arrayOf(context: PDFContext, value: PDFObject | undefined): PDFArray | undefined {
  const found = context.lookup(value);
  return found instanceof PDFArray ? found : undefined;
}

/** Whether `widget` has a picture of its own. */
export function isPictured(context: PDFContext, widget: PDFDict): boolean {
  const ap = dictOf(context, widget.get(name('AP')));
  return context.lookup(ap?.get(name('N'))) !== undefined;
}

/** `dict` and its parents, itself first. */
function lineage(context: PDFContext, dict: PDFDict): PDFDict[] {
  const out: PDFDict[] = [];
  for (
    let at: PDFDict | undefined = dict;
    at && !out.includes(at);
    at = dictOf(context, at.get(name('Parent')))
  ) {
    out.push(at);
  }
  return out;
}

/** The first of `dicts` with `key`. */
function inherited(context: PDFContext, dicts: readonly PDFDict[], key: string) {
  for (const dict of dicts) {
    const value = context.lookup(dict.get(name(key)));
    if (value !== undefined) return value;
  }
  return undefined;
}

const hex = (parts: readonly number[]) =>
  `#${parts
    .map((part) =>
      Math.round(Math.min(Math.max(part, 0), 1) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** A colour of one, three or four parts (grey, RGB, CMYK); undefined for none. */
function colorOf(parts: readonly number[]): string | undefined {
  if (parts.length === 1) return hex([parts[0], parts[0], parts[0]] as number[]);
  if (parts.length === 3) return hex(parts);
  if (parts.length !== 4) return undefined;
  const [c, m, y, k] = parts as [number, number, number, number];
  return hex([(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]);
}

function numbers(context: PDFContext, value: PDFObject | undefined): number[] {
  const array = arrayOf(context, value);
  return (array?.asArray() ?? []).flatMap((item) => number(context.lookup(item)) ?? []);
}

/** What the usual names in /DA stand for when /DR leaves them out. */
const USUAL: Readonly<Record<string, string>> = {
  HeBo: 'Helvetica-Bold',
  TiRo: 'Times-Roman',
  TiBo: 'Times-Bold',
  TiIt: 'Times-Italic',
  TiBI: 'Times-BoldItalic',
  Cour: 'Courier',
  CoBo: 'Courier-Bold',
};

function faceOf(context: PDFContext, form: PDFDict | undefined, key: string) {
  const resources = dictOf(context, form?.get(name('DR')));
  const fonts = dictOf(context, resources?.get(name('Font')));
  let font = dictOf(context, fonts?.get(name(key)));
  const base = text(context.lookup(font?.get(name('BaseFont')))) ?? USUAL[key] ?? key;
  const inner = arrayOf(context, font?.get(name('DescendantFonts')));
  if (inner) font = dictOf(context, inner.get(0));
  const descriptor = dictOf(context, font?.get(name('FontDescriptor')));
  const flags = number(context.lookup(descriptor?.get(name('Flags')))) ?? 0;
  return pageFaceFor({
    name: base,
    weight: (flags & (1 << 18)) !== 0 || /bold|black|heavy|demi|-bd/i.test(base) ? 700 : 400,
    italic: (flags & (1 << 6)) !== 0 || /italic|oblique/i.test(base),
    pitchFamily: (flags & 1) | ((flags & 2) !== 0 ? 16 : 0),
  });
}

function lookOf(
  context: PDFContext,
  widget: PDFDict,
  dicts: readonly PDFDict[],
  form: PDFDict | undefined,
): FormFieldLook {
  const all = form ? [...dicts, form] : dicts;
  const da = text(inherited(context, all, 'DA')) ?? '';
  const font = [...da.matchAll(/\/(\S+)\s+(-?[\d.]+)\s+Tf/g)].at(-1);
  const paint = [...da.matchAll(/((?:-?[\d.]+\s+)+)(?:g|rg|k)\b/g)].at(-1);
  const q = number(inherited(context, all, 'Q'));
  const mk = dictOf(context, widget.get(name('MK')));
  const bs = dictOf(context, widget.get(name('BS')));
  const border = colorOf(numbers(context, mk?.get(name('BC'))));
  const background = colorOf(numbers(context, mk?.get(name('BG'))));
  const width =
    number(context.lookup(bs?.get(name('W')))) ??
    numbers(context, widget.get(name('Border')))[2] ??
    1;
  const turn = (((number(context.lookup(mk?.get(name('R')))) ?? 0) % 360) + 360) % 360;
  return {
    face: faceOf(context, form, font?.[1] ?? 'Helv'),
    size: Math.abs(Number(font?.[2] ?? 0)) || 0,
    color: colorOf((paint?.[1] ?? '').trim().split(/\s+/).map(Number)) ?? '#000000',
    align: q === 1 || q === 2 ? q : 0,
    turn: (turn % 90 === 0 ? turn : 0) as Rotation,
    borderWidth: width,
    borderStyle: text(context.lookup(bs?.get(name('S')))) ?? 'S',
    ...(border === undefined ? {} : { border }),
    ...(background === undefined ? {} : { background }),
  };
}

function kindOf(type: string | undefined, flags: number): FormFieldKind {
  switch (type) {
    case 'Tx':
      return 'text';
    case 'Ch':
      return (flags & FF.combo) !== 0 ? 'combobox' : 'listbox';
    case 'Sig':
      return 'signature';
    case 'Btn':
      if ((flags & FF.push) !== 0) return 'button';
      return (flags & FF.radio) !== 0 ? 'radio' : 'checkbox';
    default:
      return 'unknown';
  }
}

/** The name of a button's appearance when it is on. */
function onState(context: PDFContext, widget: PDFDict): string | undefined {
  const ap = dictOf(context, widget.get(name('AP')));
  for (const key of ['N', 'D']) {
    const states = context.lookup(ap?.get(name(key)));
    if (!(states instanceof PDFDict)) continue;
    const on = states.keys().find((state) => state !== OFF);
    if (on) return on.decodeText();
  }
  return undefined;
}

/** /Opt as [export, label] pairs. */
function optionsOf(context: PDFContext, value: PDFObject | undefined): [string, string][] {
  if (!(value instanceof PDFArray)) return [];
  return value.asArray().map((item) => {
    const entry = context.lookup(item);
    if (!(entry instanceof PDFArray)) return [text(entry) ?? '', text(entry) ?? ''];
    const exported = text(context.lookup(entry.get(0))) ?? '';
    return [exported, text(context.lookup(entry.get(1))) ?? exported];
  });
}

interface Found {
  readonly dict: PDFDict;
  readonly dicts: readonly PDFDict[];
  readonly pageIndex: number;
  readonly ordinal: number;
  readonly rect: Rect;
}

/** The place of each widget of a page in its tab order. */
function tabOrder(page: PDFDict, found: readonly Found[]): Map<Found, number> {
  const tabs = text(page.get(name('Tabs')));
  const middle = (f: Found) => f.rect.y + f.rect.height / 2;
  const order = [...found];
  // By rows or by columns; two boxes share one when the middle of the later lies in the first.
  if (tabs === 'R' || tabs === 'C') {
    const rows = tabs === 'R';
    order.sort((a, b) => (rows ? middle(b) - middle(a) : a.rect.x - b.rect.x));
    const lines: Found[][] = [];
    for (const f of order) {
      const line = lines.at(-1);
      const first = line?.[0];
      const same =
        first &&
        (rows
          ? middle(f) > first.rect.y
          : f.rect.x + f.rect.width / 2 < first.rect.x + first.rect.width);
      if (line && same) line.push(f);
      else lines.push([f]);
    }
    order.splice(
      0,
      order.length,
      ...lines.flatMap((line) =>
        line.sort((a, b) => (rows ? a.rect.x - b.rect.x : middle(b) - middle(a))),
      ),
    );
  }
  return new Map(order.map((f, i) => [f, i]));
}

/** The fields of `doc` with their dictionaries, in page order and then /Annots order. */
export function formOf(doc: PDFDocument): {
  readonly fields: readonly FieldDicts[];
  readonly needAppearances: boolean;
  readonly form: PDFDict | undefined;
} {
  const { context, catalog } = doc;
  const form = dictOf(context, catalog.get(name('AcroForm')));
  const groups = new Map<string, Found[]>();
  const tabs = new Map<Found, number>();
  doc.getPages().forEach((page, pageIndex) => {
    const annots = arrayOf(context, page.node.get(name('Annots')));
    const here: Found[] = [];
    for (const item of annots?.asArray() ?? []) {
      const dict = context.lookup(item);
      if (!(dict instanceof PDFDict) || dict.get(name('Subtype')) !== name('Widget')) continue;
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = numbers(context, dict.get(name('Rect')));
      const rect = {
        x: Math.min(x0, x1),
        y: Math.min(y0, y1),
        width: Math.abs(x1 - x0),
        height: Math.abs(y1 - y0),
      };
      const dicts = lineage(context, dict);
      const found = { dict, dicts, pageIndex, ordinal: here.length, rect };
      here.push(found);
      const full = dicts
        .flatMap((d) => text(context.lookup(d.get(name('T')))) ?? [])
        .reverse()
        .join('.');
      const group = groups.get(full);
      if (group) group.push(found);
      else groups.set(full, [found]);
    }
    for (const [found, tab] of tabOrder(page.node, here)) tabs.set(found, tab);
  });
  return {
    form,
    needAppearances: context.lookup(form?.get(name('NeedAppearances'))) === PDFBool.True,
    fields: [...groups].map(([full, found]) => ({
      field: describe(context, form, full, found, tabs),
      fields: [
        ...new Set(found.map((f) => f.dicts.find((d) => d.get(name('T')) !== undefined) ?? f.dict)),
      ],
      widgets: found.map((f) => f.dict),
    })),
  };
}

function describe(
  context: PDFContext,
  form: PDFDict | undefined,
  full: string,
  found: readonly Found[],
  tabs: ReadonlyMap<Found, number>,
): FormField {
  const { dicts } = found[0] as Found;
  const flags = number(inherited(context, dicts, 'Ff')) ?? 0;
  const has = (bit: number) => (flags & bit) !== 0;
  const kind = kindOf(text(inherited(context, dicts, 'FT')), flags);
  const button = kind === 'checkbox' || kind === 'radio';
  const options = optionsOf(context, inherited(context, dicts, 'Opt'));
  const labels = apart(options.map(([, label]) => label));
  const stored = inherited(context, dicts, 'V');

  const isOn: boolean[] = [];
  let widgets = found.map((f): FormFieldWidget => {
    const state = button ? onState(context, f.dict) : undefined;
    // With /Opt the state names are places in it (ISO 32000-2 12.7.5.2.4).
    const exported =
      state !== undefined && /^\d+$/.test(state) ? options[Number(state)]?.[0] : undefined;
    const exportValue = exported === undefined || exported === '' ? state : exported;
    const shown = f.dict.get(name('AS')) ?? stored;
    isOn.push(state !== undefined && text(context.lookup(shown)) === state);
    const hidden =
      ((number(context.lookup(f.dict.get(name('F')))) ?? 0) & NOT_SHOWN) !== 0 ||
      f.rect.width === 0 ||
      f.rect.height === 0;
    return {
      pageIndex: f.pageIndex,
      rect: f.rect,
      ordinal: f.ordinal,
      tab: tabs.get(f) ?? f.ordinal,
      ...(exportValue === undefined ? {} : { exportValue }),
      ...(state === undefined ? {} : { state }),
      ...(hidden ? { hidden: true } : {}),
      look: lookOf(context, f.dict, f.dicts, form),
    };
  });

  // Of radio buttons that stand for one thing one is on, unless the file says all of them. The
  // same state is the same button, on a copied page too.
  if (kind === 'radio' && !has(FF.unison)) {
    const states = [...new Set(widgets.flatMap((w) => w.state ?? []))];
    const exported = (state: string) => widgets.find((w) => w.state === state)?.exportValue ?? '';
    const own = apart(states.map(exported));
    widgets = widgets.map((w) =>
      w.state === undefined ? w : { ...w, exportValue: own[states.indexOf(w.state)] as string },
    );
  }
  const exports = [...new Set(widgets.flatMap((w) => w.exportValue ?? []))];
  let value: FormField['value'];
  if (button) {
    const on = widgets[isOn.indexOf(true)]?.exportValue;
    value = kind === 'radio' ? on : exports.length > 1 ? (on ?? false) : on !== undefined;
  } else if (kind === 'combobox' || kind === 'listbox') {
    const wanted =
      stored instanceof PDFArray
        ? stored.asArray().map((item) => text(context.lookup(item)))
        : [text(stored)];
    const chosen = wanted.flatMap((w) =>
      w === undefined ? [] : [labels[options.findIndex(([e]) => e === w)] ?? w],
    );
    value = has(FF.multiSelect) && kind === 'listbox' ? chosen : chosen[0];
  } else if (kind === 'text') {
    value = text(stored) ?? '';
  }

  const first = widgets[0] as FormFieldWidget;
  const maxLength = kind === 'text' ? number(inherited(context, dicts, 'MaxLen')) : undefined;
  const tooltip = text(inherited(context, dicts, 'TU'));
  const choice = kind === 'combobox' || kind === 'listbox';
  return {
    name: full,
    kind,
    pageIndex: first.pageIndex,
    rect: first.rect,
    ...(value === undefined ? {} : { value }),
    ...(kind === 'radio' ? { options: exports } : choice ? { options: labels } : {}),
    ...(button
      ? { exportValues: exports }
      : choice
        ? { exportValues: options.map(([exported]) => exported) }
        : {}),
    readOnly: has(FF.readOnly),
    required: has(FF.required),
    ...(tooltip ? { tooltip } : {}),
    ...(kind === 'text' && has(FF.multiline) ? { multiline: true } : {}),
    ...(kind === 'text' && has(FF.password) ? { password: true } : {}),
    ...(kind === 'text' && has(FF.comb) ? { comb: true } : {}),
    ...(maxLength !== undefined && maxLength > 0 ? { maxLength: Math.round(maxLength) } : {}),
    ...(kind === 'listbox' && has(FF.multiSelect) ? { multiSelect: true } : {}),
    ...(kind === 'combobox' && has(FF.edit) ? { editable: true } : {}),
    widgets,
  };
}

/** The form of `doc` as data: what `SourceInspection.form` carries. */
export function readForm(doc: PDFDocument): FormFacts {
  const { fields, needAppearances } = formOf(doc);
  const undrawn = fields.filter(
    ({ field, widgets }) =>
      isWorded(field) &&
      field.widgets?.some((w, i) => !w.hidden && !isPictured(doc.context, widgets[i] as PDFDict)),
  );
  return {
    fields: fields.map((f) => f.field),
    needAppearances,
    undrawn: undrawn.map((f) => f.field.name),
  };
}

/** Whether there are words of `field` to draw. */
export const isWorded = ({ kind, value, options = [] }: FormField) =>
  kind === 'listbox'
    ? options.length > 0
    : (kind === 'text' || kind === 'combobox') && typeof value === 'string' && value !== '';

/**
 * Whether PDFium, drawing for a file that leaves it to the reader, would leave something out: it
 * writes Latin-1 only, and cuts at /MaxLen.
 */
export function isMisdrawn({ fields, needAppearances, undrawn }: FormFacts): boolean {
  const bare = new Set(undrawn);
  return fields.some((field) => {
    if (!isWorded(field) || field.password || !(needAppearances || bare.has(field.name)))
      return false;
    const drawn = field.kind === 'listbox' ? (field.options ?? []).join('') : String(field.value);
    return /[^\0-\xff]/.test(drawn) || Array.from(drawn).length > (field.maxLength ?? Infinity);
  });
}
