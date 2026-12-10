/**
 * Pen bursts on the real engine (experience-redesign spec §6.4): strokes in quick succession
 * are one Ink and one undo step, a stroke after the pause, far away, on another page or with
 * another preset starts a new one, undo inside a burst removes one stroke, and what closes a
 * burst. The pause timer is injected (`fakeSchedule`): a test passes the pause by running it.
 * Ported from the old app; the join rule's own tests are the ink core's (`ink/bursts.test.ts`),
 * and the keyboard, blur and tool-mode wiring is the interface's (it calls `close` and
 * `undoStroke`).
 */
import type { Annotation, InkAnnotation } from '@pdf-editor/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEngineService } from '../engine';
import { INK_BURST_PAUSE_MS } from '../ink/bursts';
import type { Point } from '../ink/ink';
import { INK } from '../ink/palette';
import {
  createPenStore,
  DEFAULT_PEN_SETTINGS,
  PEN_PRESETS_STORAGE_KEY,
  type PenState,
  presetStyle,
} from '../ink/presets';
import { annotationStore, pageKey, type PageTarget } from './annotation-store';
import { createPenBursts, type PenBursts, type Schedule } from './bursts';
import { readAnnotations, whenIdle } from './edit-runner';
import { burstLabel, deleteLabel, wordLabel } from './labels';
import { labels, model, openFixture, resetCore } from './test-page';

/** A pause timer run by hand: `pass` fires what is due, as if the pause had passed. */
function fakeSchedule() {
  const timers = new Map<number, { run: () => void; ms: number }>();
  let next = 0;
  const schedule: Schedule = (run, ms) => {
    const id = ++next;
    timers.set(id, { run, ms });
    return () => timers.delete(id);
  };
  return {
    schedule,
    /** The delays of the timers set and not cancelled. */
    pending: () => [...timers.values()].map((t) => t.ms),
    pass: () => {
      const due = [...timers.values()];
      timers.clear();
      for (const t of due) t.run();
    },
  };
}

let pen: ReturnType<typeof createPenStore>;
let clock: ReturnType<typeof fakeSchedule>;
let bursts: PenBursts;

function start(): void {
  pen = createPenStore();
  clock = fakeSchedule();
  bursts = createPenBursts({ pen, schedule: clock.schedule });
}

const settings = (): PenState['settings'] => pen.getState().settings;

/** A 40 pt horizontal stroke from (x, y), user space, pressed and released at the given times. */
function stroke(target: PageTarget, x: number, y: number, downAt: number, upAt = downAt + 300) {
  const path: Point[] = Array.from({ length: 5 }, (_, i) => ({ x: x + i * 10, y: y + (i % 2) }));
  return bursts.commitStroke({
    target,
    path,
    widths: path.map((_, i) => 1 + i * 0.25),
    style: presetStyle(settings().presets[settings().active]),
    downAt,
    upAt,
  });
}

async function inks(target: PageTarget): Promise<InkAnnotation[]> {
  return (await readAnnotations(target.source, target.pageIndex)).filter(
    (a): a is InkAnnotation => a.kind === 'ink',
  );
}

const current = () => bursts.store.getState().burst;

beforeEach(() => {
  localStorage.removeItem(PEN_PRESETS_STORAGE_KEY);
  resetCore();
  start();
});

afterEach(async () => {
  vi.restoreAllMocks();
  bursts.dispose();
  await whenIdle();
  localStorage.removeItem(PEN_PRESETS_STORAGE_KEY);
  resetCore();
});

describe('burst labels', () => {
  const ink = (paths: number): Annotation => ({
    kind: 'ink',
    id: 'a',
    pageIndex: 0,
    rect: { x: 0, y: 0, width: 40, height: 10 },
    strokeWidth: 1.5,
    paths: Array.from({ length: paths }, (_, i) => [
      { x: 0, y: i },
      { x: 10, y: i },
    ]),
  });

  it('labels the history entry and a delete by the stroke count', () => {
    expect(wordLabel(burstLabel(1, 1))).toBe('create:ink:1');
    expect(wordLabel(burstLabel(1, 5))).toBe('burst:1:5');
    expect(wordLabel(deleteLabel([ink(3)]))).toBe('delete:ink:3');
    expect(wordLabel(deleteLabel([ink(1)]))).toBe('delete:ink:1');
  });
});

