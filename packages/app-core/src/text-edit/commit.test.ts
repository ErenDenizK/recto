/**
 * A text edit as a history entry on the real engine (`commitTextEdit`): one labelled step the
 * edit runner holds; undo reopens the source and replays what remains (a mark made before it
 * stays), redo writes it again. Applying and its read-back: engine.test.ts.
 */
import type { SourceId } from '@pdf-editor/document-model';
import { afterEach, beforeAll, expect, it } from 'vitest';

import { createAnnotations } from '../annotations/actions';
import { appliedEditIds, readAnnotations, whenIdle } from '../annotations/edit-runner';
import { openFixture, resetCore } from '../annotations/test-page';
import { getEngineService } from '../engine';
import { workspaceStore } from '../workspace/workspace-store';
import { applyRunEdit } from './apply';
import { commitTextEdit } from './commit';
import { outcomeOf } from './model';
import { TextEditPages } from './pages';
import { checkRun, openRunSession, runCommitPlan, setRunText } from './session';

const model = () => workspaceStore.getState();

async function pageText(source: SourceId, pageIndex: number): Promise<string> {
  const text = await getEngineService().getPageText(source, pageIndex);
  if (!text.ok) throw new Error(text.error.message);
  return text.value.map((run) => run.text).join(' ');
}

beforeAll(() => {
  resetCore();
});

afterEach(async () => {
  await whenIdle();
  resetCore();
});

it('commits a run edit as one step; undo reopens and replays, redo writes it again', async () => {
  const doc = await openFixture('simple-text.pdf');
  const { source } = doc;
  // A mark before the edit: the reopen for undo must bring it back.
  const note = await createAnnotations(doc.target(0), [
    {
      kind: 'text',
      pageIndex: 0,
      rect: { x: 400, y: 600, width: 20, height: 20 },
      contents: 'Before the edit',
      color: '#FFCC00',
      opacity: 1,
      icon: 'Comment',
    },
  ]);
  const noteId = note?.[0]?.id;
  expect(noteId).toBeDefined();

  const pages = new TextEditPages(getEngineService());
  const run = (await pages.pageRuns(source, 0)).find((r) => r.text.includes('PAGE 1'));
  if (!run) throw new Error('no run');
  const typed = setRunText(openRunSession(run, pages.revision(source, 0)), 'PAGE 1 EDITED');
  const plan = runCommitPlan(typed, await checkRun(pages, typed));
  if (plan.kind !== 'commit') throw new Error(`no commit: ${JSON.stringify(plan)}`);
  const committed = await commitTextEdit(
    (engine) => applyRunEdit(engine, run, plan.range, plan.fit),
    (applied) => `text:${outcomeOf(applied.result).kind}`,
  );
  if (!committed.ok) throw new Error(`not committed: ${String(committed.error)}`);
  pages.dispose();

  const edits = model().workspace.engineEdits;
  expect(edits.map((e) => e.kind)).toEqual(['annotation.create', 'text.edit']);
  expect(model().history.present.label).toMatch(/^text:/u);
  expect(appliedEditIds(source)).toEqual(edits.map((e) => e.id));
  expect(model().dirtySources.has(source)).toBe(true);
  expect(await pageText(source, 0)).toContain('EDITED');

  model().undo();
  await whenIdle();
  expect(await pageText(source, 0)).not.toContain('EDITED');
  expect((await readAnnotations(source, 0)).map((a) => a.id)).toContain(noteId);
  expect(appliedEditIds(source)).toEqual([edits[0]?.id]);

  model().redo();
  await whenIdle();
  expect(await pageText(source, 0)).toContain('EDITED');
  expect((await readAnnotations(source, 0)).map((a) => a.id)).toContain(noteId);
  expect(appliedEditIds(source)).toEqual(edits.map((e) => e.id));
});
