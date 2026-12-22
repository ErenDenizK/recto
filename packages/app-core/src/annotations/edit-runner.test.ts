/**
 * Edit runner robustness, through the real engine: a save waits for queued edits, failing
 * actions leave nothing behind, failed replays are reported as such, actions overtaken by a
 * history move are dropped, dirty sources follow the edits, closed sources are forgotten, and a
 * closed document whose close is undone gets its edits back (PF-18). Ported from the old app;
 * export is not in the core, so the save runs inside `runExclusive` as export does.
 */
import type { SourceId } from '@pdf-editor/document-model';
import type { NewAnnotation } from '@pdf-editor/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEngineService } from '../engine';
import { createAnnotations, updateAnnotations } from './actions';
import { annotationStore, pageKey } from './annotation-store';
import {
  appliedEditIds,
  type EditFailure,
  engineContext,
  onEditFailure,
  readAnnotations,
  runExclusive,
  whenIdle,
} from './edit-runner';
import { labels, model, openFixture, resetCore } from './test-page';

const text = (y: number, value: string): NewAnnotation => ({
  kind: 'free-text',
  pageIndex: 0,
  rect: { x: 72, y, width: 200, height: 20 },
  text: value,
  fontSize: 12,
  textColor: '#000000',
});

/** Annotations on page 1 of `source` as saved, as PDFium reads them. */
async function savedCount(source: SourceId): Promise<number> {
  const service = getEngineService();
  const saved = await runExclusive(
    () => service.saveSource(source),
    () => [source],
  );
  if (!saved.ok) throw new Error(saved.error.message);
  const opened = await service.open(new File([saved.value], 'out.pdf'));
  if (!opened.ok) throw new Error(opened.error.message);
  const list = await (await service.editor()).listAnnotations(opened.value.id, 0);
  await service.close(opened.value.id);
  return list.length;
}

const entries = () => labels().length;

let failures: EditFailure[] = [];
let stopFailures: () => void = () => undefined;

