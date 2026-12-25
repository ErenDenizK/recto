/**
 * Edit text on a page (DSN-109): laid over each mounted page by the edit mode while its edit
 * text tool is on (`reader/overlay.ts`), so it scrolls and zooms with the page.
 *
 * - **Targets.** The page's paragraphs and stray lines (`targets.ts`), read per page revision,
 *   each a quiet outline on hover and keyboard focus; a click or a tap opens the editor with
 *   the caret where it landed, Enter or Space from the keyboard at the end (a line: all of it
 *   selected). A press outlines the block at once, as the open editor does, while the engine
 *   opens it; what is typed meanwhile goes in at the caret (DSN-124). They are one Tab stop of the
 *   page: the arrows, Home and End go from block to block, Tab goes on past them all (TXT-30).
 * - **Refused text** is not outlined; the pointer over it says no. A press, a tap or Enter says
 *   why in the piece's one line (a page whose design a change would lose, PF-29, included); it
 *   goes when the mouse leaves, the focus moves on or something else is pressed (DSN-124).
 * - **Paragraph editor.** The core's paragraph session is relaid on every key. Its keys,
 *   IME composition, the clipboard and assistive technology go through a hidden field that
 *   holds the paragraph's text; the caret and the selection are drawn from the core's caret
 *   geometry; the text itself is the engine's dry run of the edit (`renderParagraphPreview`),
 *   drawn over the paragraph as it arrives, so it is the document's own font, size and colour,
 *   exactly what will be written. One dry run is in flight at a time; the latest text wins.
 *   The caret, the selection and the box are those of the text drawn, so they never run ahead
 *   of the letters: all move in the frame that brings the new text.
 *   Escape and the focus leaving commit once the preview shows the text as typed (at most
 *   `SETTLE_MAX_MS` later), so what the commit has to say (the text cannot be written)
 *   stands beside what was typed, never beside the page's old text or an older dry run (lane
 *   Q2: the first dry run of a paragraph took half a second, and the question came at once).
 *   Up, Down, Home and End move by the laid-out lines, not the field's.
 *   A preview does not look at the rest of the page, so in the pause after typing the engine
 *   checks once whether the text can be written, given up at the next key, and the piece says it
 *   when not (`checkParagraph`): nobody writes on and hears it only on leaving. A page too heavy
 *   for that is asked about once per editor, and then says it only on leaving.
 * - **Line editor.** A line outside paragraphs is typed in place in a field on paper; the
 *   engine checks the line a moment after typing stops (fallback face, refusal) and on leaving.
 * - **Leaving.** Escape, the focus leaving (a press outside), or Enter in a line commits
 *   (`state.ts`); the window losing focus does not. An editor that goes with the keyboard in it
 *   gives it back to its block, as the page now has it, and typed text that grew over another
 *   block leaves that block's own places to it (DSN-157).
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import {
  type CaretLine,
  checkParagraph,
  checkRun,
  moveLineEdge,
  moveTo,
  moveVertical,
  offsetAtPoint,
  type ParagraphSession,
  type ParagraphState,
  paragraphDraft,
  replaceRange,
  selectionOf,
  setRunText,
  toTextSpace,
  updateParagraph,
  wordRange,
} from '@pdf-editor/app-core/text-edit';
import { lineAngle, orientedPlacement, type PageFrame } from '@pdf-editor/app-core/viewer';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import type { LocatedRun, ParagraphBlock } from '@pdf-editor/engine';
import {
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';

import { m } from '../i18n';
import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import styles from './edit.module.css';
import {
  bitmapPlace,
  caretSegment,
  cssBox,
  cssToUser,
  linesBox,
  selectionPolygons,
} from './geometry';
import { drawOnPage } from './on-page';
import {
  changeLine,
  changeParagraph,
  commit,
  commitOf,
  type Editor,
  editStore,
  leaveRefused,
  noteCheck,
  noteParagraphCheck,
  openAt,
  openParagraph,
  openRun,
  pageTargets,
  type Place,
  refuse,
  settled,
  takeTyped,
  textPages,
  typeWhileOpening,
} from './state';
import { besides, boxOf, lineKey, paragraphKey, type Target, targetText } from './targets';

type Rect = ParagraphBlock['box'];

/** Pause after the last key before the engine checks a line (the old editor's 300 ms). */
const CHECK_DELAY_MS = 300;
/** Pause after the last key before the engine checks a paragraph against its whole page. */
const PAGE_CHECK_DELAY_MS = 500;
/**
 * A committed editor waits at most this long for the page to paint the change, and a commit at
 * most this long for the preview of the text as typed.
 */
