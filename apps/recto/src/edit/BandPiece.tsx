/**
 * The edit mode's one pill in the frame's bottom band (DSN-109, DSN-112): a line and the
 * actions that answer it, on the page pill's line (`piecePlace`), so it covers nothing being
 * worked on. The text tool puts its editor's note there, the image tool its hint, its actions
 * and its refusals, the sign tool its hint and its actions. Tied to something on a page (`anchored`: the open editor, the selected
 * image), it shows while that is in view and stands under the top bar when it reaches the band.
 */
import { Toolbar } from '@base-ui/react/toolbar';
import { viewStore } from '@pdf-editor/app-core/viewer';
import { useEffect, useState } from 'react';

import {
  capLength,
  DIV,
  Divider,
  type Item,
  Piece,
  type Rect,
  rail,
  runLength,
  textWidth,
  useDock,
  useStage,
} from '../design';
import pieceStyles from '../design/pieces/pieces.module.css';
import styles from './edit.module.css';
import { piecePlace } from './geometry';
import { imageStore } from './images';
import { signStore } from './signing';
import { editStore } from './state';
import { RAIL_ITEMS } from './tools';

export interface BandAction {
  readonly id: string;
  readonly label: string;
  readonly run: () => void;
}

/** The anchor on a page (`[data-edit-anchor]`), on the stage, while it is in view. */
export function useAnchor(watching: boolean): Rect | null {
  const { stage, toStage } = useStage();
  const [rect, setRect] = useState<Rect | null>(null);
  useEffect(() => {
    if (!watching) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const root = stage.current;
      const el = root?.querySelector<HTMLElement>('[data-edit-anchor]');
      if (!root || !el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      const [x, y] = toStage(r.left, r.top);
      const [x2, y2] = toStage(r.right, r.bottom);
      const s = root.getBoundingClientRect();
      const [w, h] = toStage(s.right, s.bottom);
      const shown = x2 > 0 && y2 > 0 && x < w && y < h;
      setRect((was) => {
        if (!shown) return null;
        const next = {
          x: Math.round(x),
          y: Math.round(y),
          w: Math.round(x2 - x),
          h: Math.round(y2 - y),
        };
        return was?.x === next.x && was.y === next.y && was.w === next.w && was.h === next.h
          ? was
          : next;
      });
    };
    const soon = () => {
      if (raf === 0) raf = requestAnimationFrame(read);
    };
    soon();
    const capture = { capture: true, passive: true } as const;
    window.addEventListener('scroll', soon, capture);
    window.addEventListener('resize', soon);
    const stopEdit = editStore.subscribe(soon);
    const stopView = viewStore.subscribe(soon);
    // A selected image or signature moved or written.
    const stopImage = imageStore.subscribe(soon);
    const stopSign = signStore.subscribe(soon);
    // A selected thing moved, sized or nudged by the pointer or the keys: its box's style changes
    // with no scroll and no store (`SelectionBox`).
    const moved = new MutationObserver((records) => {
      if (
        records.some(
          (r) => r.target instanceof Element && r.target.hasAttribute('data-edit-anchor'),
        )
      )
        soon();
    });
    if (stage.current) {
      moved.observe(stage.current, { subtree: true, attributes: true, attributeFilter: ['style'] });
    }
    return () => {
      moved.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', soon, capture);
      window.removeEventListener('resize', soon);
      stopEdit();
      stopView();
      stopImage();
      stopSign();
      // The next watch starts from nothing, not from where the last one ended.
      setRect(null);
    };
  }, [watching, stage, toStage]);
  return watching ? rect : null;
}

/**
 * The pill: `message` (none: actions only) and `actions`, divided. Nothing to say or offer, or
 * an anchor out of view, shows nothing.
 */
export function BandPiece({
  pill,
  label,
  message,
  actions,
  anchored,
}: {
  readonly pill: Rect;
  readonly label: string;
  readonly message: string | null;
  readonly actions: readonly BandAction[];
  readonly anchored: boolean;
}) {
  const { sys: s } = useStage();
  const dock = useDock();
  const showing = message !== null || actions.length > 0;
  const anchor = useAnchor(showing && anchored);

  const caps = actions.map((a) => capLength(textWidth(a.label)));
  const items: Item[] = [
    ...(message === null ? [] : [{ kind: 'cap' as const, len: capLength(textWidth(message)) }]),
    ...(message !== null && caps.length > 0 ? [DIV] : []),
    ...caps.map((len) => ({ kind: 'cap' as const, len })),
  ];

  return (
    <>
      <p className={styles.status} role="status">
        {message ?? ''}
      </p>
      {showing && (anchor !== null || !anchored) ? (
        <Piece
          name="edit"
          label={label}
          rect={piecePlace(s, anchor, runLength(s, items), pill, {
            rect: rail(s, dock, RAIL_ITEMS),
            dock,
          })}
          items={items}
          tipSide="bottom"
        >
          {message === null ? null : (
            <span
              className={pieceStyles.cap}
              data-cap=""
              data-edit-note=""
              style={{ width: items[0]?.kind === 'cap' ? items[0].len : 0 }}
            >
              {message}
            </span>
          )}
          {message !== null && actions.length > 0 ? <Divider /> : null}
          {actions.map((action, i) => (
            <Toolbar.Button
              key={action.id}
              className={pieceStyles.cap}
              data-cap=""
              data-choice={action.id}
              style={{ width: caps[i] }}
              onClick={action.run}
            >
              {action.label}
            </Toolbar.Button>
          ))}
        </Piece>
      ) : null}
    </>
  );
}
