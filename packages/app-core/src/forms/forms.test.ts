/**
 * Filling a file's own form on the real engine (PF-47): one undo step for each field, kept over a
 * closed tab; the tab order over moved and deleted pages; two files with the same names.
 */
import {
  type DocumentId,
  getActiveDocument,
  type PageId,
  type SourceId,
} from '@pdf-editor/document-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetEditRunner, whenIdle } from '../annotations/edit-runner';
import { labels, model, resetCore } from '../annotations/test-page';
import { getEngineService } from '../engine';
import {
  deletePages,
  duplicatePagesInPlace,
  extractPages,
  insertPdfPages,
  movePagesTo,
} from '../pages';
import { defaultExportDependencies, prepareExport } from '../save/export';
import { bootSaveTestEngine } from '../save/test-engine';
import { withUnderWay } from '../session/under-way';
import { resetWorkspace } from '../workspace';
import { fixtureFile } from '../workspace/test-engine';
import { fillEdits, fillField, isFillStep } from './fill';
import { ensureForm, formRead, formStore, nextStop, pageStops, resetForms } from './form-store';

interface Opened {
  readonly source: SourceId;
  readonly doc: DocumentId;
  readonly pages: readonly PageId[];
}

async function openForm(): Promise<Opened> {
  await model().openFiles([await fixtureFile('forms-a.pdf')]);
  const doc = getActiveDocument(model().workspace);
  const first = doc?.pages[0]?.ref;
  if (!doc || first?.kind !== 'source') throw new Error('not opened');
  ensureForm(first.source);
  await vi.waitFor(() => expect(formStore.getState().sources[first.source]).toBeDefined());
  return { source: first.source, doc: doc.id, pages: doc.pages.map((page) => page.id) };
}

const document = () => {
  const doc = getActiveDocument(model().workspace);
  if (!doc) throw new Error('no document');
  return doc;
};
const stops = () =>
  document().pages.map((page) =>
    pageStops(formStore.getState().sources, page).map((stop) => stop.field.name),
  );
const value = ({ source }: Opened, name: string) =>
  formStore.getState().sources[source]?.find((field) => field.name === name)?.value;

/** The fields of the open document as a reader finds them in the saved file. */
async function saved(): Promise<Record<string, unknown>> {
  const result = await prepareExport(document().id, {}, defaultExportDependencies());
  if (!result.ok) throw new Error(result.error.message);
  const service = getEngineService();
  const opened = await service.open(new File([result.value.bytes], 'saved.pdf'));
  if (!opened.ok) throw new Error('not opened');
  const fields = await (await service.editor()).listFormFields(opened.value.id);
  await service.close(opened.value.id);
  return Object.fromEntries(fields.map((field) => [field.name, field.value]));
}