const SETTLE_MAX_MS = 2000;
/** Room around a target's box, CSS px. */
const PAD = 2;

type ToUser = (clientX: number, clientY: number) => { x: number; y: number };

export function TextLayer(props: PageOverlayProps) {
  if (props.sourceId === undefined) return null;
  return <SourceTextLayer {...props} sourceId={props.sourceId} />;
}

/**
 * Leaving the editor when the focus goes elsewhere in the window (not to its piece), once
 * `ready` (the paragraph's preview of the text as typed).
 */
function leaveOnBlur(
  event: FocusEvent,
  text: ParagraphBlock | LocatedRun,
  ready?: () => Promise<void>,
): void {
  const to = event.relatedTarget;
  if (to instanceof Element && to.closest('[data-piece="edit"]')) return;
  // The window lost focus (another app): the editor waits for the person to come back.
  if (!document.hasFocus()) return;
  if (ready) void ready().then(() => commitOf(text));
  else void commitOf(text);
}

/**
 * A key typed on a pressed block while its editor opens, kept for the editor (DSN-124); the
 * window's shortcuts, Tab and Escape pass. True when it was taken.
 */
function typedEarly(event: KeyboardEvent): boolean {
  if (event.nativeEvent.isComposing || event.key === 'Tab' || event.key === 'Escape') return false;
  if ((event.ctrlKey || event.metaKey) && !event.altKey) return false;
  return typeWhileOpening(event.key);
}

