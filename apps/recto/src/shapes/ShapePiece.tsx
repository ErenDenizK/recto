/**
 * The shapes tool's pill in the frame's bottom band (DSN-117), where the pen's stands: the four
 * kinds (rectangle, ellipse, line, arrow) as icons drawn like the rail's, a divider, then the
 * pen's four inks and three widths, the same dots and the same remembered values as the pen's
 * (`choice.ts`; the kind is remembered with them). The chosen ones are pucked, as the rail marks
 * its tool. Nothing else: no fill, no dash, no corner.
 */
import type { ReactNode } from 'react';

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
import { IconArrow, IconEllipse, IconLine, IconRectangle } from '../edit/icons';
import { RAIL_ITEMS } from '../edit/tools';
import { m } from '../i18n';
import { choose, PEN_COLOURS, PEN_WIDTHS, SHAPES, useChoice } from '../mark/choice';
import dots from '../mark/mark.module.css';

const ITEMS: readonly Item[] = [
  ...ctls(SHAPES.length),
  DIV,
  ...ctls(PEN_COLOURS.length),
  DIV,
  ...ctls(PEN_WIDTHS.length),
];

/** The width dots' diameters, px, thin to thick: the pen's. */
const WIDTH_DOT_PX = [4, 8, 12] as const;

const KIND: readonly { readonly label: () => string; readonly icon: ReactNode }[] = [
  { label: () => m.shape_rectangle(), icon: <IconRectangle /> },
  { label: () => m.shape_ellipse(), icon: <IconEllipse /> },
  { label: () => m.shape_line(), icon: <IconLine /> },
  { label: () => m.shape_arrow(), icon: <IconArrow /> },
];
const colourLabel = [
  () => m.colour_black(),
  () => m.colour_blue(),
  () => m.colour_red(),
  () => m.colour_green(),
];
const widthLabel = [() => m.width_thin(), () => m.width_medium(), () => m.width_thick()];

export function ShapePiece({ pill }: { readonly pill: Rect }) {
  const { sys: s } = useStage();
  const dock = useDock();
  const choice = useChoice();
  const rect = piecePlace(s, null, runLength(s, ITEMS), pill, {
    rect: rail(s, dock, RAIL_ITEMS),
    dock,
  });
  const inks = SHAPES.length + 1;
  const widths = inks + PEN_COLOURS.length + 1;

  return (
    <Piece
      name="shapes"
      label={m.shape_style_label()}
      rect={rect}
      items={ITEMS}
      selected={[choice.shape, inks + choice.penColour, widths + choice.penWidth]}
      tipSide="top"
    >
      {KIND.map((kind, i) => (
        <IconButton
          key={SHAPES[i]}
          label={kind.label()}
          selected={i === choice.shape}
          data-shape={SHAPES[i]}
          onClick={() => choose({ shape: i })}
        >
          {kind.icon}
        </IconButton>
      ))}
      <Divider />
      {PEN_COLOURS.map((colour, i) => (
        <IconButton
          key={colour}
          label={colourLabel[i]?.() ?? ''}
          selected={i === choice.penColour}
          data-colour={colour}
          onClick={() => choose({ penColour: i })}
        >
          <span className={dots.swatch} style={{ background: colour }} />
        </IconButton>
      ))}
      <Divider />
      {WIDTH_DOT_PX.map((px, i) => (
        <IconButton
          key={px}
          label={widthLabel[i]?.() ?? ''}
          selected={i === choice.penWidth}
          data-width={PEN_WIDTHS[i]}
          onClick={() => choose({ penWidth: i })}
        >
          <span className={dots.widthDot} style={{ width: px, height: px }} />
        </IconButton>
      ))}
    </Piece>
  );
}
