/**
 * The pill of a text selection at rest (DSN-164): highlight it, underline it, strike it through or
 * copy it, and nothing else. A mark takes the highlighter's present tint or the pen's present ink.
 * Any of them lets the selection go. It stands by the selected text (`pillPlace`) and comes and
 * goes as the edit mode's selection pill does (`Beside`). Tab reaches it from the pages and Escape
 * goes back to them (`resting.ts`).
 */
import { useSyncExternalStore } from 'react';

import {
  barEnd,
  Beside,
  type BesideAt,
  ctls,
  EDGE,
  GAP_OUT,
  IconButton,
  IconCopy,
  IconHighlighter,
  IconStrikethrough,
  IconUnderline,
  type Rect,
  runLength,
  useStage,
} from '../../design';
import { m } from '../../i18n';
import { markSelection } from './marking';
import { pillPlace } from './pill-place';
import { PILL, type Resting, restingStore } from './resting';

const ITEMS = ctls(4);

/** The press leaves the system's selection, and the keyboard, where they are. */
const keep = (event: { preventDefault(): void }) => event.preventDefault();

function Actions({ resting }: { readonly resting: Resting }) {
  const { selection, leave } = resting;
  const mark = (kind: Parameters<typeof markSelection>[0]) => () => {
    markSelection(kind, resting).catch((error: unknown) => {
      console.warn('Marking the text failed', error);
    });
    leave();
  };
  const copy = () => {
    selection.toClipboard();
    selection.clear();
    leave();
  };
  return (
    <>
      <IconButton
        label={m.textmarks_highlight()}
        data-text-mark="highlight"
        onMouseDown={keep}
        onClick={mark('highlight')}
      >
        <IconHighlighter />
      </IconButton>
      <IconButton
        label={m.textmarks_underline()}
        data-text-mark="underline"
        onMouseDown={keep}
        onClick={mark('underline')}
      >
        <IconUnderline />
      </IconButton>
      <IconButton
        label={m.textmarks_strikeout()}
        data-text-mark="strikeout"
        onMouseDown={keep}
        onClick={mark('strikeout')}
      >
        <IconStrikethrough />
      </IconButton>
      <IconButton
        label={m.textmarks_copy()}
        data-text-mark="copy"
        onMouseDown={keep}
        onClick={copy}
      >
        <IconCopy />
      </IconButton>
    </>
  );
}

/** `pagePill` is the frame's: the pill keeps above its line. */
export function TextPill({ pagePill }: { readonly pagePill: Rect }) {
  const { sys: s, toStage } = useStage();
  const resting = useSyncExternalStore(restingStore.subscribe, restingStore.getState);
  let at: BesideAt | null = null;
  if (resting !== null) {
    const top = barEnd(s) + GAP_OUT;
    const rows = resting.rows
      .map((box): Rect => {
        const [x, y] = toStage(box.x, box.y);
        const [x2, y2] = toStage(box.x + box.w, box.y + box.h);
        return { x, y, w: x2 - x, h: y2 - y };
      })
      // What the top bar's glass or the window's edge hides is not in view.
      .filter((row) => row.y + row.h > top && row.y < s.H && row.x + row.w > 0 && row.x < s.W);
    const room = { x: EDGE, y: top, w: s.W - 2 * EDGE, h: pagePill.y - GAP_OUT - top };
    const size = { w: runLength(s, ITEMS), h: s.T };
    const place = rows.length > 0 ? pillPlace(rows, size, room, resting.touch) : null;
    if (place !== null) {
      at = {
        ...place,
        anchor: rows[0] ?? place.rect,
        items: ITEMS,
        content: () => <Actions resting={resting} />,
      };
    }
  }
  return <Beside name={PILL} label={m.textmarks_label()} at={at} />;
}
