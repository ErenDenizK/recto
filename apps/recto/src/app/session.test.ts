// The launch restores the first kept session without asking, and says only what the person must
// know: changes not shown again, documents not brought back, work from a newer build, unreadable
// work (DSN-110).
import type { SessionList, SessionRestoreOutcome } from '@pdf-editor/app-core/session';
import { type DocumentId, workspaceStore } from '@pdf-editor/app-core/workspace';
import { expect, test, vi } from 'vitest';

import {
  bringBack,
  discardOf,
  discardText,
  restoreKept,
  throwAway,
  unkept,
  type WaitingFile,
  waitingText,
  waitingWork,
  wake,
} from './session';

const core = vi.hoisted(() => ({ wakeDocument: vi.fn(), dropRefused: vi.fn() }));
vi.mock('@pdf-editor/app-core/session', async (original) => ({
  ...(await original<object>()),
  ...core,
}));

const kept = (tabId: string) => ({ tabId, savedAt: 1, previous: false, documents: [] });

function fake(list: SessionList, outcome?: SessionRestoreOutcome) {
  const restored: string[] = [];
  return {
    restored,
    session: {
      list: () => Promise.resolve(list),
      restore: (id: string): Promise<SessionRestoreOutcome> => {
        restored.push(id);
        return Promise.resolve(outcome ?? { ok: false, code: 'missing', failed: [] });
      },
    },
  };
}

test('restores the first kept session and says nothing when all came back', async () => {
  const { session, restored } = fake(
    { sessions: [kept('a'), kept('b')], damaged: [], newer: [] },
    { ok: true, restored: [], failed: [], withHistory: true, replayFailed: [], refused: [] },
  );
  expect(await restoreKept(session)).toBeUndefined();
  expect(restored).toEqual(['a']);
});

test('names the documents that could not be brought back', async () => {
  const { session } = fake(
    { sessions: [kept('a')], damaged: [], newer: [] },
    {
      ok: true,
      restored: [],
      failed: ['Report', 'Notes'],
      withHistory: false,
      replayFailed: [],
      refused: [],
    },
  );
  expect(await restoreKept(session)).toEqual({
    kind: 'session-failed',
    name: 'Report, Notes',
    lost: ['Report', 'Notes'],
  });
});

test('one that waits for its password is no loss, also beside a lost one of its name', async () => {
  const outcome = { ok: false, code: 'nothing-loaded', failed: ['Report', 'Report'] } as const;
  const list = { sessions: [kept('a')], damaged: [], newer: [] };
  expect(await restoreKept(fake(list, { ...outcome, lost: ['Report'] }).session)).toMatchObject({
    lost: ['Report'],
  });
  expect(await restoreKept(fake(list, { ...outcome, lost: [] }).session)).toMatchObject({
    lost: [],
  });
});

const doc = (title: string, changed: boolean) => ({
  id: title as DocumentId,
  title,
  pages: 1,
  changed,
  locked: false,
});

test('every kept session with changes waits, however many, and is asked for itself', async () => {
  const { session, restored } = fake({
    sessions: [
      { ...kept('a'), documents: [doc('Read', false)] },
      { ...kept('b'), documents: [doc('Report', true), doc('Plain', false), doc('More', true)] },
      { ...kept('c'), documents: [doc('Notes', true)] },
    ],
    damaged: [],
    newer: [],
  });
  const work = await waitingWork(session);
  expect(work.map(({ tabId, title }) => [tabId, title])).toEqual([
    ['b', 'Report'],
    ['b', 'More'],
    ['c', 'Notes'],
  ]);
  await bringBack(session, work);
  // A session once, whatever waits in it.
  expect(restored).toEqual(['b', 'c']);
  expect(await waitingWork(fake({ sessions: [], damaged: [], newer: [] }).session)).toEqual([]);

  const gone: unknown[] = [];
  await throwAway(
    { discard: (...what) => Promise.resolve(gone.push(what) > 0) },
    work.filter(({ title }) => title !== 'More'),
  );
  expect(gone).toEqual([
    ['b', ['Report']],
    ['c', ['Notes']],
  ]);
});

test('one that is open here no longer waits, though it is still kept as it was', async () => {
  const documents = [doc('Report', true), doc('Notes', true)];
  const { session } = fake({ sessions: [{ ...kept('a'), documents }], damaged: [], newer: [] });
  const { workspace } = workspaceStore.getState();
  const open = { Report: {} } as unknown as typeof workspace.documents;
  workspaceStore.setState({ workspace: { ...workspace, documents: open } });
  try {
    expect((await waitingWork(session)).map(({ title }) => title)).toEqual(['Notes']);
  } finally {
    workspaceStore.setState({ workspace });
  }
});