function SourceTextLayer({
  sourceId,
  index,
  pageIndex,
  frame,
  box,
  dpr,
}: PageOverlayProps & { readonly sourceId: SourceId }) {
  const service = getEngineService();
  const revision = useSyncExternalStore(service.subscribeRevisions, () =>
    service.pageRevision(sourceId, index),
  );
  const editor = useStore(editStore, (s) => s.editor);
  const refused = useStore(editStore, (s) => s.refused);
  const layer = useRef<HTMLDivElement>(null);
  const [targets, setTargets] = useState<readonly Target[]>([]);
  const place: Place = { source: sourceId, index, pageIndex };
  const here = (p: Place | null) => p !== null && p.source === sourceId && p.index === index;
  const open = here(editor) ? editor : null;

  // The page's targets at its current revision (an edit makes new ones).
  useEffect(() => {
    let live = true;
    void pageTargets(sourceId, index).then((read) => {
      if (live) setTargets(read);
    });
    return () => {
      live = false;
    };
  }, [sourceId, index, revision]);

  /**
   * The block whose editor went with the keyboard in it: it has the focus again, once more where
   * the page is read anew (another key for the same place), until the focus goes on.
   */
  const back = useRef<{ readonly key: string; readonly x: number; readonly y: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    if (open !== null) back.current = null;
    if (back.current === null) return;
    const el = layer.current;
    const at = document.activeElement;
    if (at !== null && at !== document.body && at !== el) {
      if (!el?.contains(at)) back.current = null;
      return;
    }
    const { key, x, y } = back.current;
    const over = (target: Target) => {
      const r = boxOf(target);
      return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
    };
    const there = targets.filter(over);
    const now = there.find((target) => target.key === key) ?? there[0];
    const block = now && el?.querySelector<HTMLElement>(`[data-key="${CSS.escape(now.key)}"]`);
    (block ?? el)?.focus({ preventScroll: true });
  }, [open, targets]);
  const goBack = (key: string, box: Rect) => {
    // Its first letters: where text grows, it grows from there.
    back.current = { key, x: box.x + 1, y: box.y + box.height - 2 };
  };

  // The target pressed, outlined until its editor opens or the press goes elsewhere.
  const [pressed, setPressed] = useState<string | null>(null);

  // A committed editor goes once the page shows the change.
  const settling = open?.settling === true;
  useEffect(() => {
    if (!settling) return;
    const canvas = layer.current?.parentElement?.querySelector<HTMLCanvasElement>(
      `[data-page-index="${pageIndex}"] canvas[data-layer="page"]`,
    );
    if (!canvas) {
      settled();
      return;
    }
    const observer = new MutationObserver(() => {
      if (canvas.dataset.state === 'rendered') settled();
    });
    observer.observe(canvas, { attributes: true, attributeFilter: ['data-state'] });
    const timer = window.setTimeout(settled, SETTLE_MAX_MS);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [settling, pageIndex]);

  const toUser: ToUser = (clientX, clientY) => {
    const el = layer.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    // The page's shown size over its laid-out size: a zoom gesture's scale.
    const k = r.width > 0 ? box.width / r.width : 1;
    return cssToUser(frame, { x: (clientX - r.left) * k, y: (clientY - r.top) * k });
  };

  const press = (target: Target, clientX: number, clientY: number) => {
    if (target.kind === 'line' && target.refusal !== undefined) {
      refuse(place, target.run, target.refusal);
      return;
    }
    setPressed(target.key);
    const at = toUser(clientX, clientY);
    void openAt(place, at, target.kind === 'paragraph' ? target.block.ref.index : undefined).then(
      () => setPressed((now) => (now === target.key ? null : now)),
    );
  };
  // The block Tab stops at: the last one the focus was on, else the page's first.
  const [last, setLast] = useState<string | null>(null);
  const stop = targets.some((target) => target.key === last) ? last : targets[0]?.key;

  const key = (target: Target, event: KeyboardEvent) => {
    if (typedEarly(event)) {
      event.preventDefault();
      return;
    }
    const to =
      event.ctrlKey || event.metaKey || event.altKey ? null : besides(targets, target, event.key);
    if (to !== null) {
      // The reader's own arrows scroll the page.
      event.preventDefault();
      event.stopPropagation();
      layer.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(to.key)}"]`)?.focus();
      return;
    }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (target.kind === 'paragraph') void openParagraph(place, target.block);
    else if (target.refusal !== undefined) refuse(place, target.run, target.refusal);
    else void openRun(place, target.run);
  };

  return (
    <div
      ref={layer}
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-edit-layer={pageIndex}
      // After an editor closes, the keyboard continues from the page it was on.
      tabIndex={-1}
    >
      {targets.map((target) => {
        const b = cssBox(frame, boxOf(target), PAD);
        const refusal = target.kind === 'line' ? target.refusal : undefined;
        return (
          <div
            key={target.key}
            role="button"
            tabIndex={target.key === stop ? 0 : -1}
            aria-label={m.edit_block({ text: targetText(target) })}
            className={styles.target}
            // It lies on the paper, which is white by night too: its washes are the day's.
            data-theme="day"
            data-edit-target={target.kind}
            data-key={target.key}
            data-refused={refusal !== undefined ? '' : undefined}
            data-pressed={pressed === target.key || undefined}
            style={{ left: b.left, top: b.top, width: b.width, height: b.height }}
            onPointerDown={(event) => {
              if (refusal !== undefined || (event.pointerType === 'mouse' && event.button !== 0))
                return;
              setPressed(target.key);
            }}
            // A press dragged off the block, or taken by a scroll, opens nothing.
            onPointerLeave={(event) => {
              // A mouse moving off refused text it pressed is moving on.
              if (target.kind === 'line' && refusal !== undefined && event.pointerType === 'mouse')
                leaveRefused(target.run);
              if (event.buttons !== 0 && pressed === target.key) setPressed(null);
            }}
            onPointerCancel={() => setPressed(null)}
            onFocus={() => setLast(target.key)}
            onBlur={() => {
              if (target.kind === 'line' && refusal !== undefined) leaveRefused(target.run);
            }}
            onClick={(event) => press(target, event.clientX, event.clientY)}
            onKeyDown={(event) => key(target, event)}
          />
        );
      })}
      {here(refused) && refused !== null && open === null ? (
        <RefusedMark rect={cssBox(frame, refused.run.lineBox, PAD)} />
      ) : null}
      {open?.kind === 'paragraph' ? (
        <ParagraphEditor
          key={`${open.session.block.ref.index}:${open.session.revision}`}
          editor={open}
          frame={frame}
          dpr={dpr}
          toUser={toUser}
          onGone={() => goBack(paragraphKey(open.session.block), open.session.block.box)}
        />
      ) : open?.kind === 'line' ? (
        <LineEditor
          key={`${open.session.run.charStart}:${open.session.revision}`}
          editor={open}
          frame={frame}
          onGone={() => goBack(lineKey(open.session.run), open.session.run.lineBox)}
        />
      ) : null}
    </div>
  );
}

