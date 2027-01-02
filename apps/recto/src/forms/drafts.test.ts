import { fillField, formRead } from '@pdf-editor/app-core/forms';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import { expect, it, vi } from 'vitest';

import { draftStore, leaveField, leaveFields, typeField } from './drafts';

vi.mock('@pdf-editor/app-core/forms', () => ({
  fillField: vi.fn(),
  fillEdits: () => [],
  formRead: vi.fn(() => Promise.resolve()),
  formStore: { subscribe: () => undefined },
}));

const source = 'src' as SourceId;

/** A write that ends when it is told to. */
function writing() {
  let end: (ok: boolean) => void = () => undefined;
  vi.mocked(fillField).mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        end = (ok) => (ok ? resolve(true) : reject(new Error('a letter no face has')));
      }),
  );
  return (ok: boolean) => end(ok);
}

/** `leaveFields`, as Save asks it, and its answer once it has one. */
function saving() {
  const asked: { answer?: boolean } = {};
  const done = leaveFields().then((ok) => {
    asked.answer = ok;
  });
  return { asked, done };
}
const aWhile = () => new Promise((resolve) => setTimeout(resolve));

it('Save waits for the field just left, and does not go on without its words', async () => {
  const end = writing();
  typeField(source, 'name', '漢');
  void leaveField(source, 'name');
  const { asked, done } = saving();
  await aWhile();
  expect(asked.answer).toBeUndefined();
  vi.mocked(fillField).mockRejectedValueOnce(new Error('a letter no face has'));
  end(false);
  await done;
  expect(asked.answer).toBe(false);
  expect([...draftStore.getState().values()]).toMatchObject([{ value: '漢', state: 'typed' }]);
});

it('Save goes on once the words are in the document', async () => {
  const end = writing();
  typeField(source, 'name', 'Ankara');
  void leaveField(source, 'name');
  const { asked, done } = saving();
  await aWhile();
  expect(asked.answer).toBeUndefined();
  end(true);
  await done;
  expect(asked.answer).toBe(true);
});

it('a field shows what was put in it until the form was read again', async () => {
  let read: () => void = () => undefined;
  vi.mocked(formRead).mockReturnValueOnce(new Promise((resolve) => (read = resolve)));
  const end = writing();
  const other = 'other' as SourceId;
  typeField(other, 'agree', true);
  const left = leaveField(other, 'agree');
  await aWhile();
  end(true);
  await left;
  const shown = () => draftStore.getState().get('other:agree')?.value;
  await vi.waitFor(() => expect(formRead).toHaveBeenCalledWith(other));
  await aWhile();
  expect(shown()).toBe(true);
  read();
  await vi.waitFor(() => expect(shown()).toBeUndefined());
});