describe('bursts on the engine', () => {
  it('three quick strokes: one Ink with three paths and their widths, one undo step', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const page1 = target(0);
    const before = model().history.past.length;
    // Queued back to back, as fast writing does: the appends wait for the create.
    const saved = await Promise.all([
      stroke(page1, 100, 600, 1000),
      stroke(page1, 150, 600, 1500),
      stroke(page1, 200, 601, 2000),
    ]);
    expect(saved).toEqual([true, true, true]);
    const [ink, ...others] = await inks(page1);
    expect(others).toEqual([]);
    expect(ink?.paths).toHaveLength(3);
    expect(ink?.color?.toUpperCase()).toBe(INK.black);
    expect(ink?.strokeWidth).toBe(1.5);
    expect(model().history.past.length).toBe(before + 1);
    expect(model().history.present.label).toBe('burst:1:3');
    // The widths went with every path (ADR-0018), parallel to the paths.
    const sent = model()
      .workspace.engineEdits.filter((e) => e.kind === 'annotation.update')
      .at(-1)?.payload as { annotation: { paths: unknown[][]; widths?: number[][] } };
    expect(sent.annotation.widths?.map((w) => w.length)).toEqual(
      sent.annotation.paths.map((p) => p.length),
    );
    expect(current()?.paths).toBe(3);

    model().undo();
    await whenIdle();
    expect(await inks(page1)).toEqual([]);
    expect(current()).toBeNull();
    model().redo();
    await whenIdle();
    expect((await inks(page1)).map((a) => a.paths.length)).toEqual([3]);
  });

  it('three strokes in the window are one mark and one step; a fourth after the pause is a second', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const page1 = target(0);
    const before = model().history.past.length;
    expect(await stroke(page1, 100, 600, 1000, 1200)).toBe(true);
    expect(await stroke(page1, 150, 600, 1400, 1600)).toBe(true);
    expect(await stroke(page1, 200, 600, 1800, 2000)).toBe(true);
    expect((await inks(page1)).map((a) => a.paths.length)).toEqual([3]);
    expect(model().history.past.length).toBe(before + 1);
    // The pause timer runs from the last release, for N.
    expect(clock.pending()).toEqual([INK_BURST_PAUSE_MS]);
    clock.pass();
    expect(current()).toBeNull();
    expect(await stroke(page1, 250, 600, 2000 + INK_BURST_PAUSE_MS + 200)).toBe(true);
    expect((await inks(page1)).map((a) => a.paths.length)).toEqual([3, 1]);
    expect(model().history.past.length).toBe(before + 2);
  });

  it('a stroke after N + 200 ms is a second annotation and a second undo step', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const page1 = target(0);
    const before = model().history.past.length;
    await stroke(page1, 100, 600, 1000, 1200);
    await stroke(page1, 150, 600, 1200 + INK_BURST_PAUSE_MS + 200);
    expect((await inks(page1)).map((a) => a.paths.length)).toEqual([1, 1]);
    expect(model().history.past.length).toBe(before + 2);
  });

  it('a far stroke, another page or another preset starts a new annotation', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const page1 = target(0);
    const page2 = target(1);
    await stroke(page1, 100, 600, 1000);
    // 200 pt below: too far.
    await stroke(page1, 100, 400, 1400);
    expect((await inks(page1)).map((a) => a.paths.length)).toEqual([1, 1]);
    await stroke(page2, 100, 400, 1800);
    expect((await inks(page2)).map((a) => a.paths.length)).toEqual([1]);
    // Back on page 1 next to the second stroke, but with the blue preset.
    pen.getState().arm(1);
    await stroke(page1, 150, 400, 2200);
    const page1Inks = await inks(page1);
    expect(page1Inks.map((a) => a.paths.length)).toEqual([1, 1, 1]);
    expect(page1Inks.at(-1)?.color?.toUpperCase()).toBe(INK.blue);
  });

  it('the next line of writing is a new burst, though within D', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const page1 = target(0);
    await stroke(page1, 100, 600, 1000);
    await stroke(page1, 150, 600, 1400);
    // 18 pt lower, starting under the first stroke: a new line.
    await stroke(page1, 100, 582, 1800);
    expect((await inks(page1)).map((a) => a.paths.length)).toEqual([2, 1]);
  });

  it('undo inside an open burst removes the last stroke only; the burst stays open', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const page1 = target(0);
    const before = model().history.past.length;
    await stroke(page1, 100, 600, 1000);
    await stroke(page1, 150, 600, 1400);
    await stroke(page1, 200, 600, 1800);
    expect((await inks(page1))[0]?.paths).toHaveLength(3);

    expect(bursts.undoStroke()).toBe(true);
    await whenIdle();
    let [ink] = await inks(page1);
    expect(ink?.paths.map((p) => p[0]?.x)).toEqual([100, 150]);
    expect(ink?.widths).toHaveLength(2);
    // The same history entry, one path fewer.
    expect(model().history.past.length).toBe(before + 1);
    expect(model().history.present.label).toBe('burst:1:2');
    expect(current()?.paths).toBe(2);

    // A rewritten stroke joins the same burst.
    await stroke(page1, 210, 600, 2400);
    [ink] = await inks(page1);
    expect(ink?.paths.map((p) => p[0]?.x)).toEqual([100, 150, 210]);
    expect(model().history.past.length).toBe(before + 1);

    expect(bursts.undoStroke()).toBe(true);
    expect(bursts.undoStroke()).toBe(true);
    await whenIdle();
    expect((await inks(page1))[0]?.paths).toHaveLength(1);
    expect(model().history.present.label).toBe('create:ink:1');
    // One stroke left: the ordinary undo removes the Ink.
    expect(bursts.undoStroke()).toBe(false);
    model().undo();
    await whenIdle();
    expect(await inks(page1)).toEqual([]);
    expect(current()).toBeNull();
  });

  it('an undo before a queued append runs: the stroke is not saved and does not come back', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const page1 = target(0);
    expect(await stroke(page1, 100, 600, 1000)).toBe(true);
    // The append is queued; Mod+Z lands before it runs.
    const second = stroke(page1, 150, 600, 1400);
    model().undo();
    expect(await second).toBe(false);
    await whenIdle();
    expect(await inks(page1)).toEqual([]);
    expect(current()).toBeNull();
    // Redo brings back the first stroke only.
    model().redo();
    await whenIdle();
    expect((await inks(page1)).map((a) => a.paths.length)).toEqual([1]);
  });

  it('closes on close(), a selection, a preset edit, undo, the pause and dispose', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const page1 = target(0);
    let t = 1000;
    const open = async () => {
      t += 200;
      await stroke(page1, 100, 600, t, t + 100);
      t += 100;
      expect(current()).not.toBeNull();
    };

    // Esc, a tool change and window blur: the interface calls close().
    await open();
    bursts.close();
    expect(current()).toBeNull();
    expect(clock.pending()).toEqual([]);

    await open();
    const [first] = await inks(page1);
    annotationStore.getState().select({ ...page1, ids: [first?.id ?? ''] });
    expect(current()).toBeNull();
    annotationStore.getState().select(null);

    await open();
    pen.getState().edit(0, { width: 3 });
    expect(current()).toBeNull();

    await open();
    model().undo();
    expect(current()).toBeNull();
    await whenIdle();

    // A press stops the pause timer, so a stroke begun in time can still join.
    await open();
    expect(clock.pending()).toHaveLength(1);
    bursts.notePress();
    expect(clock.pending()).toEqual([]);
    bursts.close();

    // The pause passes (a stored 300 ms override): the burst closes.
    bursts.dispose();
    localStorage.setItem(
      PEN_PRESETS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_PEN_SETTINGS, burstPauseMs: 300 }),
    );
    start();
    await stroke(page1, 100, 600, (t += 200));
    await stroke(page1, 150, 600, (t += 200));
    expect(current()?.paths).toBe(2);
    expect(clock.pending()).toEqual([300]);
    clock.pass();
    expect(current()).toBeNull();

    // Disposed, a session closes its burst and follows the stores no more.
    await stroke(page1, 100, 600, (t += 200));
    bursts.dispose();
    expect(current()).toBeNull();
    expect(clock.pending()).toEqual([]);
  });
});

