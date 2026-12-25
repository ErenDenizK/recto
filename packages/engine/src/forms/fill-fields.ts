/**
 * Writes values into the fields of a document (pdf-lib, PF-47): /V, the state of each button
 * and the appearance of each text and choice field. It is the last word on what is filled:
 * the open document in PDFium only shows it.
 *
 * Fields nobody filled keep the appearance the file has, except where the file leaves drawing
 * to the reader (/NeedAppearances): those are drawn here once, and the flag goes, or a reader
 * would draw over the filled ones in a font without their letters. What cannot be drawn here
 * keeps the picture it has; where it has none, the reader is still asked to draw, if it was.
 */
import type { Font } from '@cantoo/fontkit';
import type { PDFDict } from '@cantoo/pdf-lib';
import {
  PDFBool,
  type PDFDocument,
  type PDFFont,
  PDFHexString,
  PDFName,
  type PDFObject,
} from '@cantoo/pdf-lib';

import { missingCharacters } from '../annotations/free-text-appearance';
import { loadPageFace, type PageFace } from '../fonts/page-faces';
import { EngineError, type FormField } from '../types';
import { fieldAppearance } from './field-appearance';
import { fieldText, plain } from './field-layout';
import { type FieldDicts, formOf, isPictured, isWorded } from './form-facts';

/** Values by full name, as `FormField.value` has them. */
export type FieldValues = ReadonlyMap<string, FormField['value']>;

const name = (key: string) => PDFName.of(key);

const isOff = (value: FormField['value']) => value === undefined || value === false || value === '';

/**
 * `value` as `field` holds it: the state of a button by its export value, a choice its options
 * have, text within /MaxLen. Throws for what the field cannot hold.
 */
export function valueFor(field: FormField, value: FormField['value']): FormField['value'] {
  const refuse = (what: string) =>
    new EngineError('unsupported', `Form field ${field.name} ${what}`);
  if (field.readOnly) throw refuse('is read-only');
  const list = typeof value === 'object' ? value : typeof value === 'string' ? [value] : [];
  const unknown = (known: readonly string[] | undefined) => list.find((v) => !known?.includes(v));
  switch (field.kind) {
    case 'text':
      return fieldText(field, list.join(''));
    case 'checkbox': {
      const several = (field.exportValues?.length ?? 0) > 1;
      if (isOff(value) || value === 'Off') return false;
      const wanted = value === true ? field.exportValues?.[0] : list[0];
      if (wanted === undefined || !field.exportValues?.includes(wanted)) {
        throw refuse(`has no state ${wanted ?? 'on'}`);
      }
      return several ? wanted : true;
    }
    case 'radio':
      if (isOff(value)) return undefined;
      if (unknown(field.exportValues) !== undefined || list.length === 0) {
        throw refuse(`has no option ${String(value)}`);
      }
      return list[0];
    case 'combobox':
      if (isOff(value)) return '';
      if (unknown(field.options) === undefined) return list[0];
      if (!field.editable) throw refuse(`has no option ${unknown(field.options)}`);
      return plain(list[0] as string);
    case 'listbox': {
      const wanted = list.filter((v) => v !== '');
      const missing = wanted.find((v) => !field.options?.includes(v));
      if (missing !== undefined) throw refuse(`has no option ${missing}`);
      if (field.multiSelect) return field.options?.filter((o) => wanted.includes(o)) ?? [];
      if (wanted.length > 1) throw refuse('allows one selection');
      return wanted[0];
    }
    default:
      throw refuse(`cannot be filled (${field.kind})`);
  }
}

/** `field` holding `value`. */
export function withValue({ value: _, ...field }: FormField, value: FormField['value']): FormField {
  return value === undefined ? field : { ...field, value };
}

/** The state each widget of a button is in when the field is `value`; `Off` for the others. */
export function buttonStates(field: FormField): string[] {
  const { value, widgets = [] } = field;
  return widgets.map((widget) =>
    widget.state !== undefined &&
    (value === true || (typeof value === 'string' && widget.exportValue === value))
      ? widget.state
      : 'Off',
  );
}

/** Whether `field` holds `value` as it is. */
export const holds = (field: FormField, value: FormField['value']) =>
  JSON.stringify(field.value ?? '') === JSON.stringify(value ?? '');

/** The letters of what is drawn of `field` that its face does not have. */
export function lacking(font: Font, field: FormField): string[] {
  if (field.password) return [];
  const drawn = field.kind === 'listbox' ? field.options?.join('') : field.value;
  return missingCharacters(font, plain(typeof drawn === 'string' ? drawn : ''));
}

/** Whether its words are drawn here. */
export const isDrawn = (field: FormField) =>
  field.kind === 'text' || field.kind === 'combobox' || field.kind === 'listbox';

