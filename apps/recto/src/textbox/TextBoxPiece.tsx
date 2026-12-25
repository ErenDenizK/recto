/**
 * The text box tool's pill in the bottom band (DSN-116), where the marking tools' pill stands
 * (`piecePlace`), on the page pill's line: the pen's four inks as the same dots, a divider, and
 * three sizes, each a letter A at its size; the chosen ones pucked. The choice is kept with the
 * pen's (`mark/choice.ts`). With a box open it shows that box's ink and size, and a choice
 * changes the box as it is typed; the field keeps the keyboard.
 */
import { TEXT_BOX_SIZES } from '@pdf-editor/app-core/annotations';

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
import { RAIL_ITEMS } from '../edit/tools';
import { m } from '../i18n';
import { choose, PEN_COLOURS, useChoice } from '../mark/choice';
import markStyles from '../mark/mark.module.css';
import { paint } from '../mark/paint';
import { useStore } from '../reader/use-store';
import { boxLeft, styleBox, textBoxStore } from './state';
import styles from './textbox.module.css';

const ITEMS: readonly Item[] = [...ctls(PEN_COLOURS.length), DIV, ...ctls(TEXT_BOX_SIZES.length)];

/** The letters' sizes, px, small to large. */
const LETTER_PX = [12, 16, 21] as const;

const colourLabel = [
  () => m.colour_black(),
  () => m.colour_blue(),
  () => m.colour_red(),
  () => m.colour_green(),
];
const sizeLabel = [() => m.size_small(), () => m.size_medium(), () => m.size_large()];

/** The open box's field takes the keyboard back after a choice. */
function refocus(): void {
  document.querySelector<HTMLElement>('[data-textbox-editor]')?.focus({ preventScroll: true });
}

export function TextBoxPiece({ pill }: { readonly pill: Rect }) {
  const { sys: s } = useStage();
  const dock = useDock();
  const choice = useChoice();
  const draft = useStore(textBoxStore, (state) => state.draft);
  const open = draft !== null && !boxLeft(draft) ? draft : null;
  const colour = open
    ? Math.max(0, PEN_COLOURS.indexOf(open.color as (typeof PEN_COLOURS)[number]))
    : choice.textColour;
  const size = open
    ? TEXT_BOX_SIZES.indexOf(open.fontSize as (typeof TEXT_BOX_SIZES)[number])
    : choice.textSize;
  const rect = piecePlace(s, null, runLength(s, ITEMS), pill, {
    rect: rail(s, dock, RAIL_ITEMS),
    dock,
  });

  return (
    <Piece
      name="textbox"
      label={m.textbox_style_label()}
      rect={rect}
      items={ITEMS}
      selected={[colour, size < 0 ? null : PEN_COLOURS.length + 1 + size]}
      tipSide="top"
    >
      {PEN_COLOURS.map((value, i) => (
        <IconButton
          key={value}
          label={colourLabel[i]?.() ?? ''}
          selected={i === colour}
          data-colour={value}
          onClick={() => {
            choose({ textColour: i });
            styleBox({ color: value });
            refocus();
          }}
        >
          <span className={markStyles.swatch} style={paint(value)} />
        </IconButton>
      ))}
      <Divider />
      {TEXT_BOX_SIZES.map((value, i) => (
        <IconButton
          key={value}
          label={sizeLabel[i]?.() ?? ''}
          selected={i === size}
          data-size={value}
          onClick={() => {
            choose({ textSize: i });
            styleBox({ fontSize: value });
            refocus();
          }}
        >
          <span className={styles.size} style={{ fontSize: LETTER_PX[i] }} aria-hidden="true">
            A
          </span>
        </IconButton>
      ))}
    </Piece>
  );
}
