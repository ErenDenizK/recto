/**
 * The pen burst session (experience-redesign spec §6.4): strokes written in quick succession
 * join one Ink annotation and one undo step. The join rule is the ink core's (`joinsBurst`);
 * this holds the open burst, its pause timer, the appends, undo inside a burst and what closes
 * it.
 *
 * **One undo step.** The create and every append carry the burst's `coalesceKey`
 * (`ink-burst:<uuid>`), so the history replaces its present entry instead of pushing a new one,
 * and the label follows the count. The history's own 800 ms window would split a burst whose
 * strokes are seconds apart, so the burst passes its own window (`BURST_HISTORY_WINDOW_MS`,
 * unbounded): the join rule decides, and a key is never reused, so nothing else can join the
 * entry.
 *
 * **Undo inside a burst.** While a burst of several strokes is open and its entry is the present
 * one, `undoStroke` removes its last stroke only (`removeLastInkPath`): the entry shrinks by one
 * path and keeps its key, so the burst stays open and a rewritten stroke joins it again. With
 * one stroke left it returns false and the ordinary undo applies, which removes the Ink and
 * closes the burst.
 *
 * **Closing.** A burst closes when the pause passes (a timer from the last release, stopped by
 * the next press, `notePress`), on a selection, a preset arm or edit, a document change, and
 * whenever the present history entry is no longer the burst's (undo, redo, any other edit). The
 * interface closes it (`close`) on a tool change, Esc and window blur. A stroke on another page,
 * after the pause, too far away or past the path limit starts a new burst. A stroke whose append
 * was still queued when the history moved (an undo right after it) is not saved and does not
 * start a burst of its own. The open burst is observable (`store`): the interface says once
 * that a burst of several strokes closed.
 *
 * **Cheaper appends** (craft spec §5.3 item 8). The open burst keeps its ink as the engine last
 * wrote it (`KnownInk`), so an append does not list the page while that copy is current.
 *
 * Ported from the old app's `annotations/pen/bursts.ts`, with the Highlighter's commit
 * (`pen/highlighter.ts`) and a held shape's (`pen/shape-commit.ts`), which close the burst. The
 * timer is injected (`schedule`), so a test steps over the pause without waiting for it.
 */
import type { Rect } from '@pdf-editor/document-model';
import type { NewAnnotation } from '@pdf-editor/engine';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { getEngineService } from '../engine';
import { type BurstStroke, burstLimits, type InkBurst, joinsBurst } from '../ink/bursts';
import { type InkStyle, inkDraft } from '../ink/commit';
import { highlighterAnnotation, highlighterPath, snapHighlighter } from '../ink/highlighter';
import { boundsOf, type Point } from '../ink/ink';
import { isHighlighter, type PenState, presetStyle } from '../ink/presets';
import type { InkStrokeInput } from '../ink/stroke';
import type { PageFrame } from '../viewer/geometry';
import { workspaceStore } from '../workspace/workspace-store';
import {
  appendInkPath,
  createAnnotations,
  type KnownInk,
  removeLastInkPath,
  replaceWithShape,
} from './actions';
import { annotationStore, type PageTarget } from './annotation-store';
import type { DisplayKind } from './geometry';
import { burstLabel } from './labels';

/** The burst's history coalescing window: the join rule decides, not the clock. */
export const BURST_HISTORY_WINDOW_MS = Number.POSITIVE_INFINITY;

/** The coalescing keys of a held shape's history entries. */
export const SHAPE_KEY_PREFIX = 'ink-shape:';

/** The open burst: the join rule's facts, its page and its history entry. */
export interface OpenBurst extends InkBurst {
  readonly target: PageTarget;
  /** `ink-burst:<uuid>`: the history entry the burst's edits join. */
  readonly coalesceKey: string;
}

/** A finished pen stroke as the interface commits it (`inkCommit` of the ink core). */
export interface PenStroke {
  readonly target: PageTarget;
  /** User-space centre line. */
  readonly path: readonly Point[];
  /** Full width at each point, points. */
  readonly widths: readonly number[];
  /** The pen's style (the armed preset's, `presetStyle`). */
  readonly style: InkStyle;
  /** The free Highlighter's blend; its widths are not written. */
  readonly blendMode?: 'multiply';
  /** Pointer-down and pointer-up, on one clock (`performance.now()`). */
  readonly downAt: number;
  readonly upAt: number;
}