test('kept work that could not be thrown away is said', async () => {
  const work = [{ ...doc('Report', true), tabId: 'a' }];
  const answer = (done: boolean) => ({ discard: () => Promise.resolve(done) });
  expect(await throwAway(answer(true), work)).toBeUndefined();
  expect(await throwAway(answer(false), work)).toEqual({ kind: 'session-undeleted' });
  const damaged = discardOf({ kind: 'session-damaged', tabIds: ['a'] });
  expect(await damaged?.(answer(false))).toEqual({ kind: 'session-undeleted' });
});

test('what can never come back is named with a way to throw it away', async () => {
  const gone = ['Report' as DocumentId];
  const outcome = { ok: false, code: 'nothing-loaded', failed: ['Report', 'Locked'] } as const;
  const list = { sessions: [kept('a')], damaged: [], newer: [] };
  const said = await restoreKept(fake(list, { ...outcome, lost: ['Report'], gone }).session);
  if (said?.kind !== 'session-failed') throw new Error('not said');
  const discarded: unknown[] = [];
  await discardOf(said)?.({ discard: (...what) => Promise.resolve(discarded.push(what) > 0) });
  expect(discarded).toEqual([['a', gone]]);
  // Bytes that could not be read this once are no reason to offer it.
  const other = await restoreKept(fake(list, { ...outcome, lost: ['Report'] }).session);
  expect(other?.kind === 'session-failed' && discardOf(other)).toBeUndefined();
});

test('a write that fails is said whatever the reason, while a change waits for it', () => {
  const status = {
    keeping: 'on',
    reason: null,
    savedAt: null,
    persisted: true,
    idle: true,
  } as const;
  expect(unkept({ ...status, writeFailed: 'quota', unsaved: false })).toBe('full');
  expect(unkept({ ...status, writeFailed: 'failed', unsaved: true })).toBe('failed');
  expect(unkept({ ...status, writeFailed: 'failed', unsaved: false })).toBeUndefined();
  expect(unkept({ ...status, writeFailed: null, unsaved: true })).toBeUndefined();
});

test('names the one file, and counts more', () => {
  const work = ['Report', 'Notes', 'Plan'].map((title) => ({ ...doc(title, true), tabId: 'a' }));
  expect(waitingText(work.slice(0, 1))).toBe('Report is not saved yet.');
  expect(waitingText(work.slice(0, 1), (name) => name.slice(0, 3))).toBe('Rep is not saved yet.');
  expect(waitingText(work)).toMatch(/^3 /);
});

test('says of every file by name what goes: its changes, or all of what is in no file', () => {
  const [report, notes, part] = ['Report', 'Notes', 'Part'].map((title) => ({
    ...doc(title, true),
    file: title === 'Part' ? undefined : { name: `${title}.pdf`, size: 1 },
    tabId: 'a',
  })) as [WaitingFile, WaitingFile, WaitingFile];
  expect(discardText([report])).toBe('The changes in Report are deleted. This cannot be undone.');
  expect(discardText([report, notes, part])).toBe(
    'The changes in Report and Notes are deleted. ' +
      'Never saved to a file, and deleted entirely: Part. This cannot be undone.',
  );
});

test('says that a document came back without its last change', async () => {
  const { session } = fake(
    { sessions: [kept('a')], damaged: [], newer: [] },
    {
      ok: true,
      restored: [],
      failed: [],
      withHistory: true,
      replayFailed: [],
      refused: ['gone' as DocumentId],
    },
  );
  expect(await restoreKept(session)).toEqual({ kind: 'session-refused', name: '' });
});

test('a document opened late is shown without what the engine refuses, and says so', async () => {
  const id = 'Report' as DocumentId;
  core.wakeDocument.mockResolvedValue({ ok: false, code: 'not-replayed' });
  core.dropRefused.mockResolvedValueOnce({ refused: [id], replayFailed: [] });
  expect(await wake(id)).toEqual({ show: true, said: { kind: 'session-refused', name: '' } });
  expect(core.dropRefused).toHaveBeenCalledWith([id]);
  // Changes the engine did take once are kept, and said to be.
  core.dropRefused.mockResolvedValueOnce({ refused: [], replayFailed: [id] });
  expect(await wake(id)).toEqual({ show: true, said: { kind: 'session-replay', name: '' } });
  // Whole after all: nothing to say.
  core.dropRefused.mockResolvedValueOnce({ refused: [], replayFailed: [] });
  expect(await wake(id)).toEqual({ show: true });
});

test('work from a newer build is said, unreadable work offered to discard', async () => {
  expect(await restoreKept(fake({ sessions: [], damaged: ['x'], newer: ['y'] }).session)).toEqual({
    kind: 'session-newer',
  });
  const { session, restored } = fake({ sessions: [], damaged: ['x'], newer: [] });
  expect(await restoreKept(session)).toEqual({ kind: 'session-damaged', tabIds: ['x'] });
  expect(restored).toEqual([]);
});
