/**
 * The last moments of a page (PF-39), with the real engine and the real IndexedDB: an action the
 * engine has not answered yet when the page is left is there after a restart, once and in its
 * order, as an ordinary step that can be undone. The page's end is made at the storage: what the
 * leave wrote in its own task is all that lands. The writer's part: writer.test.ts.
 */
import type { DocumentId, SourceId } from '@pdf-editor/document-model';
import type { Annotation, InkAnnotation, NewAnnotation } from '@pdf-editor/engine';
import { EngineError, imageEditError, textEditError } from '@pdf-editor/engine/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  appendInkPath,
  commitErase,
  createAnnotations,
  deleteAnnotations,
  removeLastInkPath,
  replaceWithShape,
  updateAnnotations,
} from '../annotations/actions';
import { annotationStore, type PageTarget } from '../annotations/annotation-store';
import {
  editAnnotationId,
  readAnnotations,
  registerEditPreparer,
  runExclusive,
  wakeDocument,
  whenIdle,
} from '../annotations/edit-runner';
import { openFixture, resetCore } from '../annotations/test-page';
import { getEngineService } from '../engine';
import { deleteImage, replaceImage, transformImage } from '../images/actions';
import { listPageImages } from '../images/page-images';
import { isInFile } from '../save/saved-marks';
import {
  commitParagraphEdit,
  commitParagraphMove,
  commitParagraphStyle,
  commitRunEdit,
  typedParagraph,
  typedRun,
} from '../text-edit/commit';
import { TextEditPages } from '../text-edit/pages';
import { replaceAll } from '../text-edit/replace';
import { insertText } from '../text-edit/paragraph-model';
import {
  checkRun,
  openParagraphSession,
  openRunSession,
  paragraphCommitPlan,
  type ParagraphSession,
  runCommitPlan,
  setRunText,
  updateParagraph,
} from '../text-edit/session';
import { workspaceStore } from '../workspace/workspace-store';
import { dropRefused } from './refused';
import type { RestoreOptions } from './restore';
import { openSession, type Session } from './session';
import { openSessionStorage, SESSION_DB_NAME, type SessionStorage } from './storage';
import { TAB_ID_KEY } from './tabs';
import { beginClosing, beginTyping } from './under-way';

const model = () => workspaceStore.getState();
const label = () => 'edit';

let dbName: string;
let storage: SessionStorage;
const sessions: Session[] = [];

async function load(): Promise<Session> {
  const opened = await openSessionStorage({ name: dbName });
  if (!opened.ok) throw new Error(`IndexedDB unavailable: ${opened.reason}`);
  storage = opened.storage;
  // Nothing writes by itself in time: only a flush or a leave does.
  const session = await openSession({ storage, debounceMs: 60_000 });
  sessions.push(session);
  return session;
}

/** The person leaves; `pagehide`, or only hidden, as a phone does before it kills the page. */
function leave(how: 'pagehide' | 'hidden' = 'pagehide'): void {
  if (how === 'pagehide') {
    globalThis.dispatchEvent(new Event('pagehide'));
    return;
  }
  const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  state.mockRestore();
}

/**
 * The page goes: nothing it writes from here on lands. The browser empties the microtasks after the
 * leave's listeners, and no more; no request is answered.
 */
async function dies(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  vi.spyOn(storage, 'commit').mockResolvedValue(undefined);
  vi.spyOn(storage, 'commitNow').mockResolvedValue(undefined);
  vi.spyOn(storage, 'putView').mockResolvedValue(true);
}

/** A new page load on what is stored; `first` is the session of the page that went. */
async function restart(first: Session, options?: RestoreOptions, before?: () => Promise<void>) {
  await whenIdle();
  await first.stop();
  resetCore();
  const second = await load();
  await before?.();
  return { second, outcome: await second.restore(first.tabId, options) };
}

const ink = (x: number, more: Partial<NewAnnotation> = {}): NewAnnotation =>
  ({
    kind: 'ink',
    pageIndex: 0,
    rect: { x: x - 2, y: 598, width: 54, height: 14 },
    paths: [
      [
        { x, y: 600 },
        { x: x + 50, y: 610 },
      ],
    ],
    widths: [[2, 2]],
    strokeWidth: 2,
    color: '#112233',
    opacity: 1,
    ...more,
  }) as NewAnnotation;

