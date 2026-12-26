// The way through a form on the phone (DSN-177), with the engine's writing stood in for: what is
// open, where Next goes, and that words which cannot be written come back.
import { fillField, formStore, resetForms } from '@pdf-editor/app-core/forms';
import {
  type DocumentId,
  type PageId,
  resetWorkspace,
  type SourceId,
  type VirtualDocument,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import type { FormField } from '@pdf-editor/engine';
import { beforeEach, expect, test, vi } from 'vitest';

import { draftStore } from '../../forms/drafts';
import { Filling, nameOf, nextTyped } from './filling';

vi.mock('@pdf-editor/app-core/forms', async (original) => ({
  ...(await original<object>()),
  ensureForm: () => undefined,
  fillEdits: () => [],
  fillField: vi.fn(),
}));

const S = 's' as SourceId;
const A = 'a' as DocumentId;
const B = 'b' as DocumentId;

const field = (
  name: string,
  kind: FormField['kind'],
  pages: readonly number[],
  more: Partial<FormField> = {},
): FormField => ({
  name,
  kind,
  pageIndex: pages[0] ?? 0,
  rect: { x: 0, y: 0, width: 100, height: 20 },
  readOnly: false,
  required: false,
  widgets: pages.map((pageIndex, i) => ({
    pageIndex,
    rect: { x: 0, y: 0, width: 100, height: 20 },
    tab: order.indexOf(name) + i / 10,
    ...(kind === 'checkbox' || kind === 'radio' ? { state: 'On', exportValue: `on${i}` } : {}),
  })),
  ...more,
});
const order = ['name', 'agree', 'way', 'city', 'days', 'job', 'iban', 'place'];
const FIELDS = [
  // Twice on the first page.
  field('name', 'text', [0, 0]),
  field('agree', 'checkbox', [0]),
  field('way', 'radio', [0, 0]),
  field('city', 'combobox', [0], { options: ['Ankara', 'Berlin'] }),
  field('days', 'listbox', [0], { options: ['Mon', 'Tue', 'Wed'], multiSelect: true }),
  field('job', 'combobox', [0], { options: ['Nurse'], editable: true }),
  field('iban', 'text', [0], { maxLength: 4 }),
  field('place', 'text', [2]),
];

const stop = (name: string, widget = 0) => {
  const own = FIELDS.find((one) => one.name === name) as FormField;
  const pageId = `p${own.widgets?.[widget]?.pageIndex}` as PageId;
  return { source: S, field: own, widget, pageId };
};
const draft = (name: string) => draftStore.getState().get(`${S}:${name}`);
/** What was written, by the names of the fields. */
const written = () => vi.mocked(fillField).mock.calls.map(([, name, value]) => [name, value]);
const settled = (own: Filling) => vi.waitFor(() => expect(own.getState().writing).toBe(0));
const open = (own: Filling) => own.getState().open?.stop.field.name;

let own: Filling;
beforeEach(() => {
  resetWorkspace();
  // The drafts go with their file.
  resetForms();
  vi.mocked(fillField).mockReset().mockResolvedValue(true);
  workspaceStore.getState().applyOperation(
    (ws) => ({
      ...ws,
      documents: {
        [A]: {
          id: A,
          title: 'form',
          pages: [0, 1, 2].map((index) => ({
            id: `p${index}` as PageId,
            ref: { kind: 'source', source: S, index },
            rotation: 0,
          })),
        } as unknown as VirtualDocument,
      },
      documentOrder: [A],
      activeDocument: A,
    }),
    'open',
  );
  formStore.setState({ sources: { [S]: FIELDS } });
  own = new Filling();
  own.follow(A, true);
});

test('a field is called by its tooltip, or by its name where that is a word', () => {
  expect(nameOf({ name: 'x[0].y', tooltip: ' Your name ' })).toBe('Your name');
  expect(nameOf({ name: 'Surname' })).toBe('Surname');
  expect(nameOf({ name: 'First name', tooltip: '' })).toBe('First name');
  for (const name of ['topmostSubform[0].Page1[0].f1_02[0]', 'a.b', 'first_name']) {
    expect(nameOf({ name })).toBeUndefined();
  }
});

test('Next goes where one types: past its other places, boxes and choices, and over the pages', () => {
  expect(nextTyped(A, stop('name'))?.field.name).toBe('iban');
  expect(nextTyped(A, stop('name', 1))?.field.name).toBe('iban');
  // From a choice whose other answer was typed.
  expect(nextTyped(A, stop('job'))?.field.name).toBe('iban');
  expect(nextTyped(A, stop('iban'))).toMatchObject({ pageId: 'p2', field: { name: 'place' } });
  expect(nextTyped(A, stop('place'))).toBeUndefined();
});

test('typed, next, typed, done: each field is written as it is left', async () => {
  own.open(stop('name'));
  expect(own.getState().open).toMatchObject({ typed: true });
  own.type('Ayşe');
  expect(written()).toEqual([]);
  own.next();
  expect(open(own)).toBe('iban');
  expect(written()).toEqual([['name', 'Ayşe']]);
  // The field's own limit.
  own.type('TR1234');
  own.close();
  expect(open(own)).toBeUndefined();
  expect(own.getState().writing).toBeGreaterThan(0);
  await settled(own);
  expect(written()).toEqual([
    ['name', 'Ayşe'],
    ['iban', 'TR12'],
  ]);
});

test('Next on the last field closes, and one only looked at writes nothing', async () => {
  own.open(stop('place'));
  own.next();
  expect(open(own)).toBeUndefined();
  await expect(own.leave()).resolves.toBe(true);
  expect(written()).toEqual([]);
});

test('words that cannot be written come back open, and nothing is left until they can', async () => {
  vi.mocked(fillField).mockRejectedValueOnce(new Error('no such letter'));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  own.open(stop('name'));
  own.type('漢');
  own.next();
  own.type('TR');
  await vi.waitFor(() => expect(own.getState().failed).toBe(true));
  expect(open(own)).toBe('name');
  expect(draft('name')).toMatchObject({ value: '漢', state: 'typed' });
  // What was begun meanwhile is kept too.
  expect(written()).toContainEqual(['iban', 'TR']);
  await expect(own.leave()).resolves.toBe(false);

  own.again();
  expect(own.getState()).toMatchObject({ failed: false, open: { typed: true } });
  own.type('');
  await expect(own.leave()).resolves.toBe(true);
});

test('of two that cannot be written one is said at a time, and each is written once', async () => {
  vi.mocked(fillField).mockImplementation((_source, _name, value) =>
    String(value).includes('漢')
      ? Promise.reject(new Error('no such letter'))
      : Promise.resolve(true),
  );
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  own.open(stop('name'));
  own.type('漢');
  own.next();
  own.type('漢');
  await vi.waitFor(() => expect(own.getState()).toMatchObject({ failed: true, writing: 0 }));
  expect(open(own)).toBe('name');
  expect(written()).toEqual([
    ['name', '漢'],
    ['iban', '漢'],
  ]);
  await expect(own.leave()).resolves.toBe(false);
  // Going to another document and back leaves both as they were.
  own.follow(B, true);
  own.follow(A, true);
  expect(own.getState()).toMatchObject({ failed: true, writing: 0 });
  expect(open(own)).toBe('name');

  own.again();
  own.type('Ayşe');
  // The other one comes as this one is closed, and the document is not left without it.
  await expect(own.leave()).resolves.toBe(false);
  expect(own.getState()).toMatchObject({ failed: true });
  expect(open(own)).toBe('iban');
  own.again();
  own.type('');
  await expect(own.leave()).resolves.toBe(true);
  expect(draft('iban')?.state).not.toBe('typed');
});

test('what was refused and is mended from the page is not said again', async () => {
  vi.mocked(fillField)
    .mockRejectedValueOnce(new Error('no such letter'))
    .mockRejectedValueOnce(new Error('no such letter'));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  own.open(stop('name'));
  own.type('漢');
  own.next();
  own.type('漢');
  await vi.waitFor(() => expect(own.getState()).toMatchObject({ failed: true, writing: 0 }));
  own.again();
  own.type('Ayşe');
  own.next();
  expect(own.getState()).toMatchObject({ failed: false });
  expect(open(own)).toBe('iban');
  own.type('TR');
  await expect(own.leave()).resolves.toBe(true);
});

test('leaving waits, and says no when the words come back', async () => {
  vi.mocked(fillField).mockRejectedValueOnce(new Error('no such letter'));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  own.open(stop('name'));
  own.type('漢');
  await expect(own.leave()).resolves.toBe(false);
  expect(own.getState()).toMatchObject({ failed: true });
});

test('refused after its document had gone, it is open when the document is back', async () => {
  vi.mocked(fillField).mockRejectedValueOnce(new Error('no such letter'));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  own.open(stop('name'));
  own.type('漢');
  own.follow(B, true);
  expect(open(own)).toBeUndefined();
  await settled(own);
  expect(own.getState().failed).toBe(false);
  own.follow(A, true);
  expect(own.getState()).toMatchObject({ failed: true });
  expect(open(own)).toBe('name');
  // Read, it is brought into sight: the page was somewhere else meanwhile.
  const brought = vi.spyOn(own.sight, 'open');
  own.again();
  expect(brought).toHaveBeenCalledOnce();
});

test('a row picked closes; several are one answer; another answer is typed', async () => {
  own.open(stop('city'));
  expect(own.getState().open).toMatchObject({ typed: false });
  own.pick('Berlin');
  expect(open(own)).toBeUndefined();
  own.open(stop('days'));
  own.pick('Wed');
  own.pick('Mon');
  own.pick('Tue');
  own.pick('Wed');
  expect(open(own)).toBe('days');
  own.close();
  own.open(stop('job'), true, true);
  own.type('Pilot');
  own.close();
  await settled(own);
  expect(written()).toEqual([
    ['city', 'Berlin'],
    ['days', ['Mon', 'Tue']],
    ['job', 'Pilot'],
  ]);
});

test('a box answers the press and leaves the open field open', async () => {
  own.open(stop('name'));
  expect(own.press(stop('agree'))).toBe(true);
  expect(own.press(stop('way', 1))).toBe(true);
  expect(own.press(stop('way', 1))).toBe(false);
  expect(open(own)).toBe('name');
  await settled(own);
  expect(written()).toEqual([
    ['agree', true],
    ['way', 'on1'],
  ]);
});