describe('cheaper bursts on the engine', () => {
  /** The store's inks of a page once it has loaded them. */
  function storeInks(target: PageTarget): InkAnnotation[] {
    const entry = annotationStore.getState().pages[pageKey(target.source, target.pageIndex)];
    return (entry?.annotations ?? []).filter((a): a is InkAnnotation => a.kind === 'ink');
  }

  it('a 12-stroke burst lists the page at most twice; the store is patched in place', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const page1 = target(0);
    // The page is shown: the store holds its annotations, as the page's layer loads them.
    annotationStore.getState().ensurePage(page1.source, page1.pageIndex);
    await vi.waitFor(() => {
      expect(annotationStore.getState().pages[pageKey(page1.source, page1.pageIndex)]?.loaded).toBe(
        true,
      );
    });
    const editor = await getEngineService().editor();
    const list = vi.spyOn(editor, 'listAnnotations');
    let t = 1000;
    // Written as a hand writes: each stroke after the previous one is saved.
    for (let k = 0; k < 12; k++) {
      expect(await stroke(page1, 100 + k * 12, 600, (t += 200))).toBe(true);
    }
    await whenIdle();
    await vi.waitFor(() => {
      expect(storeInks(page1).map((a) => a.paths.length)).toEqual([12]);
    });
    expect(list.mock.calls.length).toBeLessThanOrEqual(2);
    expect(labels().at(-1)).toBe('burst:1:12');
    // The patched entry is what the engine has.
    list.mockRestore();
    const [engineInk] = await inks(page1);
    const [stored] = storeInks(page1);
    expect(stored?.paths).toHaveLength(12);
    expect(stored?.widths?.map((w) => w.length)).toEqual(engineInk?.widths?.map((w) => w.length));
    expect(stored?.id).toBe(engineInk?.id);
  });

  it('an undo in the middle of a burst reloads the page, so the store follows the engine', async () => {
    const { target } = await openFixture('simple-text.pdf');
    const page1 = target(0);
    annotationStore.getState().ensurePage(page1.source, page1.pageIndex);
    await stroke(page1, 100, 600, 1000);
    await stroke(page1, 150, 600, 1400);
    await stroke(page1, 200, 600, 1800);
    await whenIdle();
    await vi.waitFor(() => {
      expect(storeInks(page1).map((a) => a.paths.length)).toEqual([3]);
    });
    model().undo();
    await whenIdle();
    await vi.waitFor(() => {
      expect(storeInks(page1)).toEqual([]);
    });
    model().redo();
    await whenIdle();
    await vi.waitFor(() => {
      expect(storeInks(page1).map((a) => a.paths.length)).toEqual([3]);
    });
    // A new burst after the redo appends from the engine's state.
    await stroke(page1, 100, 600, 9000);
    await stroke(page1, 150, 600, 9300);
    await whenIdle();
    expect((await inks(page1)).map((a) => a.paths.length)).toEqual([3, 2]);
    await vi.waitFor(() => {
      expect(storeInks(page1).map((a) => a.paths.length)).toEqual([3, 2]);
    });
  });
});