const PATH = {
  path: [
    { x: 100, y: 640 },
    { x: 150, y: 650 },
  ],
  widths: [2, 2],
};

/** The marks of the first page as they look: without their times, and `id`s only on request. */
async function marks(source: SourceId, ids = true): Promise<unknown[]> {
  return (await readAnnotations(source, 0)).map(({ modified: _when, id, ...mark }) =>
    ids ? { id, ...mark } : mark,
  );
}

async function shownMarks(target: PageTarget): Promise<readonly Annotation[]> {
  // As the reader lists the marks of a page it shows.
  await annotationStore.getState().reloadPage(target.source, target.pageIndex);
  return readAnnotations(target.source, target.pageIndex);
}

async function pageText(source: SourceId): Promise<string> {
  const text = await getEngineService().getPageText(source, 0);
  if (!text.ok) throw new Error(text.error.message);
  return text.value.map((run) => run.text).join(' ');
}

describe('the last moments', { timeout: 40_000 }, () => {
  beforeAll(() => {
    resetCore();
  });
  beforeEach(() => {
    dbName = `${SESSION_DB_NAME}-test-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    sessionStorage.removeItem(TAB_ID_KEY);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await whenIdle();
    for (const session of sessions.splice(0)) await session.stop();
    resetCore();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(dbName);
      req.onsuccess = req.onerror = req.onblocked = resolve;
    });
  });

  // Each kind of mark edit: what it starts from, and the action.
  const kinds: Record<
    string,
    {
      from?: readonly NewAnnotation[];
      act: (target: PageTarget, ids: string[]) => Promise<unknown>;
    }
  > = {
    'a stroke': { act: (target) => createAnnotations(target, [ink(100)]) },
    'a second stroke of an open ink': {
      from: [ink(100)],
      act: (target, [id]) =>
        appendInkPath(target, () => Promise.resolve(id), PATH, {
          inkId: id ?? '',
          coalesceKey: 'burst',
          label: () => ({ kind: 'burst', page: 1, strokes: 2 }),
        }),
    },
    'the last stroke taken back': {
      from: [
        ink(100, {
          paths: [...(ink(100) as InkAnnotation).paths, PATH.path],
          widths: [
            [2, 2],
            [2, 2],
          ],
        }),
      ],
      act: (target, [id]) =>
        removeLastInkPath(target, () => Promise.resolve(id), {
          inkId: id ?? '',
          coalesceKey: 'burst',
          label: () => ({ kind: 'burst', page: 1, strokes: 1 }),
        }),
    },
    'marks recoloured': {
      from: [ink(100), ink(200)],
      act: (target, ids) =>
        updateAnnotations(target, ids, (a) => ({ ...a, color: '#AA0000' }), {
          action: 'color',
        }),
    },
    'marks deleted': {
      from: [ink(100), ink(200)],
      act: (target, ids) => deleteAnnotations(target, ids.slice(0, 1)),
    },
    'a stroke that becomes a shape': {
      from: [ink(100)],
      act: (target, [id]) =>
        replaceWithShape(
          target,
          id ?? '',
          {
            kind: 'square',
            pageIndex: 0,
            rect: { x: 90, y: 590, width: 80, height: 40 },
            color: '#112233',
            opacity: 1,
            strokeWidth: 2,
          },
          'square',
          'shape',
        ),
    },
    'marks erased': {
      from: [ink(100), ink(300)],
      act: (target) =>
        commitErase(
          target,
          {
            points: [
              { x: 125, y: 590 },
              { x: 125, y: 620 },
            ],
            radius: 4,
          },
          'stroke',
        ),
    },
  };
  for (const [what, { from, act }] of Object.entries(kinds)) {
    it(`keeps ${what} the engine has not answered`, async () => {
      const first = await load();
      const doc = await openFixture('simple-text.pdf');
      const target = doc.target(0);
      if (from) await createAnnotations(target, from);
      const ids = (await shownMarks(target)).map((a) => a.id);
      const steps = model().history.past.length;
      const before = await marks(target.source);
      await first.flush();

      const done = act(target, ids);
      leave('hidden');
      await dies();
      await done;
      await whenIdle();
      // A mark made takes another id than the one the leave gave it.
      const live = await marks(target.source, false);
      expect(live).not.toEqual(before);
      // An ordinary undo on the page that went (none of it is kept): a deleted mark returns on top.
      model().undo();
      await whenIdle();
      const undone = await marks(target.source);
      expect(undone).toHaveLength(before.length);
      expect(undone).toEqual(expect.arrayContaining(before));

      const { outcome, second } = await restart(first);
      expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [] });
      expect(await marks(target.source, false)).toEqual(live);
      expect(model().history.past.length).toBe(steps + 1);
      // Kept, not saved.
      expect(isInFile(model().workspace, model().workspace.documentOrder[0] as DocumentId)).toBe(
        false,
      );
      expect(second.shouldWarnBeforeUnload()).toBe(true);
      model().undo();
      await whenIdle();
      expect(await marks(target.source)).toEqual(undone);
    });
  }

  const texts: Record<string, (pages: TextEditPages, source: SourceId) => Promise<unknown>> = {
    'a line edited': async (pages, source) => {
      const run = (await pages.pageRuns(source, 0)).find((r) => r.text.includes('PAGE 1'));
      if (!run) throw new Error('no run');
      const typed = setRunText(openRunSession(run, pages.revision(source, 0)), 'PAGE 1 EDITED');
      const plan = runCommitPlan(typed, await checkRun(pages, typed));
      if (plan.kind !== 'commit') throw new Error('no commit');
      return () => commitRunEdit(run, plan.range, plan.fit, label);
    },
    'a paragraph edited': async (pages, source) => {
      const block = (await pages.pageParagraphs(source, 0))[0];
      if (!block) throw new Error('no paragraph');
      const text = `Written ${block.text}`;
      return () =>
        commitParagraphEdit({ ref: block.ref, text, caretSpan: { start: 0, end: 8 } }, label);
    },
    'a paragraph moved': async (pages, source) => {
      const block = (await pages.pageParagraphs(source, 0))[0];
      if (!block) throw new Error('no paragraph');
      return () =>
        commitParagraphMove(block, pages.revision(source, 0), { dx: 12, dy: -20 }, label);
    },
    'a paragraph in bold': async (pages, source) => {
      const block = (await pages.pageParagraphs(source, 0))[0];
      if (!block) throw new Error('no paragraph');
      return () => commitParagraphStyle(block, { bold: true }, label);
    },
  };
  for (const [what, ready] of Object.entries(texts)) {
    it(`keeps ${what}, not answered yet`, async () => {
      const first = await load();
      const { source } = await openFixture('simple-text.pdf');
      await first.flush();
      const pages = new TextEditPages(getEngineService());
      const look = async () => {
        const read = new TextEditPages(getEngineService());
        const runs = await read.pageRuns(source, 0);
        read.dispose();
        return runs.map((r) => ({ text: r.text, box: r.lineBox, mode: r.renderMode }));
      };
      const before = await look();
      const act = (await ready(pages, source)) as () => Promise<{ ok: boolean }>;
      const done = act();
      leave();
      await dies();
      expect(await done).toMatchObject({ ok: true });
      const live = await look();
      expect(live).not.toEqual(before);
      pages.dispose();

      const { outcome } = await restart(first);
      expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [] });
      expect(await look()).toEqual(live);
      model().undo();
      await whenIdle();
      expect(await look()).toEqual(before);
    });
  }

  for (const what of ['moved', 'deleted', 'replaced'] as const) {
    it(`keeps a picture ${what}, not answered yet`, async () => {
      const first = await load();
      const doc = await openFixture('images.pdf');
      const target = doc.target(0);
      await first.flush();
      const look = async () =>
        (await listPageImages(target.source, 0)).map((i) =>
          i.kind === 'object'
            ? { box: i.bounds, size: [i.image.pixelWidth, i.image.pixelHeight] }
            : i,
        );
      const image = (await listPageImages(target.source, 0))[0];
      if (!image) throw new Error('no image');
      const before = await look();
      const canvas = new OffscreenCanvas(20, 10);
      canvas.getContext('2d');
      const png = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
      const done =
        what === 'moved'
          ? transformImage(target, image, { ...image.bounds, x: image.bounds.x + 30 })
          : what === 'deleted'
            ? deleteImage(target, image)
            : replaceImage(target, image, png);
      // A replacement is read and checked first: under way from then on.
      if (what === 'replaced')
        await vi.waitFor(() => expect(first.shouldWarnBeforeUnload()).toBe(true));
      leave();
      await dies();
      expect(await done).toMatchObject({ ok: true });
      const live = await look();
      expect(live).not.toEqual(before);
      const { outcome } = await restart(first);
      expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [] });
      expect(await look()).toEqual(live);
    });
  }

  it('asks before it leaves a replace-all, which only the engine can tell', async () => {
    const first = await load();
    const { source } = await openFixture('simple-text.pdf');
    await first.flush();
    const pages = new TextEditPages(getEngineService());
    expect(first.shouldWarnBeforeUnload()).toBe(false);
    const done = replaceAll(pages, [{ source, pageIndex: 0 }], 'PAGE', 'SIDE', {
      matchCase: true,
      wholeWord: false,
    });
    expect(first.shouldWarnBeforeUnload()).toBe(true);
    await done;
    pages.dispose();
    expect(await pageText(source)).toContain('SIDE');
  });

  it('two in flight come back in their order', async () => {
    const first = await load();
    const target = (await openFixture('simple-text.pdf')).target(0);
    await first.flush();
    const one = createAnnotations(target, [ink(100, { id: 'one' })]);
    const two = updateAnnotations(target, ['one'], (a) => ({ ...a, color: '#AA0000' }), {
      action: 'color',
    });
    leave();
    await dies();
    await Promise.all([one, two]);
    const { outcome } = await restart(first);
    expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [] });
    expect(await marks(target.source)).toMatchObject([{ id: 'one', color: '#AA0000' }]);
    model().undo();
    await whenIdle();
    expect(await marks(target.source)).toMatchObject([{ id: 'one', color: '#112233' }]);
    model().undo();
    await whenIdle();
    expect(await marks(target.source)).toEqual([]);
  });

  it('an undo pressed while one is in flight leaves it out', async () => {
    const first = await load();
    const target = (await openFixture('simple-text.pdf')).target(0);
    await createAnnotations(target, [ink(100, { id: 'earlier' })]);
    await first.flush();
    const running = createAnnotations(target, [ink(200)]);
    model().undo();
    leave();
    await dies();
    await running;
    await restart(first);
    expect(await marks(target.source)).toEqual([]);
    model().redo();
    await whenIdle();
    expect(await marks(target.source)).toMatchObject([{ id: 'earlier' }]);
  });

  it('is there once when the page comes back and goes on', async () => {
    const first = await load();
    const target = (await openFixture('simple-text.pdf')).target(0);
    await first.flush();
    const steps = model().history.past.length;
    const done = createAnnotations(target, [ink(100, { id: 'one' })]);
    leave();
    await done;
    // The page lived; the ordinary write replaces what the leave wrote.
    await first.flush();
    await dies();
    await restart(first);
    expect(await marks(target.source)).toMatchObject([{ id: 'one' }]);
    expect(model().history.past.length).toBe(steps + 1);
    // Taken by the engine: no longer one that a restore may drop.
    expect(model().workspace.engineEdits[0]?.inverse).toBeDefined();
  });

  it('one the engine refuses is dropped and said; what came before and after stands', async () => {
    const first = await load();
    const target = (await openFixture('simple-text.pdf')).target(0);
    await createAnnotations(target, [ink(100, { id: 'before' })]);
    await first.flush();
    const refused = createAnnotations(target, [ink(200, { id: 'refused' })]);
    const after = createAnnotations(target, [ink(300, { id: 'after' })]);
    leave();
    await dies();
    await Promise.all([refused, after]);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const off = registerEditPreparer('annotation.create', (edit) =>
      (edit.payload as { annotation: { id: string } }).annotation.id === 'refused'
        ? Promise.reject(new EngineError('unsupported', 'refused'))
        : Promise.resolve(edit),
    );
    try {
      const { outcome } = await restart(first);
      const [id] = model().workspace.documentOrder;
      expect(outcome).toMatchObject({ ok: true, restored: [id], replayFailed: [], refused: [id] });
    } finally {
      off();
    }
    expect(await marks(target.source)).toMatchObject([{ id: 'before' }, { id: 'after' }]);
    model().undo();
    await whenIdle();
    expect(await marks(target.source)).toMatchObject([{ id: 'before' }]);
  });

  /** An erase right across the strokes `ink(100)` draws. */
  const eraseAt100 = (target: PageTarget) =>
    commitErase(
      target,
      {
        points: [
          { x: 125, y: 590 },
          { x: 125, y: 620 },
        ],
        radius: 4,
      },
      'stroke',
    );

  /** A stroke kept by a leave and brought back by a restart, on the page as the reader lists it. */
  async function broughtBack(): Promise<{ session: Session; target: PageTarget }> {
    const first = await load();
    const target = (await openFixture('simple-text.pdf')).target(0);
    await first.flush();
    const done = createAnnotations(target, [ink(100, { id: 'kept' })]);
    leave();
    await dies();
    await done;
    const { second } = await restart(first);
    await shownMarks(target);
    return { session: second, target };
  }

  /** What `act`, left before the engine answers, comes to: as the page shows it and as restored. */
  async function leftDuring(session: Session, target: PageTarget, act: () => Promise<unknown>) {
    const done = act();
    leave();
    await dies();
    await done;
    await whenIdle();
    const live = await marks(target.source, false);
    const { outcome } = await restart(session);
    expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [] });
    expect(await marks(target.source, false)).toEqual(live);
    return live;
  }

  const recoloured = (target: PageTarget, id: string) =>
    updateAnnotations(target, [id], (a) => ({ ...a, color: '#AA0000' }), { action: 'color' });
  const moved = (target: PageTarget, id: string) =>
    updateAnnotations(target, [id], () => ({ ...ink(300), id }), { action: 'move' });

  it('a mark kept by an earlier leave stays where it was moved since', async () => {
    const { session, target } = await broughtBack();
    await moved(target, 'kept');
    await shownMarks(target);
    await session.flush();
    const live = await leftDuring(session, target, () => recoloured(target, 'kept'));
    expect(live).toMatchObject([{ color: '#AA0000', paths: [[{ x: 300 }, {}]] }]);
  });

  it('a mark kept by an earlier leave and deleted since is not erased again', async () => {
    const { session, target } = await broughtBack();
    await deleteAnnotations(target, ['kept']);
    await createAnnotations(target, [ink(100)]);
    await shownMarks(target);
    await session.flush();
    expect(await leftDuring(session, target, () => eraseAt100(target))).toEqual([]);
  });

  it('a mark kept by an earlier leave is not dropped when a later replay fails', async () => {
    const { session, target } = await broughtBack();
    await session.flush();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const off = registerEditPreparer('annotation.create', () =>
      Promise.reject(new Error('failed')),
    );
    const { outcome } = await restart(session);
    off();
    const [id] = model().workspace.documentOrder;
    expect(outcome).toMatchObject({ ok: true, replayFailed: [id], refused: [] });
    expect(model().workspace.engineEdits).toHaveLength(1);
    expect(target.source).toBe(model().workspace.engineEdits[0]?.source);
  });

  it('a change made right after an undo starts from what the undo left', async () => {
    const first = await load();
    const target = (await openFixture('simple-text.pdf')).target(0);
    await createAnnotations(target, [ink(100, { id: 'one' })]);
    await moved(target, 'one');
    await shownMarks(target);
    await first.flush();
    model().undo();
    const live = await leftDuring(first, target, () => recoloured(target, 'one'));
    expect(live).toMatchObject([{ color: '#AA0000', paths: [[{ x: 100 }, {}]] }]);
  });

  it('a change made before the page is listed again after an undo does too', async () => {
    const first = await load();
    const target = (await openFixture('simple-text.pdf')).target(0);
    await createAnnotations(target, [ink(100)]);
    await createAnnotations(target, [ink(100, { id: 'undone' })]);
    await shownMarks(target);
    await first.flush();
    model().undo();
    await whenIdle();
    expect(await leftDuring(first, target, () => eraseAt100(target))).toEqual([]);
  });

  it('a refused edit leaves the undo steps of the other documents alone', async () => {
    const first = await load();
    const a = await openFixture('simple-text.pdf');
    const b = await openFixture('images.pdf');
    await createAnnotations(a.target(0), [ink(100, { id: 'in-a' })]);
    await first.flush();
    const done = createAnnotations(b.target(0), [ink(200, { id: 'refused' })]);
    leave();
    await dies();
    await done;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // A document is chosen while the marks are still being replayed.
    const off = registerEditPreparer('annotation.create', (edit) => {
      if (edit.source === a.source) model().focusDocument(b.doc as DocumentId);
      return edit.source === b.source
        ? Promise.reject(new EngineError('unsupported', 'refused'))
        : Promise.resolve(edit);
    });
    const { outcome } = await restart(first);
    off();
    expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [b.doc] });
    expect(model().history.past).toEqual([]);
    expect(model().workspace.activeDocument).toBe(b.doc);
    model().focusDocument(a.doc as DocumentId);
    expect(model().history.past).toHaveLength(1);
    model().undo();
    await whenIdle();
    expect(await marks(a.source)).toEqual([]);
  });

  // What the engine says as it is asked for an edit it never had, and whether the edit goes for it.
  const answers: readonly (readonly [string, () => Error, 'dropped' | 'kept'])[] = [
    ['the bundled font cannot be fetched', () => new EngineError('font-load', 'HTTP 503'), 'kept'],
    ['the memory is full', () => new EngineError('out-of-memory', 'full'), 'kept'],
    ['the worker is gone', () => new EngineError('aborted', 'destroyed'), 'kept'],
    ['nobody knows why', () => new EngineError('internal', 'createAnnotation failed'), 'kept'],
    ['something else throws', () => new TypeError('Failed to fetch'), 'kept'],
    ['it cannot write it', () => new EngineError('unsupported', 'no glyph'), 'dropped'],
    ['the mark is not there', () => new EngineError('not-found', 'no such mark'), 'dropped'],
    ['the text is not there', () => textEditError('stale-run', 'moved'), 'dropped'],
    ['the picture is not there', () => imageEditError('stale-image', 'moved'), 'dropped'],
  ];
  for (const [why, error, end] of answers) {
    it(`a text box is ${end} when ${why}`, async () => {
      const first = await load();
      const target = (await openFixture('simple-text.pdf')).target(0);
      await first.flush();
      const box: NewAnnotation = {
        kind: 'free-text',
        pageIndex: 0,
        rect: { x: 100, y: 600, width: 120, height: 20 },
        text: 'Kept words',
        fontSize: 12,
        fontFamily: 'helvetica',
        bundledFace: true,
        color: '#000000',
        opacity: 1,
      };
      const done = createAnnotations(target, [box]);
      leave();
      await dies();
      await done;
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const off = registerEditPreparer('annotation.create', () => Promise.reject(error()));
      const { outcome, second } = await restart(first);
      const [id] = model().workspace.documentOrder;
      off();
      expect(outcome).toMatchObject(
        end === 'kept'
          ? { ok: true, replayFailed: [id], refused: [] }
          : { ok: true, replayFailed: [], refused: [id] },
      );
      // At the next start there is nothing in the way.
      await second.flush();
      expect((await restart(second)).outcome).toMatchObject({ replayFailed: [], refused: [] });
      expect(await marks(target.source)).toMatchObject(
        end === 'kept' ? [{ kind: 'free-text', text: 'Kept words' }] : [],
      );
    });
  }

  it('a try that failed half way does not make the next one a refusal', async () => {
    const { first, a } = await twoLeft('a');
    const id = a.doc as DocumentId;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let tries = 0;
    const off = registerEditPreparer('annotation.create', (edit) => {
      if (editAnnotationId(edit) !== 'in-flight') return Promise.resolve(edit);
      tries += 1;
      return Promise.reject(new EngineError(tries === 1 ? 'out-of-memory' : 'not-found', 'no'));
    });
    try {
      await restart(first, { quiet: true });
      expect(await wakeDocument(id)).toEqual({ ok: false, code: 'not-replayed' });
      expect(await wakeDocument(id)).toEqual({ ok: false, code: 'not-replayed' });
      expect(tries).toBeGreaterThan(1);
      expect(await dropRefused([id])).toEqual({ refused: [], replayFailed: [id] });
    } finally {
      off();
    }
  });

  /** Two documents, `a` with a stroke; another one is in flight in `b`, which is in view, as the page goes. */
  async function twoLeft(inFlight: 'a' | 'b', marked = true) {
    const first = await load();
    const a = await openFixture('simple-text.pdf');
    if (marked) await createAnnotations(a.target(0), [ink(100, { id: 'in-a' })]);
    const b = await openFixture('images.pdf');
    await first.flush();
    const target = (inFlight === 'a' ? a : b).target(0);
    const done = createAnnotations(target, [ink(200, { id: 'in-flight' })]);
    leave();
    await dies();
    await done;
    model().focusDocument(b.doc as DocumentId);
    return { first, a, b };
  }
  /** The engine refuses the mark that was in flight; returns how to stop. */
  const refuseInFlight = () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    return registerEditPreparer('annotation.create', (edit) =>
      (edit.payload as { annotation: { id: string } }).annotation.id === 'in-flight'
        ? Promise.reject(new EngineError('unsupported', 'refused'))
        : Promise.resolve(edit),
    );
  };
  const idsIn = (source: SourceId) =>
    readAnnotations(source, 0).then((all) => all.map((m) => m.id));

  it('an edit in flight beside a document not opened since the start: both come back whole', async () => {
    const { first, a, b } = await twoLeft('b');
    const { second } = await restart(first, { quiet: true });
    expect(getEngineService().isAsleep(a.source)).toBe(true);
    expect(await idsIn(b.source)).toEqual(['in-flight']);
    // Again, with the other one never opened: its edits are only in the history.
    const done = createAnnotations(b.target(0), [ink(300, { id: 'later' })]);
    leave();
    await dies();
    await done;
    const { outcome } = await restart(second, { quiet: true });
    expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [] });
    expect(getEngineService().isAsleep(a.source)).toBe(true);
    expect(await idsIn(b.source)).toEqual(['in-flight', 'later']);
    expect(await wakeDocument(a.doc as DocumentId)).toEqual({ ok: true });
    expect(await idsIn(a.source)).toEqual(['in-a']);
  });

  it('one of a document that is not opened yet is not taken for refused', async () => {
    const { first, a } = await twoLeft('a', false);
    await restart(first, { quiet: true });
    expect(await dropRefused([a.doc as DocumentId])).toEqual({ refused: [], replayFailed: [] });
    // Nor is it opened to find out.
    expect(getEngineService().isAsleep(a.source)).toBe(true);
    expect(await wakeDocument(a.doc as DocumentId)).toEqual({ ok: true });
    expect(await idsIn(a.source)).toEqual(['in-flight']);
  });

  it('one refused as its document is opened late is dropped then', async () => {
    const { first, a } = await twoLeft('a');
    const id = a.doc as DocumentId;
    const off = refuseInFlight();
    try {
      await restart(first, { quiet: true });
      const edits = () => model().workspace.engineEdits.map((edit) => editAnnotationId(edit));
      expect(await wakeDocument(id)).toEqual({ ok: false, code: 'not-replayed' });
      expect(await dropRefused([id])).toEqual({ refused: [id], replayFailed: [] });
      expect(edits()).toEqual(['in-a']);
      // Whole again, so its bytes may leave.
      expect(
        await runExclusive(
          () => idsIn(a.source),
          () => [a.source],
        ),
      ).toEqual(['in-a']);
    } finally {
      off();
    }
  });

  it('one refused as its session joins what is open leaves the marks that came with it', async () => {
    const { first, a, b } = await twoLeft('a');
    const off = refuseInFlight();
    try {
      const { outcome } = await restart(first, { join: true }, async () => {
        await openFixture('markdown-source.pdf');
      });
      expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [a.doc] });
      expect(model().workspace.documentOrder).toHaveLength(3);
      expect(model().workspace.documentOrder).toEqual(expect.arrayContaining([a.doc, b.doc]));
      expect(await idsIn(a.source)).toEqual(['in-a']);
    } finally {
      off();
    }
  });

  /** The first paragraph of the page open, with `text` typed at its start. */
  async function typedInto(source: SourceId, text: string): Promise<ParagraphSession> {
    const pages = new TextEditPages(getEngineService());
    const block = (await pages.pageParagraphs(source, 0))[0];
    if (!block) throw new Error('no paragraph');
    const opened = await openParagraphSession(pages, block, pages.revision(source, 0), {
      caret: 0,
    });
    pages.dispose();
    if (!opened.ok) throw new Error('not opened');
    return updateParagraph(opened.session, (state) => insertText(state, text));
  }

  it('the words in an open paragraph are on the page after a restart, as one step', async () => {
    const first = await load();
    const { source } = await openFixture('simple-text.pdf');
    const before = await pageText(source);
    const session = await typedInto(source, 'Typed ');
    await first.flush();
    expect(first.shouldWarnBeforeUnload()).toBe(false);
    const end = beginTyping(() => typedParagraph(session));
    // Not on the device yet, and typing alone writes nothing.
    expect(first.shouldWarnBeforeUnload()).toBe(true);
    leave('hidden');
    await dies();
    end();
    const { outcome } = await restart(first);
    expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [] });
    expect(await pageText(source)).toContain('Typed ');
    model().undo();
    await whenIdle();
    expect(await pageText(source)).toBe(before);
  });

  it('a style given while the paragraph is open comes before its words', async () => {
    const first = await load();
    const { source } = await openFixture('simple-text.pdf');
    const session = await typedInto(source, 'Typed ');
    await first.flush();
    const end = beginTyping(() => typedParagraph(session));
    const done = commitParagraphStyle(session.block, { bold: true }, label);
    leave();
    await dies();
    end();
    expect(await done).toMatchObject({ ok: true });
    const { outcome } = await restart(first);
    expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [] });
    expect(await pageText(source)).toContain('Typed ');
    expect(model().workspace.engineEdits).toHaveLength(2);
  });

  it('the words in an open line are too, before the engine has checked them', async () => {
    const first = await load();
    const { source } = await openFixture('simple-text.pdf');
    await first.flush();
    const pages = new TextEditPages(getEngineService());
    const run = (await pages.pageRuns(source, 0)).find((r) => r.text.includes('PAGE 1'));
    if (!run) throw new Error('no run');
    const open = setRunText(openRunSession(run, pages.revision(source, 0)), 'PAGE 1 TYPED');
    pages.dispose();
    const end = beginTyping(() => typedRun(open, undefined));
    leave();
    await dies();
    end();
    const { outcome } = await restart(first);
    expect(outcome).toMatchObject({ ok: true, replayFailed: [], refused: [] });
    expect(await pageText(source)).toContain('PAGE 1 TYPED');
  });

  it('text dropped or committed on a page that lived on is not kept again', async () => {
    const first = await load();
    const target = (await openFixture('simple-text.pdf')).target(0);
    const session = await typedInto(target.source, 'Typed ');
    await first.flush();
    const dropped = beginTyping(() => typedParagraph(session));
    leave();
    dropped();
    await first.flush();
    const [record] = await storage.manifests();
    expect(record?.text).not.toContain('Typed ');
    const committed = beginTyping(() => typedParagraph(session));
    leave();
    const plan = paragraphCommitPlan(session);
    if (plan.kind !== 'commit') throw new Error('no commit');
    const done = commitParagraphEdit(plan.edit, label);
    committed();
    expect(await done).toMatchObject({ ok: true });
    await first.flush();
    await dies();
    await restart(first);
    expect(model().workspace.engineEdits).toHaveLength(1);
    expect((await pageText(target.source)).split('Typed ')).toHaveLength(2);
  });

  it('asks before it leaves words that cannot be written', async () => {
    const first = await load();
    const { source } = await openFixture('simple-text.pdf');
    const session = await typedInto(source, '\u{1F9FF}');
    await first.flush();
    expect(first.shouldWarnBeforeUnload()).toBe(false);
    const end = beginTyping(() => typedParagraph(session));
    expect(first.shouldWarnBeforeUnload()).toBe(true);
    end();
    expect(first.shouldWarnBeforeUnload()).toBe(false);
  });

  it('a document on its way out stays closed, the others open with none shown', async () => {
    const first = await load();
    const a = await openFixture('simple-text.pdf');
    const b = await openFixture('images.pdf');
    await first.flush();
    const closed = beginClosing(b.doc as DocumentId);
    leave();
    await dies();
    closed();
    model().closeDocument(b.doc as DocumentId);
    await restart(first);
    expect(model().workspace.documentOrder).toEqual([a.doc]);
    expect(model().workspace.activeDocument).toBeUndefined();
  });

  it('the last document on its way out leaves nothing to bring back', async () => {
    const first = await load();
    const a = await openFixture('simple-text.pdf');
    await first.flush();
    beginClosing(a.doc as DocumentId);
    leave();
    await dies();
    const { outcome } = await restart(first);
    expect(outcome).toMatchObject({ ok: false, code: 'missing' });
  });
});
