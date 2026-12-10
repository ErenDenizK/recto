/**
 * A text edit as a history entry on the real engine (`commitTextEdit`): one labelled step the
 * edit runner holds; undo reopens the source and replays what remains (a mark made before it
 * stays), redo writes it again; closing the document and undoing the close replays the text
 * edit and the marks in one pass, in order. Applying and its read-back: engine.test.ts.
 */
import type { DocumentId, SourceId } from '@pdf-editor/document-model';
import { afterEach, beforeAll, expect, it } from 'vitest';

import { createAnnotations } from '../annotations/actions';
import {
  appliedEditIds,
  readAnnotations,
  registerEditPreparer,
  whenIdle,
} from '../annotations/edit-runner';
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

/** Edits the run of page `pageIndex` that reads `PAGE n` to `PAGE n EDITED`, as one step. */
async function editRun(source: SourceId, pageIndex: number): Promise<void> {
  const pages = new TextEditPages(getEngineService());
  const run = (await pages.pageRuns(source, pageIndex)).find((r) => r.text.includes('PAGE'));
  if (!run) throw new Error('no run');
  const text = `PAGE ${String(pageIndex + 1)} EDITED`;
  const typed = setRunText(openRunSession(run, pages.revision(source, pageIndex)), text);
  const plan = runCommitPlan(typed, await checkRun(pages, typed));
  if (plan.kind !== 'commit') throw new Error(`no commit: ${JSON.stringify(plan)}`);
  const committed = await commitTextEdit(
    (engine) => applyRunEdit(engine, run, plan.range, plan.fit),
    (applied) => `text:${outcomeOf(applied.result).kind}`,
  );
  pages.dispose();
  if (!committed.ok) throw new Error(`not committed: ${String(committed.error)}`);
}

const NOTE = {
  kind: 'text',
  pageIndex: 0,
  rect: { x: 400, y: 600, width: 20, height: 20 },
  contents: 'After the edit',
  color: '#FFCC00',
  opacity: 1,
  icon: 'Comment',
} as const;

it('replays a text edit and a later mark in order when a close is undone; undoing the mark keeps the edit', async () => {
  const doc = await openFixture('simple-text.pdf');
  const { source } = doc;
  await editRun(source, 0);
  const note = await createAnnotations(doc.target(0), [NOTE]);
  const noteId = note?.[0]?.id;
  const edits = model().workspace.engineEdits;
  expect(edits.map((e) => e.kind)).toEqual(['text.edit', 'annotation.create']);

  // Close the document: its source is parked and the engine forgets every edit on it.
  model().closeDocument(doc.doc as DocumentId);
  await expect.poll(() => getEngineService().isParked(source)).toBe(true);
  expect(appliedEditIds(source)).toEqual([]);

  // Undo the close: one replay from the original bytes, in the order the edits were made.
  model().undo();
  await whenIdle();
  expect(appliedEditIds(source)).toEqual(edits.map((e) => e.id));
  expect(await pageText(source, 0)).toContain('PAGE 1 EDITED');
  expect((await readAnnotations(source, 0)).map((a) => a.id)).toEqual([noteId]);
  expect(model().dirtySources.has(source)).toBe(true);

  // Undo the mark: its inverse runs; the text edit before it stays.
  model().undo();
  await whenIdle();
  expect(appliedEditIds(source)).toEqual([edits[0]?.id]);
  expect(await pageText(source, 0)).toContain('PAGE 1 EDITED');
  expect(await readAnnotations(source, 0)).toEqual([]);
});

it('passes every replayed edit of a kind through the preparer registered for it', async () => {
  const doc = await openFixture('simple-text.pdf');
  const { source } = doc;
  const note = await createAnnotations(doc.target(0), [NOTE]);
  const noteId = note?.[0]?.id;
  const prepared: string[] = [];
  const unregister = registerEditPreparer('annotation.create', (edit) => {
    prepared.push(edit.id);
    const payload = edit.payload as { annotation: Record<string, unknown> };
    return Promise.resolve({
      ...edit,
      payload: { ...payload, annotation: { ...payload.annotation, contents: 'Prepared' } },
    });
  });
  try {
    model().undo();
    await whenIdle();
    expect(prepared).toEqual([]);
    model().redo();
    await whenIdle();
    const [replayed] = await readAnnotations(source, 0);
    expect(prepared).toEqual(model().workspace.engineEdits.map((e) => e.id));
    expect(replayed).toMatchObject({ id: noteId, contents: 'Prepared' });
  } finally {
    unregister();
  }
});