function writeValue(doc: PDFDocument, { field, fields, widgets }: FieldDicts): void {
  const { context } = doc;
  const store = (value: PDFObject | undefined, chosen?: PDFObject) => {
    for (const dict of fields) {
      if (value === undefined) dict.delete(name('V'));
      else dict.set(name('V'), value);
      // The rich text and the places of an earlier choice are no longer true.
      dict.delete(name('RV'));
      if (chosen === undefined) dict.delete(name('I'));
      else dict.set(name('I'), chosen);
    }
    for (const widget of widgets) if (!fields.includes(widget)) widget.delete(name('V'));
  };
  if (field.kind === 'checkbox' || field.kind === 'radio') {
    const states = buttonStates(field);
    widgets.forEach((widget, i) => widget.set(name('AS'), name(states[i] as string)));
    store(name(states.find((state) => state !== 'Off') ?? 'Off'));
    return;
  }
  const value = (typeof field.value === 'object' ? field.value : [field.value]).filter(
    (v): v is string => typeof v === 'string' && v !== '',
  );
  if (field.kind === 'text') {
    store(PDFHexString.fromText(value[0] ?? ''));
    return;
  }
  const places = value.map((v) => field.options?.indexOf(v) ?? -1);
  const exported = value.map((v, i) =>
    PDFHexString.fromText(field.exportValues?.[places[i] as number] ?? v),
  );
  store(
    exported.length > 1 ? context.obj(exported) : exported[0],
    places.length > 0 && !places.includes(-1) ? context.obj(places) : undefined,
  );
}

/** The file of `face`; throws when it cannot be had. */
export function faceBytes(face: PageFace): Uint8Array {
  const bytes = loadPageFace(face);
  if (!bytes) throw new EngineError('internal', `The font ${face} could not be loaded`);
  return bytes;
}

/** Whether a box is on, with no picture to say so. */
function isTicked(doc: PDFDocument, { field, fields }: FieldDicts, widget: PDFDict): boolean {
  if (field.kind !== 'checkbox' && field.kind !== 'radio') return false;
  const state = doc.context.lookup(widget.get(name('AS')) ?? fields[0]?.get(name('V')));
  return state !== undefined && state !== name('Off');
}

export interface Undrawn {
  /** Fields the file came without a picture of (`FormFacts`). */
  readonly undrawn?: readonly string[];
  /** Whether a reader is asked to draw what cannot be drawn here: only where the file did. */
  readonly ask?: boolean;
}

/**
 * Fills `values` into `doc`. Resolves to the fields whose value has no picture, for no face here
 * has its letters: what PDFium drew of them goes, or a reader would show that.
 */
export async function fillFields(
  doc: PDFDocument,
  values: FieldValues,
  { undrawn = [], ask = false }: Undrawn = {},
): Promise<readonly string[]> {
  const left = new Set<string>();
  const { fields, form, needAppearances } = formOf(doc);
  const { default: fontkit } = await import('@cantoo/fontkit');
  doc.registerFontkit(fontkit);
  const fonts = new Map<PageFace, { readonly own: Font; readonly font: PDFFont }>();
  const fontOf = async (face: PageFace) => {
    const known = fonts.get(face);
    if (known) return known;
    const bytes = faceBytes(face);
    const font = await doc.embedFont(bytes, { subset: true });
    const made = { own: fontkit.create(bytes) as Font, font };
    fonts.set(face, made);
    return made;
  };
  for (const found of fields) {
    const filled = values.has(found.field.name);
    // PDFium has given it a picture by now, without the letters its own font lacks.
    const bare = undrawn.includes(found.field.name);
    if (!filled && !needAppearances && !bare) continue;
    const field = filled ? withValue(found.field, values.get(found.field.name)) : found.field;
    if (filled) writeValue(doc, { ...found, field });
    for (const [i, widget] of (field.widgets ?? []).entries()) {
      const dict = found.widgets[i] as PDFDict;
      if (isDrawn(field)) {
        const { own, font } = await fontOf(widget.look?.face ?? 'Arimo-Regular');
        if (filled || lacking(own, field).length === 0) {
          const picture = fieldAppearance(doc, field, widget, font);
          dict.set(name('AP'), doc.context.obj({ N: picture }));
          continue;
        }
      }
      if (widget.hidden || (!bare && isPictured(doc.context, dict))) continue;
      if (!isWorded(field) && !isTicked(doc, found, dict)) continue;
      dict.delete(name('AP'));
      left.add(field.name);
    }
  }
  const asked = ask && left.size > 0;
  form?.set(name('NeedAppearances'), asked ? PDFBool.True : PDFBool.False);
  return [...left];
}
