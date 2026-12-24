/**
 * Writes values into the fields of a document (pdf-lib, PF-47): /V, the state of each button
 * and the appearance of each text and choice field. It is the last word on what is filled:
 * the open document in PDFium only shows it.
 *
 * Fields nobody filled keep the appearance the file has, except where the file leaves drawing
 * to the reader (/NeedAppearances): those are drawn here once, and the flag goes, or a reader
 * would draw over the filled ones in a font without their letters.
 */
import {
  PDFBool,
  type PDFDict,
  type PDFDocument,
  type PDFFont,
  PDFHexString,
  PDFName,
  type PDFObject,
} from '@cantoo/pdf-lib';

import { loadPageFace, type PageFace } from '../fonts/page-faces';
import { EngineError, type FormField } from '../types';
import { fieldAppearance } from './field-appearance';
import { fieldText } from './field-layout';
import { type FieldDicts, formOf } from './form-facts';

/** Values by full name, as `FormField.value` has them. */
export type FieldValues = ReadonlyMap<string, FormField['value']>;

const name = (key: string) => PDFName.of(key);

const isOff = (value: FormField['value']) =>
  value === undefined || value === false || value === 'Off' || value === '';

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
      if (isOff(value)) return false;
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
      if (!field.editable && unknown(field.options) !== undefined) {
        throw refuse(`has no option ${unknown(field.options)}`);
      }
      return list[0];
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

/** Fills `values` into `doc`. */
export async function fillFields(doc: PDFDocument, values: FieldValues): Promise<void> {
  const { fields, form, needAppearances } = formOf(doc);
  const { default: fontkit } = await import('@cantoo/fontkit');
  doc.registerFontkit(fontkit);
  const fonts = new Map<PageFace, PDFFont>();
  for (const found of fields) {
    const filled = values.has(found.field.name);
    if (!filled && !needAppearances) continue;
    const field = filled ? withValue(found.field, values.get(found.field.name)) : found.field;
    const now = { ...found, field };
    if (filled) writeValue(doc, now);
    if (!isDrawn(field)) continue;
    for (const [i, widget] of (field.widgets ?? []).entries()) {
      const face = widget.look?.face ?? 'Arimo-Regular';
      let font = fonts.get(face);
      if (!font) {
        font = await doc.embedFont(faceBytes(face), { subset: true });
        fonts.set(face, font);
      }
      const dict = found.widgets[i] as PDFDict;
      dict.set(name('AP'), doc.context.obj({ N: fieldAppearance(doc, field, widget, font) }));
    }
  }
  form?.set(name('NeedAppearances'), PDFBool.False);
}
