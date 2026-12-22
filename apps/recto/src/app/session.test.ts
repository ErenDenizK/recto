// The launch restores the first kept session without asking, and says only what the person must
// know: changes not shown again, documents not brought back, work from a newer build, unreadable
// work (DSN-110).
import type { SessionList, SessionRestoreOutcome } from '@pdf-editor/app-core/session';
import type { DocumentId } from '@pdf-editor/app-core/workspace';
import { expect, test } from 'vitest';

import { restoreKept } from './session';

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
  expect(await restoreKept(session)).toEqual({ kind: 'session-failed', name: 'Report, Notes' });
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

test('work from a newer build is said, unreadable work offered to discard', async () => {
  expect(await restoreKept(fake({ sessions: [], damaged: ['x'], newer: ['y'] }).session)).toEqual({
    kind: 'session-newer',
  });
  const { session, restored } = fake({ sessions: [], damaged: ['x'], newer: [] });
  expect(await restoreKept(session)).toEqual({ kind: 'session-damaged', tabIds: ['x'] });
  expect(restored).toEqual([]);
});
