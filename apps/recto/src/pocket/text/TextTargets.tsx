/**
 * The text of a page while text is being changed on the phone (DSN-178): each paragraph and stray
 * line is a button in a barely visible wash, and the one that is open shows its words as they will
 * stand. It lies over the page and with it, and leaves the fingers their scrolling and zooming.
 */
import { offsetAtPoint, toTextSpace } from '@pdf-editor/app-core/text-edit';
import { isSeen, type PageFrame } from '@pdf-editor/app-core/viewer';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import {
  type MouseEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { cssBox, cssToUser, openBox } from '../../edit/on-sheet';
import { keepLine, lineLook, useLineCheck, useParagraphPreview } from '../../edit/preview';
import { type Editor, editStore, settled } from '../../edit/state';
import { boxOf, lineKey, paragraphKey, type Target, targetText } from '../../edit/targets';
import { m } from '../../i18n';
import { whenPainted } from '../../mark/draw';
import type { PageOverlayProps } from '../../reader/overlay';
import { useStore } from '../../reader/use-store';
import styles from './text.module.css';
import { useTargets } from './use-targets';
import type { Writing } from './writing';

/** Room round a paragraph's box, CSS px. */
const PAD = 2;
const NONE: readonly Target[] = [];

interface OnPage {
  readonly writing: Writing;
  readonly page: PageOverlayProps;
}
type ToUser = (event: { readonly clientX: number; readonly clientY: number }) => {
  readonly x: number;
  readonly y: number;
};

/** Presses on `ref` itself, a place on the page and no control: heard, not offered. */
function usePresses(
  ref: RefObject<HTMLElement | null>,
  press: (event: globalThis.MouseEvent) => void,
) {
  const now = useRef(press);
  useLayoutEffect(() => {
    now.current = press;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const given = new AbortController();
    const { signal } = given;
    // The field keeps the focus, and the phone its keyboard.
    el.addEventListener('mousedown', (event) => event.preventDefault(), { signal });
    el.addEventListener(
      'click',
      (event) => {
        if (event.target === el) now.current(event);
      },
      { signal },
    );
    return () => given.abort();
  }, [ref]);
}

export function TextTargets({ writing, page }: OnPage) {
  if (page.sourceId === undefined) return null;
  return <Targets writing={writing} page={page} source={page.sourceId} />;
}

/** Where the text that was open begins, on its page: its button is there, whatever its key by now. */
const beginOf = (editor: Editor) => {
  const [key, box] =
    editor.kind === 'paragraph'
      ? [paragraphKey(editor.session.block), editor.session.block.box]
      : [lineKey(editor.session.run), editor.session.run.lineBox];
  return { key, x: box.x + 1, y: box.y + box.height - 2 };
};

function Targets({ writing, page, source }: OnPage & { readonly source: SourceId }) {
  const { index, pageIndex, frame, box, dpr } = page;
  const found = useTargets(source, index) ?? NONE;
  const targets = useMemo(
    () => found.filter((target) => isSeen(frame, boxOf(target))),
    [found, frame],
  );
  const editor = useStore(editStore, (state) => state.editor);
  const coming = useSyncExternalStore(writing.subscribe, () => writing.coming);
  const here = (place: { readonly source: SourceId; readonly index: number }) =>
    place.source === source && place.index === index;
  const open = editor !== null && here(editor) ? editor : null;
  const pressed = coming !== undefined && here(coming.place) ? coming.key : undefined;
  const openKey = open === null || open.settling ? undefined : beginOf(open).key;
  const layer = useRef<HTMLDivElement>(null);

  // A written editor goes once the page shows the change, or with the page.
  const settling = open?.settling === true;
  useEffect(() => {
    if (!settling) return;
    const sheet = layer.current?.parentElement?.querySelector(`[data-page-index="${pageIndex}"]`);
    const stop = whenPainted(sheet ?? null, settled);
    return () => {
      stop();
      settled();
    };
  }, [settling, pageIndex]);

  // The text that was closed has the focus again, until it goes on or other text is opened.
  const back = useRef<ReturnType<typeof beginOf> | null>(null);
  const last = useRef<Editor | null>(null);
  useEffect(() => {
    const closed = last.current !== null && (open === null || open.settling);
    if (closed && last.current !== null) back.current = beginOf(last.current);
    last.current = open === null || open.settling ? null : open;
    if (last.current !== null || coming !== undefined) back.current = null;
    if (back.current === null) return;
    const el = layer.current;
    const at = document.activeElement;
    // The bar took it as the field left; later it is only lost with a button read anew.
    const lost = at === null || at === document.body || at === el;
    if (!lost && !(closed && at.closest('[data-pocket-bar]'))) {
      if (!el?.contains(at)) back.current = null;
      return;
    }
    const { key, x, y } = back.current;
    const there = targets.filter((target) => {
      const r = boxOf(target);
      return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
    });
    const now = there.find((target) => target.key === key) ?? there[0];
    if (now === undefined) return;
    const button = el?.querySelector<HTMLElement>(`[data-key="${CSS.escape(now.key)}"]`);
    if (!button) return;
    button.dataset.back = '';
    button.focus({ preventScroll: true });
  }, [open, coming, targets]);

  const toUser: ToUser = ({ clientX, clientY }) => {
    const shown = layer.current?.getBoundingClientRect();
    if (shown === undefined) return { x: 0, y: 0 };
    // The page's shown size over its laid-out size: a zoom gesture's scale.
    const k = shown.width > 0 ? box.width / shown.width : 1;
    return cssToUser(frame, { x: (clientX - shown.left) * k, y: (clientY - shown.top) * k });
  };
  const press = (target: Target, event: MouseEvent<HTMLElement>) => {
    const place = { source, index, pageIndex };
    if (event.detail > 0) {
      const at = { x: event.clientX, y: event.clientY };
      writing.press(place, target, toUser(event), at);
      return;
    }
    // From a keyboard or a screen reader: its middle.
    const r = boxOf(target);
    const shown = event.currentTarget.getBoundingClientRect();
    const at = { x: shown.left + shown.width / 2, y: shown.top + shown.height / 2 };
    writing.press(place, target, { x: r.x + r.width / 2, y: r.y + r.height / 2 }, at);
  };

  usePresses(layer, () => writing.beside());

  return (
    <div
      ref={layer}
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-text-page={pageIndex}
      // The paper is white by night too: what lies on it is the day's.
      data-theme="day"
    >
      {open?.kind === 'paragraph' ? (
        <OpenParagraph
          key={`${open.session.block.ref.index}:${open.session.revision}`}
          writing={writing}
          editor={open}
          frame={frame}
          dpr={dpr}
          toUser={toUser}
        />
      ) : open?.kind === 'line' ? (
        <OpenLine
          key={`${open.session.run.charStart}:${open.session.revision}`}
          editor={open}
          frame={frame}
        />
      ) : null}
      {targets.map((target) => {
        if (target.key === openKey) return null;
        const b = cssBox(frame, boxOf(target), PAD);
        const refused = target.kind === 'line' && target.refusal !== undefined;
        return (
          <button
            key={target.key}
            type="button"
            className={styles.target}
            aria-label={m.edit_block({ text: targetText(target) })}
            data-text-target={target.kind}
            data-key={target.key}
            data-refused={refused || undefined}
            data-pressed={pressed === target.key || undefined}
            style={{ left: b.left, top: b.top, width: b.width, height: b.height }}
            // Where the focus came back to is not shown until a key is used.
            onKeyDown={(event) => delete event.currentTarget.dataset.back}
            onBlur={(event) => delete event.currentTarget.dataset.back}
            onClick={(event) => press(target, event)}
          />
        );
      })}
    </div>
  );
}

function OpenParagraph({
  writing,
  editor,
  frame,
  dpr,
  toUser,
}: {
  readonly writing: Writing;
  readonly editor: Editor & { readonly kind: 'paragraph' };
  readonly frame: PageFrame;
  readonly dpr: number;
  readonly toUser: ToUser;
}) {
  const { canvas, place, drawn, ready } = useParagraphPreview(editor, frame, Math.min(2, dpr));
  const { block } = editor.session;
  // What closes the text waits for its picture.
  const now = useRef(ready);
  useLayoutEffect(() => {
    now.current = ready;
  });
  useLayoutEffect(() => {
    return writing.draws(() => now.current());
  }, [writing]);
  const surface = useRef<HTMLDivElement>(null);
  usePresses(surface, (event) =>
    writing.caret(offsetAtPoint(drawn.lines, toTextSpace(block, toUser(event)))),
  );
  return (
    <>
      <div
        ref={surface}
        className={styles.open}
        data-text-open="paragraph"
        data-settling={editor.settling || undefined}
        style={openBox(frame, block, drawn.lines, PAD + 1)}
      />
      <canvas
        ref={canvas}
        className={styles.preview}
        data-edit-preview=""
        hidden={place === undefined}
        style={place}
      />
    </>
  );
}

function OpenLine({
  editor,
  frame,
}: {
  readonly editor: Editor & { readonly kind: 'line' };
  readonly frame: PageFrame;
}) {
  const { session, settling, pageIndex } = editor;
  useLineCheck(session);
  const [ref, setRef] = useState<HTMLSpanElement | null>(null);
  const look = lineLook(frame, session.run);
  useLayoutEffect(() => {
    if (settling && ref !== null) keepLine(pageIndex, ref, session.text, look);
    // Once, as it was when it was written.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settling]);
  return (
    <span
      ref={setRef}
      className={styles.line}
      data-text-open="line"
      data-settling={settling || undefined}
      style={look.style}
      aria-hidden="true"
    >
      {session.text}
    </span>
  );
}
