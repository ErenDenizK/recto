/**
 * The open paragraph's style pill in the bottom band (DSN-118), where the editor's note stands:
 * the pen's four inks as dots (DSN-115), a divider, then B and I. The paragraph's own ink, bold
 * and slant are pucked, as the rail marks its tool; a colour that is none of the four marks no
 * dot. A press restyles the whole paragraph at once (PF-33) and leaves the caret and the typing
 * where they were: the controls never take the focus from the field by pointer.
 */
import type { MouseEvent } from 'react';

import {
  ctls,
  DIV,
  IconButton,
  type Item,
  Piece,
  type Rect,
  rail,
  runLength,
  useDock,
  useStage,
  Divider,
} from '../design';
import { m } from '../i18n';
import { PEN_COLOURS } from '../mark/choice';
import markStyles from '../mark/mark.module.css';
import { paint } from '../mark/paint';
import { useAnchor } from './BandPiece';
import styles from './edit.module.css';
import { piecePlace } from './geometry';
import { editStore, styleParagraph } from './state';
import { inkOf, INKS } from './style';
import { RAIL_ITEMS } from './tools';
import { useStore } from '../reader/use-store';

const ITEMS: readonly Item[] = [...ctls(PEN_COLOURS.length), DIV, ...ctls(2)];
const BOLD = PEN_COLOURS.length + 1;

const inkLabel = [
  () => m.colour_black(),
  () => m.colour_blue(),
  () => m.colour_red(),
  () => m.colour_green(),
];

/** A pointer press keeps the focus in the paragraph's field (the keyboard still reaches here). */
const keepFocus = (event: MouseEvent) => event.preventDefault();

export function StylePiece({ pill }: { readonly pill: Rect }) {
  const { sys: s } = useStage();
  const dock = useDock();
  const look = useStore(editStore, (state) =>
    state.editor?.kind === 'paragraph' ? state.editor.look : null,
  );
  const anchor = useAnchor(true);
  if (anchor === null) return null;
  const ink = look === null ? null : inkOf(look.fill);
  const bold = look?.bold === true;
  const italic = look?.italic === true;

  return (
    <Piece
      name="edit"
      label={m.edit_style_piece()}
      rect={piecePlace(s, anchor, runLength(s, ITEMS), pill, {
        rect: rail(s, dock, RAIL_ITEMS),
        dock,
      })}
      items={ITEMS}
      selected={[ink, bold ? BOLD : null, italic ? BOLD + 1 : null]}
      tipSide="bottom"
    >
      {INKS.map((rgb, i) => (
        <IconButton
          key={PEN_COLOURS[i]}
          label={inkLabel[i]?.() ?? ''}
          selected={i === ink}
          data-colour={PEN_COLOURS[i]}
          onMouseDown={keepFocus}
          onClick={() => {
            if (i !== ink) void styleParagraph({ fill: rgb });
          }}
        >
          <span className={markStyles.swatch} style={paint(PEN_COLOURS[i] ?? '')} />
        </IconButton>
      ))}
      <Divider />
      <IconButton
        label={m.edit_bold()}
        selected={bold}
        data-style="bold"
        data-switch=""
        onMouseDown={keepFocus}
        onClick={() => void styleParagraph({ bold: !bold })}
      >
        <span className={styles.styleLetter} data-style="bold" aria-hidden="true">
          B
        </span>
      </IconButton>
      <IconButton
        label={m.edit_italic()}
        selected={italic}
        data-style="italic"
        data-switch=""
        onMouseDown={keepFocus}
        onClick={() => void styleParagraph({ italic: !italic })}
      >
        <span className={styles.styleLetter} data-style="italic" aria-hidden="true">
          I
        </span>
      </IconButton>
    </Piece>
  );
}