describe('filling a form', () => {
  beforeEach(() => {
    bootSaveTestEngine();
    resetCore();
    resetForms();
  });
  afterEach(async () => {
    await whenIdle();
    resetWorkspace();
    resetEditRunner();
    resetForms();
  });

  it('one undo step for each field, and undo gives the file its value back', async () => {
    const form = await openForm();
    const before = labels().length;
    expect(await fillField(form.source, 'name', 'Işık Öğüş')).toBe(true);
    expect(await fillField(form.source, 'name', 'Işık Öğüş')).toBe(false);
    expect(await fillField(form.source, 'agree', false)).toBe(true);
    expect(labels()).toHaveLength(before + 2);
    const { past, present } = model().history;
    expect(isFillStep(past.at(-1)?.workspace ?? present.workspace, present.workspace)).toBe(true);
    await vi.waitFor(() => expect(value(form, 'agree')).toBe(false));
    expect(value(form, 'name')).toBe('Işık Öğüş');
    model().undo();
    await vi.waitFor(() => expect(value(form, 'agree')).toBe(true));
    model().undo();
    await vi.waitFor(() => expect(value(form, 'name')).toBe('Alice Example'));
    model().redo();
    await vi.waitFor(() => expect(value(form, 'name')).toBe('Işık Öğüş'));
  });

  it('two fields filled one after the other are both read before the form counts as read', async () => {
    const form = await openForm();
    await Promise.all([
      fillField(form.source, 'agree', false),
      fillField(form.source, 'name', 'Ada'),
    ]);
    await formRead(form.source);
    expect([value(form, 'agree'), value(form, 'name')]).toEqual([false, 'Ada']);
  });

  it('a closed tab brought back has its fields filled, and a closed file is forgotten', async () => {
    const form = await openForm();
    await fillField(form.source, 'name', 'Kept');
    model().closeDocument(form.doc);
    await vi.waitFor(() => expect(formStore.getState().sources).toEqual({}));
    model().undo();
    await whenIdle();
    ensureForm(form.source);
    await vi.waitFor(() => expect(value(form, 'name')).toBe('Kept'));
  });

  it('what an open field holds goes with a page left at once', async () => {
    const form = await openForm();
    expect(fillEdits(form.source, 'name', 'Alice Example')).toEqual([]);
    expect(fillEdits(form.source, 'name', 'Ada')).toMatchObject([
      { kind: 'form.set-value', payload: { name: 'name', value: 'Ada' } },
    ]);
    const filling = fillField(form.source, 'name', 'Ada');
    const { workspace } = withUnderWay(model().history).present;
    expect(workspace.engineEdits).toHaveLength(1);
    await filling;
    expect(withUnderWay(model().history)).toBe(model().history);
  });

  it('Tab goes on over the pages as the document has them now', async () => {
    const { pages } = await openForm();
    const [first, second] = pages as readonly [PageId, PageId];
    const one = ['name', 'agree', 'choice', 'choice', 'country'];
    const two = ['address.city', 'only_in_a'];
    expect(stops()).toEqual([one, two]);
    movePagesTo([second], { document: document().id, index: 0 });
    expect(stops()).toEqual([two, one]);
    const from = (pageId: PageId, i: number) => {
      const page = document().pages.find((p) => p.id === pageId);
      const stop = page && pageStops(formStore.getState().sources, page).at(i);
      if (!stop) throw new Error('no field');
      return stop;
    };
    expect(nextStop(document(), from(second, -1), 1)).toMatchObject({ pageId: first });
    expect(nextStop(document(), from(second, 0), -1)).toBeUndefined();
    expect(nextStop(document(), from(first, -1), 1)).toBeUndefined();
    deletePages([first]);
    expect(stops()).toEqual([two]);
  });

  it('a page taken out into a new file has what was filled on another: a field may be on both', async () => {
    const { source, pages } = await openForm();
    await fillField(source, 'name', 'Ayşe');
    extractPages([pages[1] as PageId], { title: 'part', keep: true });
    const ref = document().pages[0]?.ref;
    if (ref?.kind !== 'source' || ref.source === source) throw new Error('not extracted');
    ensureForm(ref.source);
    await vi.waitFor(() => expect(value({ source: ref.source } as Opened, 'name')).toBe('Ayşe'));
  });

  it('two files with fields of one name keep a value each, and a copied page what its fields show', async () => {
    const a = await openForm();
    await fillField(a.source, 'name', 'Birinci Şahıs');
    await fillField(a.source, 'address.city', 'İzmir');
    expect(await duplicatePagesInPlace([a.pages[1] as PageId])).toMatchObject({ ok: true });
    await insertPdfPages([await fixtureFile('forms-b.pdf')], {
      document: document().id,
      index: 3,
    });
    const other = document().pages[3];
    if (other?.ref.kind !== 'source') throw new Error('not joined');
    await fillField(other.ref.source, 'name', 'İkinci Şahıs');
    const fields = await saved();
    expect(fields).toMatchObject({
      'forms-a.name': 'Birinci Şahıs',
      'forms-a.address.city': 'İzmir',
      'forms-b.name': 'İkinci Şahıs',
    });
  });
});
