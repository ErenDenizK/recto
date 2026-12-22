// The files on the opening screen (DSN-137), with the changed work that waits among them (DSN-150).
import type { RecentEntry } from '@pdf-editor/app-core/files';
import type { DocumentId } from '@pdf-editor/app-core/workspace';
import { workspaceStore } from '@pdf-editor/app-core/workspace';
import { expect, test } from 'vitest';

import { homeFiles } from './home-files';
import type { WaitingFile } from './session';

const entry = (id: string, name: string): RecentEntry => ({ id, name, size: 10, openedAt: 1 });
const waits = (id: string, name: string | undefined, size = 10): WaitingFile => ({
  id: id as DocumentId,
  tabId: 'tab',
  title: id,
  pages: 2,
  changed: true,
  locked: false,
  file: name === undefined ? undefined : { name, size },
});
const ws = workspaceStore.getState().workspace;

test('kept changes stand on the sheet of their file, not saved', () => {
  const work = waits('Report', 'Report.pdf');
  const files = homeFiles(ws, [entry('n', 'Notes.pdf'), entry('r', 'Report.pdf')], {}, [work]);
  expect(files.map(({ id, changed, waiting }) => [id, changed, waiting])).toEqual([
    ['n', false, undefined],
    ['r', true, work],
  ]);
});

test('those of no file in the list have a sheet of their own, before the files', () => {
  const recents = [entry('r', 'Report.pdf')];
  const other = waits('Other', 'Report.pdf', 11);
  const second = waits('Second', 'Report.pdf');
  const files = homeFiles(ws, recents, {}, [waits('First', 'Report.pdf'), second, other]);
  expect(files.map(({ id }) => id)).toEqual(['Second', 'Other', 'r']);
  expect(files[2]?.waiting?.id).toBe('First');
  expect(homeFiles(ws, [], {}, [waits('Part', undefined)])).toMatchObject([
    { id: 'Part', name: 'Part', changed: true },
  ]);
});