function RefusedMark({
  rect,
}: {
  readonly rect: { left: number; top: number; width: number; height: number };
}) {
  return (
    <div
      className={styles.refused}
      data-edit-anchor=""
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
    />
  );
}

/**
 * Calls `gone` when the editor goes with the focus in its field: read as its effects end, before
 * the field leaves the page.
 */
function useFocusBack(field: RefObject<HTMLElement | null>, gone: () => void): void {
  const call = useRef(gone);
  useLayoutEffect(() => {
    call.current = gone;
  });
  useLayoutEffect(() => {
    const el = field.current;
    return () => {
      if (document.activeElement === el) call.current();
    };
  }, [field]);
}

/** The open paragraph editor, from the store (fresh within an event, before React renders). */
function currentParagraph(): (Editor & { kind: 'paragraph' }) | null {
  const editor = editStore.getState().editor;
  return editor?.kind === 'paragraph' && !editor.settling && !editor.busy ? editor : null;
}

/**
 * The other block a press on the open paragraph's box is meant for: the box covers what the text
 * has grown over, so a press that is on none of its own letters (`at`, in its text space) and on
 * another block (`client`) is that block's.
 */
function blockUnder(
  block: ParagraphBlock,
  lines: readonly CaretLine[],
  at: { readonly x: number; readonly y: number },
  client: { readonly x: number; readonly y: number },
): HTMLElement | undefined {
  const own = lines.some(
    ({ xs, baseline, size }) =>
      at.x >= (xs[0] ?? 0) &&
      at.x <= (xs[xs.length - 1] ?? 0) &&
      at.y >= baseline - size * 0.25 &&
      at.y <= baseline + size * 0.9,
  );
  if (own) return undefined;
  return document
    .elementsFromPoint(client.x, client.y)
    .find(
      (el): el is HTMLElement =>
        el instanceof HTMLElement &&
        el.dataset.editTarget !== undefined &&
        el.dataset.key !== paragraphKey(block),
    );
}

/** The field's selection as the model's anchor and focus. */
function fieldSelection(field: HTMLTextAreaElement | HTMLInputElement): {
  anchor: number;
  focus: number;
} {
  const start = field.selectionStart ?? 0;
  const end = field.selectionEnd ?? start;
  return field.selectionDirection === 'backward'
    ? { anchor: end, focus: start }
    : { anchor: start, focus: end };
}

function withSelection(state: ParagraphState, anchor: number, focus: number): ParagraphState {
  return moveTo(moveTo(state, anchor, false), focus, true);
}

