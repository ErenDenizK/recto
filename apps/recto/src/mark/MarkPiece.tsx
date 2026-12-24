/**
 * The marking tools' pill in the frame's bottom band (DSN-115), where the edit mode's pill
 * stands (`piecePlace`), on the page pill's line.
 *
 * - **Pen:** its four inks as dots, a divider, its three widths as dots of growing size; the
 *   chosen ink and width are pucked, as the rail marks its tool.
 * - **Highlighter:** its four tints; one width, so no widths.
 * - **Eraser** (DSN-131): what it takes (the whole stroke, or only what it passes over), a
 *   divider, its four sizes as rings, as its cursor draws them.
 *
 * Nothing else: the choice is kept on this device (`choice.ts`).
 */
import { ERASER_SIZES, type EraserMode } from '@pdf-editor/app-core/ink';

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
import { piecePlace } from '../edit/geometry';
import { IconErasePart, IconEraseStroke } from '../edit/icons';
import { RAIL_ITEMS } from '../edit/tools';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import { choose, HIGHLIGHT_COLOURS, PEN_COLOURS, PEN_WIDTHS, useChoice } from './choice';
import { eraserStore } from './erase';
import type { MarkTool } from './input';
import styles from './mark.module.css';
import { paint } from './paint';

const PEN_ITEMS: readonly Item[] = [...ctls(PEN_COLOURS.length), DIV, ...ctls(PEN_WIDTHS.length)];
const HIGHLIGHT_ITEMS: readonly Item[] = ctls(HIGHLIGHT_COLOURS.length);
const ERASER_MODES: readonly EraserMode[] = ['stroke', 'partial'];
const ERASER_ITEMS: readonly Item[] = [
  ...ctls(ERASER_MODES.length),
  DIV,
  ...ctls(ERASER_SIZES.length),
];

/** The eraser sizes' rings, px: the smaller ones as they are, the largest as a control holds. */
const ERASER_RING_PX = [6, 12, 20, 28] as const;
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
const eraserLabel = [() => m.eraser_stroke(), () => m.eraser_part()];
const eraserSizeLabel = [
  () => m.size_small(),
  () => m.size_medium(),
  () => m.size_large(),
  () => m.size_largest(),
];

export function MarkPiece({ pill, tool }: { readonly pill: Rect; readonly tool: MarkTool }) {
  const { sys: s } = useStage();
  const dock = useDock();
  const choice = useChoice();

  const eraserMode = useStore(eraserStore, (e) => e.mode);
  const eraserSize = useStore(eraserStore, (e) => e.size);
  const place = (items: readonly Item[]) =>
    piecePlace(s, null, runLength(s, items), pill, { rect: rail(s, dock, RAIL_ITEMS), dock });

  if (tool === 'eraser') {
    return (
      <Piece
        name="mark"
        label={m.eraser_style_label()}
        rect={place(ERASER_ITEMS)}
        items={ERASER_ITEMS}
        selected={[
          ERASER_MODES.indexOf(eraserMode),
          ERASER_MODES.length + 1 + ERASER_SIZES.indexOf(eraserSize),
        ]}
        tipSide="top"
      >
        {ERASER_MODES.map((mode, i) => (
          <IconButton
            key={mode}
            label={eraserLabel[i]?.() ?? ''}
            selected={mode === eraserMode}
            data-eraser-mode={mode}
            onClick={() => eraserStore.getState().setMode(mode)}
          >
            {mode === 'stroke' ? <IconEraseStroke /> : <IconErasePart />}
          </IconButton>
        ))}
        <Divider />
        {ERASER_SIZES.map((size, i) => (
          <IconButton
            key={size}
            label={eraserSizeLabel[i]?.() ?? ''}
            selected={size === eraserSize}
            data-eraser-size={size}
            onClick={() => eraserStore.getState().setSize(size)}
          >
            <span
              className={styles.ringDot}
              style={{ width: ERASER_RING_PX[i], height: ERASER_RING_PX[i] }}
            />
          </IconButton>
        ))}
      </Piece>
    );
  }

  const pen = tool === 'pen';
  const items = pen ? PEN_ITEMS : HIGHLIGHT_ITEMS;

  return (
    <Piece
      name="mark"
      label={pen ? m.pen_style_label() : m.highlighter_style_label()}
      rect={place(items)}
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
              <span className={styles.swatch} style={paint(colour)} />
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
              <span className={styles.swatch} style={paint(colour)} />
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
