/**
 * What an open text editor shows on its page (DSN-109), apart from where its keys come from: the
 * large screen's editor lies on the page (`TextLayer.tsx`), the phone's is in the bar (DSN-178).
 *
 * - **A paragraph** is the engine's dry run of the edit, one in flight at a time, the latest text
 *   winning, so it is the document's own font, size and colour, exactly what will be written.
 * - **A line** is typed in a CSS face close to its own, on paper.
 * - **Written**, what stands here is drawn into the page's picture, which shows the old words for a
 *   moment still (DSN-172).
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import {
  checkParagraph,
  checkRun,
  type ParagraphSession,
  paragraphDraft,
  replaceRange,
  type RunSession,
  updateParagraph,
} from '@pdf-editor/app-core/text-edit';
import { lineAngle, orientedPlacement, type PageFrame } from '@pdf-editor/app-core/viewer';
import type { LocatedRun, ParagraphBlock } from '@pdf-editor/engine';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { drawOnPage } from './on-page';
import { bitmapPlace, cssBox } from './on-sheet';
import { type Editor, editStore, noteCheck, noteParagraphCheck, textPages } from './state';

type Rect = ParagraphBlock['box'];

/** Pause after the last key before the engine checks a line (the old editor's 300 ms). */
const CHECK_DELAY_MS = 300;
/** Pause after the last key before the engine checks a paragraph against its whole page. */
const PAGE_CHECK_DELAY_MS = 500;
/** A commit waits at most this long for the preview of the text as typed. */
const SETTLE_MAX_MS = 2000;

/** The open paragraph `editor` as its text will stand on the page. */
export function useParagraphPreview(
  editor: Editor & { readonly kind: 'paragraph' },
  frame: PageFrame,
  dpr: number,
) {
  const { session, settling, busy, source, index, pageIndex } = editor;
  const canvas = useRef<HTMLCanvasElement>(null);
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
  const view = useRef({ frame, dpr });
  useLayoutEffect(() => {
    view.current = { frame, dpr };
  });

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

  /** Where the canvas lies; undefined while the page itself shows the text. */
  const place: CSSProperties | undefined =
    shown === null
      ? undefined
      : {
          left: shown.cx - shown.width / 2,
          top: shown.cy - shown.height / 2,
          width: shown.width,
          height: shown.height,
          transform: shown.rotate === 0 ? undefined : `rotate(${shown.rotate}deg)`,
        };
  return {
    canvas,
    place,
    /** The session of the text drawn: its lines are those on the page. */
    drawn: drawing.session,
    /** Resolves once the preview shows the text as typed, or gives up. */
    ready,
  };
}

/** Has the engine check a line a moment after typing stops: what is said of it comes from that. */
export function useLineCheck({ run, text }: RunSession): void {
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
}

/** A CSS family close to the run's font, for the line as it is typed (the edit keeps the font). */
function familyOf(font: { readonly monospace: boolean; readonly serif: boolean }): string {
  if (font.monospace) return 'ui-monospace, monospace';
  return font.serif ? 'serif' : 'sans-serif';
}

/** How a line lies on its page as it is typed, and its angle there. */
export function lineLook(frame: PageFrame, run: LocatedRun) {
  const box = cssBox(frame, run.lineBox, 1);
  const angle = lineAngle(frame, run.glyphs);
  const at = orientedPlacement(box, angle);
  const size = run.fontSize * Math.hypot(run.matrix[2], run.matrix[3]) * frame.scale;
  const fill = run.fill;
  const color = fill ? `rgb(${fill[0]} ${fill[1]} ${fill[2]})` : '#000';
  const font = `${run.font.italic ? 'italic ' : ''}${run.font.bold ? 700 : 400} ${size.toFixed(2)}px / ${at.thickness.toFixed(2)}px ${familyOf(run.font)}`;
  const style: CSSProperties = {
    left: at.left,
    top: at.top,
    minWidth: at.length,
    height: at.thickness,
    transform: angle === 0 ? undefined : `rotate(${angle}deg)`,
    font,
    color,
  };
  return { at, angle, color, font, style };
}

/** Written: as the paragraph's preview, the line as typed (`text`, in `el`) stays on the page. */
export function keepLine(
  pageIndex: number,
  el: HTMLElement,
  text: string,
  { at, angle, color, font }: ReturnType<typeof lineLook>,
): void {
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
    context.fillText(text, Number.parseFloat(paddingLeft), baseline);
  });
}
