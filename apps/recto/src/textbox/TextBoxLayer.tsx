/**
 * The text box tool on a page (DSN-116): the select tool's layer (`PageMarks`) with the page's
 * text boxes as its targets, and the box being typed.
 *
 * - **A tap** on the page starts a box there, the caret in it (its first line centred on the
 *   tap), and the keyboard comes up: the box is drawn and focused within the tap itself (a tap
 *   before the face has loaded starts it too, shown and focused once the face is there). A tap on
 *   a text box opens its text again. With a box selected, a tap beside it deselects instead, as
 *   the other tools' do. A press while a box is open commits it and does nothing else; one while
 *   it is still being written does nothing, for it may yet have to stay open (TXT-31).
 * - **The box** is a field set in the box's face at the committed annotation's place, size and
 *   line breaks (`draftLayout`, `layoutTextBox`), so nothing moves when it is committed. Escape,
 *   a tap outside or the focus leaving (not to the pill) commits. A box opened again covers its
 *   old text with paper while it is typed.
 * - **Turned pages** (DSN-159). A box starts where it is tapped and reads upright there, however
 *   its page is turned: its place and its margin are the page's as shown. One opened again on a
 *   page turned since is typed turned, over its text as it lies.
 * - **The keyboard.** Where the browser says how much of the window it leaves (`visualViewport`),
 *   the page is scrolled so the box is not left behind it.
 */
import { type Measure, TEXT_BOX_LEADING, textBoxRectAt } from '@pdf-editor/app-core/annotations';
import { displayedSize, frameAt, type PageFrame, turnedBy } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import type { Annotation, FreeTextAnnotation } from '@pdf-editor/engine';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';

import { cssBox, cssToUser } from '../edit/geometry';
import { m } from '../i18n';
import { textStyle } from '../mark/choice';
import { keepAboveKeyboard } from '../reader/above-keyboard';
import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import { PageMarks } from '../select/SelectLayer';
import { deselectMark, type MarkPlace, markStore } from '../select/state';
import { boxCss, useTextBoxMeasure } from './boxing';
import {
  boxLeft,
  commitBox,
  draftLayout,
  editBox,
  noteMeasure,
  settled,
  startBox,
  type TextBoxDraft,
  textBoxStore,
  typeText,
} from './state';
import styles from './textbox.module.css';

/** A new box may grow to this far from the page's right edge, points. */
const MARGIN_PT = 36;
/** A box is started at least this far from the right edge, points, so it has room to grow. */
const ROOM_PT = 72;
/** A committed box waits at most this long for the page to paint it. */
const SETTLE_MAX_MS = 2000;

/** The open box's field, focused: called within the tap, so the keyboard comes up. */
function focusEditor(): void {
  document.querySelector<HTMLTextAreaElement>('[data-textbox-editor]')?.focus({
    preventScroll: true,
  });
}

