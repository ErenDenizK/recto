/**
 * The marking tools' pill in the frame's bottom band (DSN-115), where the edit mode's pill
 * stands (`piecePlace`), on the page pill's line.
 *
 * - **Pen** (DSN-187): four pens, each a dot of its colour as large as its line is thick; the taken
 *   one is pucked, as the rail marks its tool. A tap takes a pen; a press on the taken one opens
 *   its colour and width in a flyout above the pill, which stays open so that both can be set.
 * - **Highlighter:** its four tints; one width, so no widths.
 * - **Eraser** (DSN-131): what it takes (the whole stroke, or only what it passes over), a
 *   divider, its four sizes as rings, as its cursor draws them.
 *
 * Nothing else: the choice is kept on this device (`choice.ts`).
 */
import { ERASER_SIZES, type EraserMode } from '@pdf-editor/app-core/ink';
import { type ReactNode, useId, useState } from 'react';

import {
  ArrivalContext,
  ctls,
  DIV,
  Divider,
  Flyout,
  IconButton,
  type Item,
  itemRect,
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
import { getLocale, m } from '../i18n';
import { useStore } from '../reader/use-store';
import {
  changePen,
  choose,
  colourName,
  HIGHLIGHT_COLOURS,
  type Pen,
  PEN_COLOURS,
  PEN_WIDTHS,
  useChoice,
} from './choice';
import { eraserStore } from './erase';
import type { MarkTool } from './input';
import styles from './mark.module.css';
import { paint } from './paint';

const PEN_STYLE_ITEMS: readonly Item[] = [
  ...ctls(PEN_COLOURS.length),
  DIV,
  ...ctls(PEN_WIDTHS.length),
];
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
/** The pens' diameters, px, thin to thick: the thickest is the swatch's own size. */
const PEN_DOT_PX = [12, 18, 24] as const;

const widthLabel = [() => m.width_thin(), () => m.width_medium(), () => m.width_thick()];
/** What a pen is called: "Blue, medium". */
const penName = ({ colour, width }: Pen): string =>
  m.pen_name({
    colour: colourName(colour),
    width: (widthLabel[width]?.() ?? '').toLocaleLowerCase(getLocale()),
  });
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
  const styleId = useId();
  const [styling, setStyling] = useState(false);
  // A rail button pressed by key sends no press that would close it.
  if (styling && tool !== 'pen') setStyling(false);

  const eraserMode = useStore(eraserStore, (e) => e.mode);
  const eraserSize = useStore(eraserStore, (e) => e.size);
  const place = (items: readonly Item[]) =>
    piecePlace(s, null, runLength(s, items), pill, { rect: rail(s, dock, RAIL_ITEMS), dock });

  const penItems = ctls(choice.pens.length);
  const pens = place(penItems);
  const inks: readonly string[] = PEN_COLOURS;

  let row: ReactNode;
  if (tool === 'eraser') {
    row = (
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
  } else if (tool === 'highlighter') {
    row = (
      <Piece
        name="mark"
        label={m.highlighter_style_label()}
        rect={place(HIGHLIGHT_ITEMS)}
        items={HIGHLIGHT_ITEMS}
        selected={[choice.highlight]}
        tipSide="top"
      >
        {HIGHLIGHT_COLOURS.map((colour, i) => (
          <IconButton
            key={colour}
            label={colourName(colour)}
            selected={i === choice.highlight}
            data-colour={colour}
            onClick={() => choose({ highlight: i })}
          >
            <span className={styles.swatch} style={paint(colour)} />
          </IconButton>
        ))}
      </Piece>
    );
  } else {
    row = (
      <Piece
        name="mark"
        label={m.pens_label()}
        rect={pens}
        items={penItems}
        selected={[choice.pen]}
        tipSide="top"
      >
        {choice.pens.map((pen, i) => {
          const taken = i === choice.pen;
          const px = PEN_DOT_PX[pen.width];
          return (
            <IconButton
              // A pen is its place in the row; two may be alike.
              key={i}
              label={taken ? m.pen_taken({ name: penName(pen) }) : penName(pen)}
              selected={taken}
              expanded={taken ? styling : undefined}
              quiet={styling}
              aria-controls={taken ? styleId : undefined}
              data-pen={i}
              data-colour={pen.colour}
              data-width={PEN_WIDTHS[pen.width]}
              onClick={() => {
                if (!taken) choose({ pen: i });
                setStyling(taken && !styling);
              }}
            >
              <span
                className={styles.swatch}
                style={{ ...paint(pen.colour), width: px, height: px }}
              />
            </IconButton>
          );
        })}
      </Piece>
    );
  }

  const taken = choice.pens[choice.pen];
  // One element whatever the tool, so one pill turns into the next.
  return (
    <>
      {row}
      {/* Its own piece, not one that comes in over the stage's edge as the tools' pills do. */}
      <ArrivalContext value={null}>
        <Flyout
          id={styleId}
          label={m.pen_style_label()}
          open={styling}
          onClose={() => setStyling(false)}
          rail={pens}
          opener={itemRect(s, pens, penItems, choice.pen, false)}
          // Upwards, whichever edge the rail is on: the pill lies along the stage's bottom.
          dock="bottom"
          group="mark"
          items={PEN_STYLE_ITEMS}
          selected={[
            taken && inks.includes(taken.colour) ? inks.indexOf(taken.colour) : null,
            PEN_COLOURS.length + 1 + (taken?.width ?? 0),
          ]}
        >
          {PEN_COLOURS.map((colour) => (
            <IconButton
              key={colour}
              label={colourName(colour)}
              selected={colour === taken?.colour}
              data-colour={colour}
              onClick={() => changePen({ colour })}
            >
              <span className={styles.swatch} style={paint(colour)} />
            </IconButton>
          ))}
          <Divider />
          {WIDTH_DOT_PX.map((px, i) => (
            <IconButton
              key={px}
              label={widthLabel[i]?.() ?? ''}
              selected={i === taken?.width}
              data-width={PEN_WIDTHS[i]}
              onClick={() => changePen({ width: i })}
            >
              <span className={styles.widthDot} style={{ width: px, height: px }} />
            </IconButton>
          ))}
        </Flyout>
      </ArrivalContext>
    </>
  );
}
