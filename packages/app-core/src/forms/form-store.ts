/**
 * The fields of the open files (PF-47), read from the engine and read again after each change of
 * their pages: a fill, its undo, a replay. The values live in the engine and in the history; this
 * is what a page shows its fields from, and it goes with the file.
 *
 * An edit names one page, and a field may stand on several: the others are drawn again here.
 */
import type { PageId, SourceId, VirtualDocument } from '@pdf-editor/document-model';
import type { FormField, FormFieldWidget } from '@pdf-editor/engine';
import { createStore } from 'zustand/vanilla';

import { engineContext, isAnnotationEdit, onPagesChanged } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import { intersects } from '../engine/clipped-repaint';
import { seenBox } from '../viewer/page-frame';
import { workspaceStore } from '../workspace';

export interface FormState {
  readonly sources: Readonly<Record<SourceId, readonly FormField[]>>;
}

export const formStore = createStore<FormState>()(() => ({ sources: {} }));

/** The newest reading of each source: an older one that comes back later is dropped. */
const readings = new Map<SourceId, number>();
/** The newest reading of each source while it is under way. */
const underWay = new Map<SourceId, Promise<void>>();

let watching = false;

const valueKey = (field: FormField | undefined) => JSON.stringify(field?.value ?? null);
export const sameValue = (a: FormField['value'], b: FormField['value']) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Whether a person can fill `field` here, on one widget: shown, open, and one of the four kinds. */
export function isFillable(field: FormField, widget: FormFieldWidget): boolean {
  if (field.readOnly || widget.hidden) return false;
  switch (field.kind) {
    case 'text':
    case 'combobox':
    case 'listbox':
      return true;
    case 'checkbox':
    case 'radio':
      // A box without a picture for "on" cannot show that it is.
      return widget.state !== undefined;
    default:
      return false;
  }
}

/** Reads the fields of `source` when they are not here yet (a file without a form has none). */
export function ensureForm(source: SourceId): void {
  if (formStore.getState().sources[source] !== undefined || readings.has(source)) return;
  if (!workspaceStore.getState().workspace.sources[source]?.flags.hasAcroForm) return;
  read(source, new Set());
}

function read(source: SourceId, drawn: ReadonlySet<number>): void {
  const reading = readForm(source, drawn).finally(() => {
    if (underWay.get(source) === reading) underWay.delete(source);
  });
  underWay.set(source, reading);
}

/**
 * Resolves once the store holds the fields of `source` as its last change left them. Of two changes
 * one after the other the first is only read with the second, so it can be a while.
 */
export async function formRead(source: SourceId): Promise<void> {
  for (let reading = underWay.get(source); reading; reading = underWay.get(source)) await reading;
}

/** Reads the fields; pages in `drawn` are drawn again already. */
async function readForm(source: SourceId, drawn: ReadonlySet<number>): Promise<void> {
  const reading = (readings.get(source) ?? 0) + 1;
  readings.set(source, reading);
  const service = getEngineService();
  if (!watching) {
    watching = true;
    service.onSourceClosed(forget);
    service.onSourceParked(forget);
  }
  let fields: readonly FormField[];
  try {
    // It may be opening again: a document just extracted, or not looked at for a while.
    await service.ensureOpen(source);
    fields = await (await engineContext()).editor.listFormFields(source);
  } catch (error) {
    // Asked again by the next page that shows it.
    if (readings.get(source) === reading) readings.delete(source);
    console.warn('Reading the form failed', error);
    return;
  }
  if (readings.get(source) !== reading) return;
  const before = formStore.getState().sources[source];
  formStore.setState((s) => ({ sources: { ...s.sources, [source]: fields } }));
  if (before === undefined) return;
  const old = new Map(before.map((field) => [field.name, field]));
  const pages = new Set<number>();
  for (const field of fields) {
    if (valueKey(old.get(field.name)) === valueKey(field)) continue;
    for (const { pageIndex, rect } of field.widgets ?? []) {
      if (drawn.has(pageIndex)) continue;
      service.noteClippedChange(source, pageIndex, rect);
      pages.add(pageIndex);
    }
  }
  for (const page of pages) service.invalidatePage(source, page);
}

/** One widget as a page of the document shows it: a page shown twice shows its fields twice. */
export interface FieldStop {
  readonly source: SourceId;
  readonly field: FormField;
  /** Its place in `field.widgets`. */
  readonly widget: number;
  readonly pageId: PageId;
}

/** The fields a person can fill on one page, in its tab order; none that a crop hides (PF-59). */
export function pageStops(
  sources: FormState['sources'],
  page: VirtualDocument['pages'][number],
): FieldStop[] {
  if (page.ref.kind !== 'source') return [];
  const { source, index } = page.ref;
  const seen = seenBox(page);
  const stops: (FieldStop & { readonly tab: number })[] = [];
  for (const field of sources[source] ?? []) {
    field.widgets?.forEach((w, widget) => {
      if (w.pageIndex !== index || !isFillable(field, w)) return;
      if (seen !== undefined && !intersects(w.rect, seen)) return;
      stops.push({ source, field, widget, pageId: page.id, tab: w.tab ?? 0 });
    });
  }
  return stops.sort((a, b) => a.tab - b.tab);
}

/** The stop after (1) or before (-1) `from` in the document; undefined past either end. */
export function nextStop(
  doc: VirtualDocument,
  from: Pick<FieldStop, 'field' | 'widget' | 'pageId'>,
  direction: 1 | -1,
): FieldStop | undefined {
  const { sources } = formStore.getState();
  const stops = doc.pages.flatMap((page) => pageStops(sources, page));
  const at = stops.findIndex(
    (s) => s.pageId === from.pageId && s.field.name === from.field.name && s.widget === from.widget,
  );
  return at < 0 ? undefined : stops[at + direction];
}

function forget(source: SourceId): void {
  readings.delete(source);
  formStore.setState((s) => {
    if (s.sources[source] === undefined) return s;
    const { [source]: _gone, ...sources } = s.sources;
    return { sources };
  });
}

/** Tests: no file was read yet. */
export function resetForms(): void {
  readings.clear();
  formStore.setState({ sources: {} });
}

onPagesChanged((pages, edits) => {
  const { sources } = formStore.getState();
  // A mark on a page changes no field.
  if (edits.every(isAnnotationEdit)) return;
  for (const source of new Set(pages.map((p) => p.source))) {
    if (sources[source] === undefined && !readings.has(source)) continue;
    read(source, new Set(pages.filter((p) => p.source === source).map((p) => p.pageIndex)));
  }
});
