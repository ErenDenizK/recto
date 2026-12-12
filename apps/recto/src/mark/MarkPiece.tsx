/**
 * The marking tools' pill in the frame's bottom band (DSN-115), where the edit mode's pill
 * stands (`piecePlace`), on the page pill's line.
 *
 * - **Pen:** its four inks as dots, a divider, its three widths as dots of growing size; the
 *   chosen ink and width are pucked, as the rail marks its tool.
 * - **Highlighter:** its four tints; one width, so no widths.
 * - **Eraser:** one line that says what it does.
 *
 * Nothing else: the choice is kept on this device (`choice.ts`).
 */
import {
  ctls,
  DIV,
  Divider,
  IconButton,
  type Item,
  Piece,
  type Rect,
  rail,
  runLength,
  useDock,
  useStage,
} from '../design';
import { BandPiece } from '../edit/BandPiece';
import { piecePlace } from '../edit/geometry';
import { RAIL_ITEMS } from '../edit/tools';
import { m } from '../i18n';
import { choose, HIGHLIGHT_COLOURS, PEN_COLOURS, PEN_WIDTHS, useChoice } from './choice';
import type { MarkTool } from './input';
import styles from './mark.module.css';

const PEN_ITEMS: readonly Item[] = [...ctls(PEN_COLOURS.length), DIV, ...ctls(PEN_WIDTHS.length)];
const HIGHLIGHT_ITEMS: readonly Item[] = ctls(HIGHLIGHT_COLOURS.length);

/** The width dots' diameters, px, thin to thick. */
const WIDTH_DOT_PX = [4, 8, 12] as const;

const penColourLabel = [
  () => m.colour_black(),
  () => m.colour_blue(),
  () => m.colour_red(),
  () => m.colour_green(),
];
const widthLabel = [() => m.width_thin(), () => m.width_medium(), () => m.width_thick()];
const tintLabel = [
  () => m.colour_yellow(),
  () => m.colour_green(),
  () => m.colour_pink(),
  () => m.colour_blue(),
];

export function MarkPiece({ pill, tool }: { readonly pill: Rect; readonly tool: MarkTool }) {
  const { sys: s } = useStage();
  const dock = useDock();
  const choice = useChoice();

  if (tool === 'eraser') {
    return (
      <BandPiece
        pill={pill}
        label={m.tool_eraser()}
        message={m.mark_eraser_hint()}
        actions={[]}
        anchored={false}
      />
    );
  }

  const pen = tool === 'pen';
  const items = pen ? PEN_ITEMS : HIGHLIGHT_ITEMS;
  const rect = piecePlace(s, null, runLength(s, items), pill, {
    rect: rail(s, dock, RAIL_ITEMS),
    dock,
  });

  return (
    <Piece
      name="mark"
      label={pen ? m.pen_style_label() : m.highlighter_style_label()}
      rect={rect}
      items={items}
      selected={
        pen ? [choice.penColour, PEN_COLOURS.length + 1 + choice.penWidth] : [choice.highlight]
      }
      tipSide="top"
    >
      {pen
        ? PEN_COLOURS.map((colour, i) => (
            <IconButton
              key={colour}
              label={penColourLabel[i]?.() ?? ''}
              selected={i === choice.penColour}
              data-colour={colour}
              onClick={() => choose({ penColour: i })}
            >
              <span className={styles.swatch} style={{ background: colour }} />
            </IconButton>
          ))
        : HIGHLIGHT_COLOURS.map((colour, i) => (
            <IconButton
              key={colour}
              label={tintLabel[i]?.() ?? ''}
              selected={i === choice.highlight}
              data-colour={colour}
              onClick={() => choose({ highlight: i })}
            >
              <span className={styles.swatch} style={{ background: colour }} />
            </IconButton>
          ))}
      {pen ? <Divider /> : null}
      {pen
        ? WIDTH_DOT_PX.map((px, i) => (
            <IconButton
              key={px}
              label={widthLabel[i]?.() ?? ''}
              selected={i === choice.penWidth}
              data-width={PEN_WIDTHS[i]}
              onClick={() => choose({ penWidth: i })}
            >
              <span className={styles.widthDot} style={{ width: px, height: px }} />
            </IconButton>
          ))
        : null}
    </Piece>
  );
}