export function TextBoxLayer(props: PageOverlayProps) {
  const measure = useTextBoxMeasure();
  const pageId = useStore(
    workspaceStore,
    (s) => activeDocument(s.workspace)?.pages[props.pageIndex]?.id,
  );
  const draft = useStore(textBoxStore, (s) => s.draft);
  const { frame, sourceId, index, pageIndex } = props;

  useEffect(() => {
    if (measure !== null) noteMeasure(measure);
  }, [measure]);

  const place: MarkPlace | null =
    sourceId === undefined || pageId === undefined
      ? null
      : { source: sourceId, index, pageIndex, pageId };

  /** The width a box `left` px from the edge of `page` may grow to, points: to the margin. */
  const margin = (page: PageFrame, left: number) =>
    Math.max(ROOM_PT, displayedSize(page).width - MARGIN_PT - left / page.scale);

  const open = (mark: FreeTextAnnotation) => {
    if (place === null || measure === null) return;
    const asRead = frameAt(frame, mark.upright ?? 0);
    const room = margin(asRead, cssBox(asRead, mark.rect).left);
    flushSync(() => editBox(place, mark, room, measure));
    focusEditor();
  };

  const tap = (at: { x: number; y: number }, mark: Annotation | undefined) => {
    if (place === null) return true;
    if (mark?.kind === 'free-text') {
      open(mark);
      return true;
    }
    if (markStore.getState().selected !== null) {
      deselectMark();
      return true;
    }
    const style = textStyle();
    const line = style.fontSize * TEXT_BOX_LEADING;
    const last = displayedSize(frame).width - MARGIN_PT - ROOM_PT;
    const left = Math.min(at.x, last * frame.scale);
    const top = cssToUser(frame, { x: left, y: at.y - (line / 2) * frame.scale });
    flushSync(() => startBox(place, top, margin(frame, left), style, frame.rotation));
    focusEditor();
    return true;
  };

  const press = () => {
    const open = textBoxStore.getState().draft;
    if (open === null || open.settling || measure === null) return false;
    void commitBox(measure);
    return true;
  };

  const mine = draft !== null && draft.place.pageId === pageId ? draft : null;

  return (
    <PageMarks
      {...props}
      tool={{
        name: 'textbox',
        takes: (a) => a.kind === 'free-text',
        tap,
        press,
        tapSelected: (mark) => {
          if (mark.kind === 'free-text') open(mark);
        },
        children:
          mine && measure ? (
            <Editor draft={mine} frame={frame} measure={measure} pageIndex={pageIndex} />
          ) : null,
      }}
    />
  );
}

/** The box being typed. */
function Editor({
  draft,
  frame,
  measure,
  pageIndex,
}: {
  readonly draft: TextBoxDraft;
  readonly frame: PageFrame;
  readonly measure: Measure;
  readonly pageIndex: number;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const { upright, fontSize, color } = draft;
  const left = boxLeft(draft);
  const box = cssBox(frame, textBoxRectAt(draft.top, draftLayout(draft, measure), upright));

  // A box started before the face had loaded takes the focus when it shows.
  useEffect(() => {
    if (document.activeElement !== field.current) field.current?.focus({ preventScroll: true });
  }, []);

  // The box stays clear of the keyboard as it comes up and as the box grows.
  useLayoutEffect(() => {
    if (!field.current || draft.settling) return;
    return keepAboveKeyboard(field.current);
  }, [draft.settling, box.height, box.top]);

  // A committed box goes once the page shows it.
  useEffect(() => {
    if (!draft.settling) return;
    const canvas = document.querySelector<HTMLCanvasElement>(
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
  }, [draft.settling, pageIndex]);

  return (
    <textarea
      ref={field}
      className={styles.editor}
      data-textbox-editor=""
      data-again={draft.box === null ? undefined : ''}
      data-edit-anchor={left ? undefined : ''}
      data-settling={left ? '' : undefined}
      aria-label={m.textbox_field()}
      value={draft.text}
      readOnly={left}
      spellCheck={false}
      autoCapitalize="sentences"
      wrap="soft"
      style={boxCss(box, turnedBy(frame, upright), fontSize, frame.scale, color)}
      onChange={(event) => {
        const el = event.currentTarget;
        // A pasted tab is typed as it will be drawn, a space (`drawnText`); the caret stays.
        if (el.value.includes('\t')) {
          const { selectionStart, selectionEnd } = el;
          el.value = el.value.replaceAll('\t', ' ');
          el.setSelectionRange(selectionStart, selectionEnd);
        }
        typeText(el.value);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        void commitBox(measure);
      }}
      onBlur={(event) => {
        const to = event.relatedTarget;
        if (to instanceof Element && to.closest('[data-piece="textbox"], [data-piece="edit"]'))
          return;
        // The window lost focus (another app): the box waits for the person to come back.
        if (!document.hasFocus()) return;
        void commitBox(measure);
      }}
    />
  );
}