/** A released Highlighter stroke (the armed preset is the Highlighter). */
export interface HighlighterStroke {
  readonly target: PageTarget;
  readonly stroke: InkStrokeInput;
  readonly frame: PageFrame;
  readonly downAt: number;
  readonly upAt: number;
  /** Alt was held at the release: free ink, never a Highlight. */
  readonly alt: boolean;
}

/** A held shape once committed: its annotation, and the key a later fit joins. */
export interface HeldShape {
  readonly id: string;
  readonly coalesceKey: string;
}

/** Runs `run` after `ms`; the returned function cancels it. */
export type Schedule = (run: () => void, ms: number) => () => void;

const timeoutSchedule: Schedule = (run, ms) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export interface PenBurstsOptions {
  /** The pen presets: the armed one draws, its burst limits apply, and a change closes. */
  readonly pen: StoreApi<PenState>;
  /** The pause timer (default `setTimeout`). */
  readonly schedule?: Schedule;
}

export interface PenBursts {
  /** The open burst, if any. */
  readonly store: StoreApi<{ readonly burst: OpenBurst | null }>;
  /**
   * Commits a finished pen stroke: appended to the open burst when it joins (spec §6.4), else
   * the first stroke of a new one. Resolves to whether the stroke was saved.
   */
  commitStroke(stroke: PenStroke): Promise<boolean>;
  /**
   * Commits a released Highlighter stroke: a Highlight over the lines it runs along (its own
   * history entry, "Highlighted 2 lines"), else free ink with Multiply that joins bursts like a
   * pen stroke. Undefined when the armed preset is not the Highlighter or the stroke is empty;
   * else resolves to whether it was saved.
   */
  commitHighlighter(input: HighlighterStroke): Promise<boolean> | undefined;
  /**
   * Commits a stroke held into a shape: the raw stroke first (`raw`, one history entry), then
   * the shape in its place (a second entry, keyed so that later fits of the shape,
   * `replaceWithShape` with the returned key, join it). Undo goes back to the raw stroke, then
   * to nothing. Resolves to the shape, or undefined when it was not saved.
   */
  commitShape(
    target: PageTarget,
    raw: NewAnnotation,
    shape: NewAnnotation,
    mark: DisplayKind,
  ): Promise<HeldShape | undefined>;
  /** A pen press: the pause timer stops, so a stroke begun in time can still join. */
  notePress(): void;
  /**
   * Undo inside the open burst: removes its last stroke when it has several and its history
   * entry is the present one. False when this is not the case (the ordinary undo applies).
   */
  undoStroke(): boolean;
  /** Closes the open burst. */
  close(): void;
  /** Closes the open burst and stops following the stores. */
  dispose(): void;
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

interface Entry {
  burst: OpenBurst;
  /** The Ink's id once its create has run (undefined when it failed). */
  readonly id: Promise<string | undefined>;
  /** The id it asks the engine for. */
  readonly inkId: string;
  /** The present history entry has been the burst's (its create committed). */
  committed: boolean;
  /** The burst closed because the history moved away from its entry (undo, another edit). */
  moved: boolean;
  /** Widths of the paths as sent, parallel to the Ink's paths. */
  readonly widths: (readonly number[])[];
  /** The ink as the engine last wrote it (its create, then each append or removal). */
  known: KnownInk | undefined;
}

/** A pen burst session over the pen presets `options.pen` (see the module comment). */
export function createPenBursts(options: PenBurstsOptions): PenBursts {
  const { pen } = options;
  const schedule = options.schedule ?? timeoutSchedule;
  const store = createStore<{ readonly burst: OpenBurst | null }>(() => ({ burst: null }));
  let open: Entry | null = null;
  let cancelTimer: (() => void) | undefined;

  const stopTimer = () => {
    cancelTimer?.();
    cancelTimer = undefined;
  };

  const publish = () => store.setState({ burst: open?.burst ?? null });

  const close = () => {
    stopTimer();
    if (!open) return;
    open = null;
    publish();
  };

  const startTimer = (entry: Entry, pauseMs: number) => {
    stopTimer();
    cancelTimer = schedule(() => {
      cancelTimer = undefined;
      if (open === entry) close();
    }, pauseMs);
  };

  const limits = () => burstLimits(pen.getState().settings);

  /** Starts a burst with `stroke`: one Ink with one path, its history entry keyed. */
  const startBurst = async (stroke: PenStroke, candidate: BurstStroke): Promise<boolean> => {
    const coalesceKey = `ink-burst:${globalThis.crypto.randomUUID()}`;
    // Named here, so that a stroke appended before the engine has made the ink can say which.
    const inkId = globalThis.crypto.randomUUID();
    const draft = inkDraft({
      pageIndex: stroke.target.pageIndex,
      path: stroke.path,
      widths: stroke.widths,
      style: stroke.style,
      ...(stroke.blendMode ? { blendMode: stroke.blendMode } : {}),
    });
    const creating = createAnnotations(stroke.target, [{ ...draft, id: inkId }], {
      coalesceKey,
      coalesceWindowMs: BURST_HISTORY_WINDOW_MS,
    });
    const entry: Entry = {
      burst: {
        target: stroke.target,
        presetIndex: candidate.presetIndex,
        preset: candidate.preset,
        bounds: candidate.bounds,
        strokes: [candidate.bounds],
        lastUpAt: stroke.upAt,
        paths: 1,
        coalesceKey,
      },
      id: creating.then(
        (created) => {
          const first = created?.[0];
          // Set before the id resolves, so the first append (waiting for the id) can use it.
          if (first?.kind === 'ink') entry.known = { ink: first };
          return first?.id;
        },
        () => undefined,
      ),
      inkId,
      committed: false,
      moved: false,
      widths: [stroke.widths],
      known: undefined,
    };
    open = entry;
    publish();
    startTimer(entry, limits().pauseMs);
    let id: string | undefined;
    try {
      id = (await creating)?.[0]?.id;
    } catch (error) {
      console.warn('Creating the annotation failed', error);
    }
    if (id === undefined && open === entry) close();
    return id !== undefined;
  };

  const commitStroke = async (stroke: PenStroke): Promise<boolean> => {
    const { settings } = pen.getState();
    const burstLimit = limits();
    const candidate: BurstStroke = {
      target: stroke.target,
      presetIndex: settings.active,
      preset: settings.presets[settings.active],
      bounds: boundsOf([stroke.path]),
      downAt: stroke.downAt,
    };
    const entry = open;
    if (!entry || !joinsBurst(entry.burst, candidate, burstLimit)) {
      close();
      return startBurst(stroke, candidate);
    }
    const knownWidths = [...entry.widths];
    entry.widths.push(stroke.widths);
    entry.burst = {
      ...entry.burst,
      bounds: union(entry.burst.bounds, candidate.bounds),
      strokes: [...entry.burst.strokes, candidate.bounds],
      lastUpAt: stroke.upAt,
      paths: entry.burst.paths + 1,
    };
    publish();
    startTimer(entry, burstLimit.pauseMs);
    const { position } = stroke.target;
    let appended = false;
    try {
      appended =
        (await appendInkPath(
          stroke.target,
          () => entry.id,
          { path: stroke.path, widths: stroke.widths },
          {
            label: (paths) => burstLabel(position, paths),
            coalesceKey: entry.burst.coalesceKey,
            coalesceWindowMs: BURST_HISTORY_WINDOW_MS,
            knownWidths,
            inkId: entry.inkId,
            known: () => entry.known,
            onWritten: (known) => {
              entry.known = known;
            },
          },
        )) !== undefined;
    } catch (error) {
      console.warn('Adding the stroke failed', error);
    }
    if (appended) return true;
    // The history moved under the burst (an undo before this append ran): the stroke belonged
    // to what was undone, so it is not saved rather than coming back on its own.
    if (entry.moved) return false;
    // Nothing to append to (the Ink was deleted or locked): a new burst.
    if (open === entry) close();
    return startBurst(stroke, candidate);
  };

  const commitHighlighter = (input: HighlighterStroke): Promise<boolean> | undefined => {
    const { settings } = pen.getState();
    const preset = settings.presets[settings.active];
    if (!isHighlighter(preset)) return undefined;
    const style = { ...presetStyle(preset), opacity: 1 };
    const width = style.strokeWidth;
    const path = highlighterPath(input.stroke, input.frame, width);
    if (path.length === 0) return undefined;
    const { target } = input;
    return (async () => {
      try {
        const text = input.alt
          ? undefined
          : await getEngineService().getPageText(target.source, target.pageIndex);
        const runs = text?.ok ? text.value : [];
        const outcome = snapHighlighter(runs, path, width, { alt: input.alt });
        if (outcome.kind === 'ink') {
          return await commitStroke({
            target,
            path,
            widths: path.map(() => width),
            style,
            blendMode: 'multiply',
            downAt: input.downAt,
            upAt: input.upAt,
          });
        }
        // A Highlight is its own entry: the next free stroke starts a new burst.
        close();
        const draft = highlighterAnnotation(outcome, path, target.pageIndex, style);
        const created = await createAnnotations(target, [draft], {
          label: { kind: 'highlight-lines', page: target.position, lines: outcome.lines },
        });
        return created !== undefined;
      } catch (error) {
        console.warn('Saving the stroke failed', error);
        return false;
      }
    })();
  };

  const commitShape = async (
    target: PageTarget,
    raw: NewAnnotation,
    shape: NewAnnotation,
    mark: DisplayKind,
  ): Promise<HeldShape | undefined> => {
    // A shape is never part of a pen burst (and nothing may append to its raw stroke).
    close();
    const coalesceKey = `${SHAPE_KEY_PREFIX}${globalThis.crypto.randomUUID()}`;
    try {
      const created = await createAnnotations(target, [raw], {
        coalesceKey: `${SHAPE_KEY_PREFIX}raw:${globalThis.crypto.randomUUID()}`,
      });
      const rawId = created?.[0]?.id;
      if (rawId === undefined) return undefined;
      const id = await replaceWithShape(target, rawId, shape, mark, coalesceKey);
      return id === undefined ? undefined : { id, coalesceKey };
    } catch (error) {
      console.warn('Saving the shape failed', error);
      return undefined;
    }
  };

  const undoStroke = (): boolean => {
    const entry = open;
    if (!entry?.committed || entry.burst.paths < 2) return false;
    const { history } = workspaceStore.getState();
    if (history.present.coalesceKey !== entry.burst.coalesceKey || history.future.length > 0) {
      return false;
    }
    const strokes = entry.burst.strokes.slice(0, -1);
    entry.widths.pop();
    entry.burst = {
      ...entry.burst,
      strokes,
      bounds: strokes.reduce(union),
      paths: entry.burst.paths - 1,
    };
    publish();
    startTimer(entry, limits().pauseMs);
    const { position } = entry.burst.target;
    void removeLastInkPath(entry.burst.target, () => entry.id, {
      label: (paths) => burstLabel(position, paths),
      coalesceKey: entry.burst.coalesceKey,
      coalesceWindowMs: BURST_HISTORY_WINDOW_MS,
      inkId: entry.inkId,
      onWritten: (known) => {
        entry.known = known;
      },
    })
      .catch((error: unknown) => {
        console.warn('Removing the stroke failed', error);
        return undefined;
      })
      .then((done) => {
        // Not removed (the ink changed meanwhile): the burst no longer matches it.
        if (done === undefined && open === entry) close();
      });
    return true;
  };

  // What closes a burst, besides the pause and the interface's own events.
  const stops = [
    annotationStore.subscribe((state, previous) => {
      if (state.selection !== null && state.selection !== previous.selection) close();
    }),
    pen.subscribe((state, previous) => {
      if (state.settings !== previous.settings) close();
    }),
    workspaceStore.subscribe((state, previous) => {
      if (state.workspace.activeDocument !== previous.workspace.activeDocument) {
        close();
        return;
      }
      const entry = open;
      if (!entry || state.history === previous.history) return;
      if (state.history.present.coalesceKey === entry.burst.coalesceKey) entry.committed = true;
      else if (entry.committed) {
        entry.moved = true;
        close();
      }
    }),
  ];

  return {
    store,
    commitStroke,
    commitHighlighter,
    commitShape,
    notePress: stopTimer,
    undoStroke,
    close,
    dispose: () => {
      close();
      for (const stop of stops) stop();
    },
  };
}