function ParagraphEditor({
  editor,
  frame,
  dpr,
  toUser,
  onGone,
}: {
  readonly editor: Editor & { kind: 'paragraph' };
  readonly frame: PageFrame;
  readonly dpr: number;
  readonly toUser: ToUser;
  /** It goes with the focus in it. */
  readonly onGone: () => void;
}) {
  const { session, settling, busy, source, index, pageIndex } = editor;
  const { block } = session;
  const field = useRef<HTMLTextAreaElement>(null);
  useFocusBack(field, onGone);
  const canvas = useRef<HTMLCanvasElement>(null);
  const composing = useRef(false);
  const dragging = useRef<number | null>(null);
  /** The text on the page: the session it is of, and where its preview lies (null: the page's). */
  const [drawing, setDrawing] = useState<{
    readonly session: ParagraphSession;
    readonly clip: Rect | null;
  }>({ session, clip: null });
  // The caret or the selection moved in the text drawn: it moves at once, and from there it goes
  // on when the next letter comes.
  if (drawing.session !== session && drawing.session.laid === session.laid) {
    setDrawing({ session, clip: drawing.clip });
  }
  const { clip } = drawing;
  const { lines, state: model } = drawing.session;
  const view = useRef({ frame, dpr });
  useLayoutEffect(() => {
    view.current = { frame, dpr };
  });

  /** Puts a new session in the store and the field in step with it. */
  const apply = (next: ParagraphSession) => {
    changeParagraph(next);
    const el = field.current;
    if (!el || composing.current) return;
    if (el.value !== next.state.text) el.value = next.state.text;
    const { start, end } = selectionOf(next.state);
    el.setSelectionRange(start, end, next.state.focus < next.state.anchor ? 'backward' : 'forward');
  };

  // Opened: the field holds the text, with what was typed while it opened, the selection and the
  // focus.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    const typed = takeTyped();
    const opened =
      typed === ''
        ? session
        : updateParagraph(session, replaceRange(session.state, selectionOf(session.state), typed));
    if (opened !== session) changeParagraph(opened);
    el.value = opened.state.text;
    const { start, end } = selectionOf(opened.state);
    el.setSelectionRange(start, end);
    el.focus({ preventScroll: true });
    // Once per editor: it is keyed by its paragraph.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A selection made in the field (Shift+arrows, select all) is the model's.
  useEffect(() => {
    const onSelection = () => {
      const el = field.current;
      const open = currentParagraph();
      if (!el || !open || document.activeElement !== el || composing.current) return;
      if (open.session.state.text !== el.value) return;
      const { anchor, focus } = fieldSelection(el);
      const s = open.session.state;
      if (anchor === s.anchor && focus === s.focus) return;
      changeParagraph(updateParagraph(open.session, withSelection(s, anchor, focus)));
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, []);

  // The engine's dry run of the text as typed, one at a time, the latest text winning.
  const running = useRef(false);
  const drawn = useRef<unknown>(null);
  /** Who waits for the preview to show the text as typed (`ready`). */
  const waiting = useRef(new Set<() => void>());
  /** Resolves once the preview shows the open text as laid out now, or after `SETTLE_MAX_MS`. */
  const ready = () =>
    new Promise<void>((resolve) => {
      const open = editStore.getState().editor;
      if (open?.kind !== 'paragraph' || drawn.current === open.session.laid) {
        resolve();
        return;
      }
      const done = () => {
        window.clearTimeout(timer);
        waiting.current.delete(done);
        resolve();
      };
      const timer = window.setTimeout(done, SETTLE_MAX_MS);
      waiting.current.add(done);
    });
  // An editor that goes lets its waiters go.
  useEffect(() => {
    const all = waiting.current;
    return () => {
      for (const done of [...all]) done();
    };
  }, []);
  /** The practice key below, given up when a real one comes or the editor goes. */
  const practice = useRef<AbortController | null>(null);
  const pump = async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (;;) {
        const open = editStore.getState().editor;
        if (open?.kind !== 'paragraph' || open.settling) break;
        const next = open.session;
        const { laid } = next;
        if (laid.edit === null) {
          setDrawing({ session: next, clip: null });
          drawn.current = laid;
          break;
        }
        if (drawn.current === laid) break;
        const draft = paragraphDraft(next);
        if (!draft) {
          setDrawing(({ clip }) => ({ session: next, clip }));
          drawn.current = laid;
          break;
        }
        const { frame: f, dpr: ratio } = view.current;
        practice.current?.abort();
        try {
          const preview = await getEngineService().renderParagraphPreview(
            source,
            index,
            draft,
            f.scale * ratio,
          );
          const el = canvas.current;
          const still = editStore.getState().editor;
          if (el && still?.kind === 'paragraph' && still.session.laid.edit !== null) {
            el.width = preview.bitmap.width;
            el.height = preview.bitmap.height;
            el.getContext('2d')?.drawImage(preview.bitmap, 0, 0);
            // Laid in the same frame: left to React's own, a frame showed it stretched to the
            // box of the text before it.
            flushSync(() => setDrawing({ session: next, clip: preview.clip }));
          }
          preview.bitmap.close();
        } catch {
          // A refused dry run (a character no font has): the verdict says why; the last
          // preview stays, and the caret goes on.
          setDrawing(({ clip }) => ({ session: next, clip }));
        }
        drawn.current = laid;
      }
    } finally {
      running.current = false;
      const open = editStore.getState().editor;
      if (open?.kind !== 'paragraph' || drawn.current === open.session.laid) {
        for (const done of [...waiting.current]) done();
      }
    }
  };
  // Opened: a key's dry run made once and dropped, so that the first key typed finds the engine
  // and the layout ready rather than starting them (it took twice as long as the next). Nobody
  // waits for it, so it goes behind the page renders that wait.
  useEffect(() => {
    const { frame: f, dpr: ratio } = view.current;
    const [letter = ''] = Array.from(session.state.text.trimStart());
    const typed = paragraphDraft(
      updateParagraph(session, replaceRange(session.state, { start: 0, end: 0 }, letter)),
    );
    if (!typed) return;
    const given = new AbortController();
    practice.current = given;
    void getEngineService()
      .renderParagraphPreview(source, index, typed, f.scale * ratio, {
        signal: given.signal,
        priority: 'normal',
      })
      .then(
        ({ bitmap }) => bitmap.close(),
        () => undefined,
      );
    return () => given.abort();
    // Once per editor, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const laid = session.laid;
  const scale = frame.scale * dpr;
  const drawnAt = useRef(scale);
  useEffect(() => {
    // Another zoom: the same text again, sharp at the new scale.
    if (drawnAt.current !== scale) {
      drawnAt.current = scale;
      drawn.current = null;
    }
    void pump();
    // The pump reads the store; a new layout or scale is what starts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laid, scale]);
  // A style change (DSN-118) wrote the page: the text as typed is drawn again in the new style.
  const look = editor.look;
  const lookAt = useRef(look);
  useEffect(() => {
    if (lookAt.current === look) return;
    lookAt.current = look;
    drawn.current = null;
    void pump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look]);
  // The pause after typing: whether the text as typed can be written, behind its preview. The
  // next key, or leaving, gives it up.
  const tooHeavy = useRef(false);
  useEffect(() => {
    if (laid.edit === null || settling || busy || tooHeavy.current) return;
    const given = new AbortController();
    const { signal } = given;
    const check = async () => {
      await ready();
      if (signal.aborted) return;
      const found = await checkParagraph(textPages(), session, signal);
      if (found === 'unchecked') tooHeavy.current = true;
      else if (found !== 'writable' && !signal.aborted) noteParagraphCheck(session, found);
    };
    const timer = window.setTimeout(() => {
      check().catch(() => undefined);
    }, PAGE_CHECK_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      given.abort();
    };
    // Once per layout and style: the caret moving in the text changes nothing of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laid, look, settling, busy]);

  const offsetAt = (clientX: number, clientY: number) =>
    offsetAtPoint(session.lines, toTextSpace(block, toUser(clientX, clientY)));

  const onInput = () => {
    const el = field.current;
    const open = currentParagraph();
    if (!el || !open) return;
    const s = open.session.state;
    const was = s.text;
    const now = el.value;
    const max = Math.min(was.length, now.length);
    let p = 0;
    while (p < max && was.charCodeAt(p) === now.charCodeAt(p)) p += 1;
    let q = 0;
    while (
      q < max - p &&
      was.charCodeAt(was.length - 1 - q) === now.charCodeAt(now.length - 1 - q)
    ) {
      q += 1;
    }
    let state = replaceRange(s, { start: p, end: was.length - q }, now.slice(p, now.length - q));
    // Unchanged by composing (NFC): the field's own selection, a composition's included.
    if (state.text === now) {
      const { anchor, focus } = fieldSelection(el);
      state = withSelection(state, anchor, focus);
    }
    apply(updateParagraph(open.session, state));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    const open = currentParagraph();
    if (!open) {
      if (event.key !== 'Tab') event.preventDefault();
      return;
    }
    const { state: s, lines: l } = open.session;
    const mod = event.metaKey || event.ctrlKey;
    const shift = event.shiftKey;
    let next: ParagraphState | null = null;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      void ready().then(() => commit());
      return;
    }
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !mod && !event.altKey) {
      next = moveVertical(s, l, event.key === 'ArrowUp' ? -1 : 1, shift);
    } else if ((event.key === 'Home' || event.key === 'End') && !mod) {
      next = moveLineEdge(s, l, event.key === 'Home' ? 'start' : 'end', shift);
    } else if (
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
      event.metaKey &&
      !event.ctrlKey
    ) {
      // Cmd+Left and Right go to the edges of the laid-out line, as on a Mac.
      next = moveLineEdge(s, l, event.key === 'ArrowLeft' ? 'start' : 'end', shift);
    }
    if (next === null) return;
    event.preventDefault();
    apply(updateParagraph(open.session, next));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const open = currentParagraph();
    if (!open || (event.pointerType === 'mouse' && event.button !== 0)) return;
    // The field keeps the focus; the page's own selection never starts here.
    event.preventDefault();
    const other = blockUnder(
      block,
      lines,
      toTextSpace(block, toUser(event.clientX, event.clientY)),
      {
        x: event.clientX,
        y: event.clientY,
      },
    );
    if (other !== undefined) {
      const { clientX, clientY } = event;
      other.focus({ preventScroll: true });
      other.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX, clientY }));
      return;
    }
    field.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = event.pointerId;
    const offset = offsetAt(event.clientX, event.clientY);
    apply(updateParagraph(open.session, moveTo(open.session.state, offset, event.shiftKey)));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const open = currentParagraph();
    if (!open || dragging.current !== event.pointerId) return;
    const offset = offsetAt(event.clientX, event.clientY);
    if (offset === open.session.state.focus) return;
    apply(updateParagraph(open.session, moveTo(open.session.state, offset, true)));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (dragging.current === event.pointerId) dragging.current = null;
  };
  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    const open = currentParagraph();
    if (!open) return;
    const word = wordRange(open.session.state.text, offsetAt(event.clientX, event.clientY));
    apply(updateParagraph(open.session, withSelection(open.session.state, word.start, word.end)));
  };

  const surface = linesBox(frame, block, lines, PAD) ?? cssBox(frame, block.box, PAD);
  const original = cssBox(frame, block.box, PAD);
  const left = Math.min(surface.left, original.left);
  const top = Math.min(surface.top, original.top);
  const area = {
    left,
    top,
    width: Math.max(surface.left + surface.width, original.left + original.width) - left,
    height: Math.max(surface.top + surface.height, original.top + original.height) - top,
  };
  const caret =
    settling || model.anchor !== model.focus
      ? undefined
      : caretSegment(frame, block, lines, model.focus);
  const marks = settling ? [] : selectionPolygons(frame, block, lines, selectionOf(model));
  const shown = clip === null ? null : bitmapPlace(frame, clip);

  // Written: what stands here stays on the page when this goes before the page is drawn anew.
  useLayoutEffect(() => {
    const { current: preview } = canvas;
    if (!settling || preview === null || shown === null) return;
    drawOnPage(pageIndex, (context) => {
      context.translate(shown.cx, shown.cy);
      context.rotate((shown.rotate * Math.PI) / 180);
      const { width, height } = shown;
      context.drawImage(preview, -width / 2, -height / 2, width, height);
    });
    // Once, as it was when it was written.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settling]);

  return (
    <>
      <canvas
        ref={canvas}
        className={styles.preview}
        data-edit-preview=""
        hidden={shown === null}
        style={
          shown === null
            ? undefined
            : {
                left: shown.cx - shown.width / 2,
                top: shown.cy - shown.height / 2,
                width: shown.width,
                height: shown.height,
                transform: shown.rotate === 0 ? undefined : `rotate(${shown.rotate}deg)`,
              }
        }
      />
      <svg className={styles.marks} width="100%" height="100%" aria-hidden="true">
        {marks.map((points) => (
          <polygon key={points} className={styles.selection} points={points} />
        ))}
        {caret ? (
          <line
            // A new place restarts the blink, so the caret shows while it moves.
            key={`${model.focus}:${model.text.length}`}
            className={styles.caret}
            data-edit-caret=""
            x1={caret.from.x}
            y1={caret.from.y}
            x2={caret.to.x}
            y2={caret.to.y}
          />
        ) : null}
      </svg>
      <div
        className={styles.editing}
        data-edit-anchor=""
        data-edit-editor="paragraph"
        data-settling={settling || undefined}
        style={area}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
      />
      <textarea
        ref={field}
        className={styles.field}
        style={area}
        aria-label={m.edit_field({ page: pageIndex + 1 })}
        aria-busy={busy || undefined}
        readOnly={settling || busy}
        wrap="off"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        data-edit-field=""
        onInput={onInput}
        onKeyDown={onKeyDown}
        onBlur={(event) => leaveOnBlur(event, block, ready)}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
          onInput();
        }}
      />
    </>
  );
}

