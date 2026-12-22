// The launch restores the first kept session without asking, and says only what the person must
// know: changes not shown again, documents not brought back, work from a newer build, unreadable
// work (DSN-110).
import type { SessionList, SessionRestoreOutcome } from '@pdf-editor/app-core/session';
import type { DocumentId } from '@pdf-editor/app-core/workspace';
import { expect, test } from 'vitest';

import { bringBack, restoreKept, waitingWork } from './session';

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
    { ok: true, restored: [], failed: [], withHistory: true, replayFailed: [] },
  );
  expect(await restoreKept(session)).toBeUndefined();
  expect(restored).toEqual(['a']);
});

test('names the documents that could not be brought back', async () => {
  const { session } = fake(
    { sessions: [kept('a')], damaged: [], newer: [] },
    { ok: true, restored: [], failed: ['Report', 'Notes'], withHistory: false, replayFailed: [] },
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

test('every kept session with changes waits, however many, and is asked for itself', async () => {
  const doc = (title: string, changed: boolean) => ({
    id: title as DocumentId,
    title,
    pages: 1,
    changed,
  });
  const { session, restored } = fake({
    sessions: [
      { ...kept('a'), documents: [doc('Read', false)] },
      { ...kept('b'), documents: [doc('Report', true), doc('Plain', false)] },
      { ...kept('c'), documents: [doc('Notes', true)] },
    ],
    damaged: [],
    newer: [],
  });
  const work = await waitingWork(session);
  expect(work).toEqual({ tabIds: ['b', 'c'], names: ['Report', 'Notes'] });
  if (work === undefined) return;
  await bringBack(session, work, new AbortController().signal);
  expect(restored).toEqual(['b', 'c']);
  expect(await waitingWork(fake({ sessions: [], damaged: [], newer: [] }).session)).toBeUndefined();
});

test('work from a newer build is said, unreadable work offered to discard', async () => {
  expect(await restoreKept(fake({ sessions: [], damaged: ['x'], newer: ['y'] }).session)).toEqual({
    kind: 'session-newer',
  });
  const { session, restored } = fake({ sessions: [], damaged: ['x'], newer: [] });
  expect(await restoreKept(session)).toEqual({ kind: 'session-damaged', tabIds: ['x'] });
  expect(restored).toEqual([]);
});