describe('edit runner robustness', () => {
  beforeEach(() => {
    resetCore();
    failures = [];
    stopFailures = onEditFailure((failure) => failures.push(failure));
  });
  afterEach(async () => {
    stopFailures();
    await whenIdle();
    resetCore();
  });

  it('undo of a close opens the parked source again and replays its edits (PF-18)', async () => {
    const { source, target, doc } = await openFixture('simple-text.pdf');
    await createAnnotations(target(), [text(700, 'Kept')]);
    await whenIdle();
    expect(appliedEditIds(source)).toHaveLength(1);
    const service = getEngineService();
    model().closeDocument(doc as never);
    await vi.waitFor(() => {
      expect(service.isParked(source)).toBe(true);
    });
    // The engine document is gone, and with it what was applied to it.
    expect(appliedEditIds(source)).toEqual([]);
    model().undo();
    await vi.waitFor(() => {
      expect(appliedEditIds(source)).toHaveLength(1);
    });
    await whenIdle();
    expect(service.isParked(source)).toBe(false);
    const list = await readAnnotations(source, 0);
    expect(list).toHaveLength(1);
    const bitmap = await service.renderPage({
      sourceId: source,
      index: 0,
      rotation: 0,
      bucket: 0.25,
      priority: 3,
    });
    expect(bitmap.ok).toBe(true);
  });

  it('a source parked during a replay records nothing, so the next replay is not skipped (PF-18)', async () => {
    const { source, target, doc } = await openFixture('simple-text.pdf');
    await createAnnotations(target(), [text(700, 'Kept')]);
    await createAnnotations(target(), [text(600, 'Redone')]);
    await whenIdle();
    model().undo();
    await whenIdle();
    expect(appliedEditIds(source)).toHaveLength(1);
    const service = getEngineService();
    // Redo replays the second edit; once the engine has executed it, the document closes and
    // its source is parked, before the replay records its state.
    const { editor } = await engineContext();
    const create = editor.createAnnotation.bind(editor);
    const spy = vi.spyOn(editor, 'createAnnotation').mockImplementationOnce(async (...args) => {
      const created = await create(...args);
      model().closeDocument(doc as never);
      await service.park(source);
      return created;
    });
    model().redo();
    await whenIdle();
    spy.mockRestore();
    expect(service.isParked(source)).toBe(true);
    // Neither edit: the engine document holding them is gone.
    expect(appliedEditIds(source)).toEqual([]);
    // Undoing the close opens the source again, and the next replay applies both edits.
    model().undo();
    await vi.waitFor(() => {
      expect(appliedEditIds(source)).toHaveLength(2);
    });
    await whenIdle();
    expect(service.isParked(source)).toBe(false);
    expect(await readAnnotations(source, 0)).toHaveLength(2);
  });

  it('a save right after undo waits for the engine to follow the model', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    await createAnnotations(
      target(),
      Array.from({ length: 30 }, (_, i) => text(700 - i * 20, `A${String(i)}`)),
    );
    model().undo();
    expect(await savedCount(source)).toBe(0);
    expect(model().workspace.engineEdits).toHaveLength(0);
  });

  it('a save while an action is queued includes the action whole or not at all', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    await createAnnotations(target(), [text(500, 'A')]);
    const pending = createAnnotations(
      target(),
      Array.from({ length: 20 }, (_, i) => text(700 - i * 20, `B${String(i)}`)),
    );
    const count = savedCount(source);
    await pending;
    // The save was queued after the pending action: it sees all 21.
    expect(await count).toBe(21);
  });

  it('an action failing part-way reverts what it executed and adds no history', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const a = (await createAnnotations(target(), [text(500, 'A')]))?.[0];
    const b = (await createAnnotations(target(), [text(400, 'B')]))?.[0];
    if (!a || !b) throw new Error('not created');
    const before = entries();
    let failure: unknown;
    await updateAnnotations(
      target(),
      [a.id, b.id],
      (x) => (x.kind === 'free-text' ? { ...x, text: x.id === a.id ? 'A2' : 'B中' } : x),
      { action: 'text' },
    ).catch((error: unknown) => {
      failure = error;
    });
    expect(failure).toBeDefined();
    expect(entries()).toBe(before);
    const texts = (await readAnnotations(source, 0)).map((x) =>
      x.kind === 'free-text' ? x.text : '',
    );
    expect(texts.sort()).toEqual(['A', 'B']);
    expect(failures).toEqual(['action']);
  });

  it('a replay the engine refuses is not recorded as applied', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const created = (await createAnnotations(target(), [text(500, 'A')]))?.[0];
    if (!created) throw new Error('not created');
    const createEdit = model().workspace.engineEdits[0]?.id;
    // Someone removes it behind the runner's back: undoing the create cannot delete it.
    await (await getEngineService().editor()).deleteAnnotation(source, 0, created.id);
    model().undo();
    await whenIdle();
    expect(appliedEditIds(source)).toEqual([createEdit]);
    expect(failures).toEqual(['replay']);
  });

  it('an action overtaken by an undo is dropped instead of committed', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    const a = (await createAnnotations(target(), [text(500, 'A')]))?.[0];
    const b = (await createAnnotations(target(), [text(400, 'B')]))?.[0];
    if (!a || !b) throw new Error('not created');
    const labelsBefore = labels();
    const moved = await updateAnnotations(
      target(),
      [a.id],
      (x) => {
        // Mod+Z while the drag's update is on its way to the engine.
        model().undo();
        return { ...x, rect: { ...x.rect, x: x.rect.x + 50 } };
      },
      { action: 'move' },
    );
    await whenIdle();
    expect(moved).toBeUndefined();
    // The undo stands (B gone, redo available) and A did not move.
    expect(labels()).toEqual(labelsBefore);
    expect(model().history.future).toHaveLength(1);
    const list = await readAnnotations(source, 0);
    expect(list.map((x) => x.id)).toEqual([a.id]);
    expect(list[0]?.rect.x).toBeCloseTo(a.rect.x, 1);
  });

  it('dirty sources follow the edits the engine holds', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    await createAnnotations(target(), [text(500, 'A')]);
    expect(model().dirtySources.has(source)).toBe(true);
    model().undo();
    await whenIdle();
    expect(model().dirtySources.has(source)).toBe(false);
  });

  it('forgets a source when the engine closes it', async () => {
    const { source, target } = await openFixture('simple-text.pdf');
    await createAnnotations(target(), [text(500, 'A')]);
    annotationStore.getState().ensurePage(source, 0);
    await vi.waitFor(() => {
      expect(annotationStore.getState().pages[pageKey(source, 0)]?.annotations).toHaveLength(1);
    });
    await getEngineService().close(source);
    expect(appliedEditIds(source)).toEqual([]);
    expect(annotationStore.getState().pages[pageKey(source, 0)]).toBeUndefined();
    expect(annotationStore.getState().selection).toBeNull();
    expect(getEngineService().pageRevision(source, 0)).toBe(0);
  });
});