/** A CSS family close to the run's font, for the line as it is typed (the edit keeps the font). */
function familyOf(font: { readonly monospace: boolean; readonly serif: boolean }): string {
  if (font.monospace) return 'ui-monospace, monospace';
  return font.serif ? 'serif' : 'sans-serif';
}

function LineEditor({
  editor,
  frame,
  onGone,
}: {
  readonly editor: Editor & { kind: 'line' };
  readonly frame: PageFrame;
  readonly onGone: () => void;
}) {
  const { session, settling, busy, pageIndex } = editor;
  const { run } = session;
  const field = useRef<HTMLInputElement>(null);
  useFocusBack(field, onGone);

  // Opened: the field holds the line, with what was typed while it opened, and the focus.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    const typed = takeTyped();
    const { start, end } = session.selection;
    const text = session.text.slice(0, start) + typed + session.text.slice(end);
    const opened =
      typed === ''
        ? session
        : setRunText(session, text, { start: start + typed.length, end: start + typed.length });
    if (opened !== session) changeLine(opened);
    el.value = opened.text;
    el.setSelectionRange(opened.selection.start, opened.selection.end);
    el.focus({ preventScroll: true });
    // Once per editor: it is keyed by its run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The engine checks the line a moment after typing stops: what the piece says comes from it.
  const text = session.text;
  useEffect(() => {
    if (text === run.text) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void checkRun(textPages(), { run, text })
        .then((result) => {
          if (live) noteCheck(text, result);
        })
        .catch(() => undefined);
    }, CHECK_DELAY_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [run, text]);

  const onInput = () => {
    const el = field.current;
    const open = editStore.getState().editor;
    if (!el || open?.kind !== 'line' || open.settling || open.busy) return;
    const next = setRunText(open.session, el.value, {
      start: el.selectionStart ?? el.value.length,
      end: el.selectionEnd ?? el.value.length,
    });
    changeLine(next);
    if (el.value !== next.text) el.value = next.text;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      void commit();
    }
  };

  const box = cssBox(frame, run.lineBox, 1);
  const angle = lineAngle(frame, run.glyphs);
  const at = orientedPlacement(box, angle);
  const size = run.fontSize * Math.hypot(run.matrix[2], run.matrix[3]) * frame.scale;
  const fill = run.fill;
  const color = fill ? `rgb(${fill[0]} ${fill[1]} ${fill[2]})` : '#000';
  const font = `${run.font.italic ? 'italic ' : ''}${run.font.bold ? 700 : 400} ${size.toFixed(2)}px / ${at.thickness.toFixed(2)}px ${familyOf(run.font)}`;

  // Written: as the paragraph's preview, the line as typed stays on the page.
  useLayoutEffect(() => {
    const { current: el } = field;
    if (!settling || el === null) return;
    const { backgroundColor, paddingLeft } = getComputedStyle(el);
    drawOnPage(pageIndex, (context) => {
      context.translate(at.left, at.top);
      context.rotate((angle * Math.PI) / 180);
      context.fillStyle = backgroundColor;
      context.fillRect(0, 0, el.offsetWidth, at.thickness);
      context.font = font;
      context.fillStyle = color;
      // Where a line box this high has its baseline.
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = context.measureText('');
      const baseline = (at.thickness + up - down) / 2;
      context.fillText(el.value, Number.parseFloat(paddingLeft), baseline);
    });
    // Once, as it was when it was written.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settling]);

  return (
    <input
      ref={field}
      className={styles.line}
      data-edit-anchor=""
      data-edit-editor="line"
      data-settling={settling || undefined}
      aria-label={m.edit_field({ page: pageIndex + 1 })}
      aria-busy={busy || undefined}
      readOnly={settling || busy}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      autoComplete="off"
      style={{
        left: at.left,
        top: at.top,
        minWidth: at.length,
        height: at.thickness,
        transform: angle === 0 ? undefined : `rotate(${angle}deg)`,
        font,
        color,
      }}
      onInput={onInput}
      onKeyDown={onKeyDown}
      onBlur={(event) => leaveOnBlur(event, session.run)}
    />
  );
}
