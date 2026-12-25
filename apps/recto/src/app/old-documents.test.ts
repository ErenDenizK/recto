// The line that leads to what the old app holds (DSN-169): when it is due, and that looking for it
// leaves the browser's file store as it was. Its words and its action are in arrive.spec.ts.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  holdsOldDocuments,
  type OldDocumentsNotice,
  SAID_KEY,
  useOldDocuments,
} from './old-documents';

const OLD = 'pdf-editor-session-v1';
const root = () => navigator.storage.getDirectory();

async function keep(folder: string, name: string): Promise<void> {
  const old = await (await root()).getDirectoryHandle(OLD, { create: true });
  const file = await (await old.getDirectoryHandle(folder, { create: true })).getFileHandle(name, {
    create: true,
  });
  const out = await file.createWritable();
  await out.write('{}');
  await out.close();
}
const names = async () => {
  const found: string[] = [];
  for await (const name of (await root()).keys()) found.push(name);
  return found;
};

type Said = OldDocumentsNotice | { readonly kind: 'other' } | undefined;
/** A shell's one line. */
const shell = () =>
  renderHook(() => {
    const line = useState<Said>(undefined);
    useOldDocuments(true, ...line);
    return line;
  });

const answer = (status: number) =>
  vi.spyOn(window, 'fetch').mockResolvedValue(new Response(null, { status }));
const forget = async () => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.removeItem(SAID_KEY);
  await (await root()).removeEntry(OLD, { recursive: true }).catch(() => undefined);
};
beforeEach(forget);
afterEach(forget);

test('a device without the old app is left as it was', async () => {
  const before = await names();
  expect(await holdsOldDocuments()).toBe(false);
  expect(await names()).toEqual(before);
});

test('an old app that holds no document has nothing to say', async () => {
  await keep('sources', 'one.pdf');
  await keep('sessions', 'probe');
  expect(await holdsOldDocuments()).toBe(false);
});

test('an open document counts, and a closed one until the old app would delete it', async () => {
  await keep('kept', 'one.json');
  expect(await holdsOldDocuments()).toBe(true);
  const later = Date.now() + 31 * 24 * 60 * 60 * 1000;
  vi.spyOn(Date, 'now').mockReturnValue(later);
  expect(await holdsOldDocuments()).toBe(false);
  await keep('sessions', 'tab.json');
  expect(await holdsOldDocuments()).toBe(true);
});

test('said again after another line, and never once it was closed', async () => {
  await keep('sessions', 'tab.json');
  const asked = answer(200);
  const { result, unmount } = shell();
  const said = () => result.current[0]?.kind;
  const say = (next: Said) => act(() => result.current[1](next));
  await waitFor(() => expect(said()).toBe('old-documents'));
  say({ kind: 'other' });
  expect(said()).toBe('other');
  expect(localStorage.getItem(SAID_KEY)).toBeNull();
  say(undefined);
  expect(said()).toBe('old-documents');
  say(undefined);
  expect(said()).toBeUndefined();
  expect(localStorage.getItem(SAID_KEY)).toBe('1');
  unmount();
  asked.mockClear();
  const look = vi.spyOn(Storage.prototype, 'getItem');
  shell();
  await waitFor(() => expect(look).toHaveBeenCalledWith(SAID_KEY));
  expect(asked).not.toHaveBeenCalled();
});

test('silent where no old app stands beside this one', async () => {
  await keep('sessions', 'tab.json');
  const asked = answer(404);
  const { result } = shell();
  await waitFor(() => expect(asked).toHaveBeenCalledWith('/old/', { method: 'HEAD' }));
  await act(async () => {
    await asked.mock.results[0]?.value;
  });
  expect(result.current[0]).toBeUndefined();
});
