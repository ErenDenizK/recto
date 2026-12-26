// The tools as the shell drives them (DSN-174), with tools made for the test: what is loaded and
// when, one on at a time, the innermost closed first, and one that cannot end staying open.
import type { DocumentId } from '@pdf-editor/app-core/workspace';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { onMissing } from '../../offline/missing';
import { fake, tools } from './fake-tools';
import { useTools } from './use-tools';

vi.mock('../text/entry', () => ({ text: undefined }));
vi.mock('../marks/entry', async () => (await import('./fake-tools')).marks);
vi.mock('../forms/entry', async () => (await import('./fake-tools')).fields);
vi.mock('../pages/entry', () => ({ pages: undefined }));

const A = 'a' as DocumentId;
const B = 'b' as DocumentId;
const VIEW = { handle: null, top: 0, foot: 60 };
interface Props {
  document: DocumentId;
  hasForm: boolean;
  allowed: boolean;
  from?: string | undefined;
}
const start = (document: DocumentId = A, hasForm = false) => {
  const initialProps: Props = { document, hasForm, allowed: true };
  return renderHook((props: Props) => useTools({ from: undefined, ...props, view: () => VIEW }), {
    initialProps,
  });
};

beforeEach(() => fake.reset());
afterEach(cleanup);

test('those that are built are offered, and loaded when asked for', async () => {
  const { result } = start();
  expect(result.current.choices.map(({ name }) => name)).toEqual(['draw', 'highlight']);
  expect(result.current.hasPages).toBe(false);
  expect(fake.loads).toEqual([]);
  act(() => result.current.load('draw'));
  expect(fake.loads).toEqual(['draw']);
  act(() => result.current.start('draw'));
  await waitFor(() => expect(result.current.on).toBe(true));
  expect(fake.loads).toEqual(['draw']);
  expect(result.current.form?.name).toBe('draw');
  expect(result.current.holds).toBe(true);
  expect(tools.draw.seen).toEqual(VIEW);
});

test('back closes what is open inside it, then the tool', async () => {
  const { result } = start();
  act(() => result.current.start('draw'));
  await waitFor(() => expect(result.current.depth).toBe(1));
  act(() => tools.draw.set({ depth: 2 }));
  expect(result.current.depth).toBe(2);
  act(() => result.current.back());
  expect(result.current.depth).toBe(1);
  act(() => result.current.back());
  expect(result.current).toMatchObject({ on: false, depth: 0, holds: false });
});

test('what cannot be written keeps its tool open', async () => {
  const { result } = start();
  await expect(result.current.leave()).resolves.toBe(true);
  act(() => result.current.start('draw'));
  await waitFor(() => expect(result.current.on).toBe(true));
  tools.draw.ends = false;
  await act(async () => expect(await result.current.leave()).toBe(false));
  expect(result.current.on).toBe(true);
  tools.draw.ends = true;
  await act(async () => expect(await result.current.leave()).toBe(true));
  expect(result.current.on).toBe(false);
});

test('another document ends the tool', async () => {
  const { result, rerender } = start();
  act(() => result.current.start('draw'));
  await waitFor(() => expect(result.current.on).toBe(true));
  rerender({ document: B, hasForm: false, allowed: true });
  expect(result.current.on).toBe(false);
  await waitFor(() => expect(tools.draw.getState().depth).toBe(0));
});

test('of two pressed one after the other the last is on', async () => {
  const { result } = start();
  act(() => {
    result.current.start('draw');
    result.current.start('highlight');
  });
  await waitFor(() => expect(result.current.form?.name).toBe('highlight'));
  expect(tools.draw.getState().depth).toBe(0);
});

test('the same one is on again when it is chosen a second time', async () => {
  const { result } = start();
  for (let time = 0; time < 3; time += 1) {
    act(() => result.current.start('draw'));
    await waitFor(() => expect(result.current.on).toBe(true));
    await act(() => Promise.resolve());
    expect(result.current.form?.name).toBe('draw');
    act(() => result.current.back());
    expect(result.current.on).toBe(false);
  }
});

test('one still loading as its tray closes does not come on later', async () => {
  const { result, rerender } = start();
  rerender({ document: A, hasForm: false, allowed: false, from: 'edit' });
  act(() => result.current.start('draw'));
  rerender({ document: A, hasForm: false, allowed: true, from: undefined });
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
  expect(fake.loads).toEqual(['draw']);
  expect(result.current.on).toBe(false);
  act(() => result.current.start('draw'));
  await waitFor(() => expect(result.current.on).toBe(true));
});

test('one that does not load is said, and asked for again', async () => {
  const said = vi.fn();
  const heard = onMissing(said);
  vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
  const { result } = start();
  fake.missing = true;
  act(() => result.current.start('draw'));
  await waitFor(() => expect(said).toHaveBeenCalledOnce());
  expect(result.current.on).toBe(false);
  fake.missing = false;
  act(() => result.current.start('draw'));
  await waitFor(() => expect(result.current.on).toBe(true));
  heard();
});

test('a form is followed while it is read, and stands back for a tool', async () => {
  const { result, rerender } = start();
  expect(fake.loads).toEqual([]);
  rerender({ document: A, hasForm: true, allowed: true });
  await waitFor(() => expect(tools.fields.followed).toEqual([A, true]));
  expect(result.current.tap({ x: 1, y: 1 })).toBe(true);
  act(() => tools.fields.set({ depth: 1 }));
  expect(result.current).toMatchObject({ on: true, depth: 1 });
  expect(result.current.form?.name).toBe('fields');
  act(() => result.current.back());
  expect(result.current.on).toBe(false);

  act(() => result.current.start('draw'));
  await waitFor(() => expect(result.current.form?.name).toBe('draw'));
  expect(tools.fields.followed).toEqual([A, false]);
  expect(result.current.tap({ x: 1, y: 1 })).toBe(false);
  act(() => result.current.back());
  rerender({ document: B, hasForm: false, allowed: true });
  expect(tools.fields.followed).toEqual([undefined, true]);
});
