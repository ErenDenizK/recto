/**
 * The state sheet: a control in each of its states (rest, hover, pressed, selected, disabled,
 * focus, with its tooltip) and the primary button in its, each on its own small piece over a
 * sample page, so every state is seen on glass as well as on the ground. Under them the
 * legibility floor (GLS-31): a piece with text, an icon and a disabled icon over the darkest page
 * and over a white one, where the system page's checks measure the contrast.
 */
import { Fragment } from 'react';

import {
  Button,
  buttonLength,
  CTL,
  capLength,
  IconButton,
  IconPen,
  IconSearch,
  type Item,
  Piece,
  runLength,
  type Size,
  Stage,
  sys as makeSys,
  snap,
  textWidth,
} from '../design';
import pieceStyles from '../design/pieces/pieces.module.css';
import { m } from '../i18n';
import { PH, PW } from './sample';
import { FlatPage, SamplePage } from './SamplePage';
import styles from './system-page.module.css';

const ONE = [CTL];
const LEFT = 64;
const STEP = 140;
const TOP = 64;
const CAPTION_W = 120;
const CAPTION_GAP = 12;
const PAGE_W = 640;
/** The floor row's pages: the darkest paper and white, side by side under the sample page. */
const FLATS = [
  { name: 'floor-dark', colour: '#000000' },
  { name: 'floor-white', colour: '#ffffff' },
] as const;
const FLAT_W = 320;
const FLAT_M = 40;

type ControlState = 'rest' | 'hover' | 'pressed' | 'selected' | 'disabled' | 'focus' | 'tooltip';
type ButtonState = 'rest' | 'pressed' | 'disabled' | 'focus';

const CONTROL_STATES: readonly ControlState[] = [
  'rest',
  'hover',
  'pressed',
  'selected',
  'disabled',
  'focus',
  'tooltip',
];
const BUTTON_STATES: readonly ButtonState[] = ['rest', 'pressed', 'disabled', 'focus'];

const caption = (state: ControlState): string =>
  ({
    rest: m.state_rest(),
    hover: m.state_hover(),
    pressed: m.state_pressed(),
    selected: m.state_selected(),
    disabled: m.state_disabled(),
    focus: m.state_focus(),
    tooltip: m.state_tooltip(),
  })[state];

export function StatesStage({ size, night }: { size: Size; night: boolean }) {
  const s = makeSys(size);
  const buttonW = buttonLength(textWidth(m.export()));
  const row2 = TOP + s.T + 72;
  const pageH = PAGE_W * (PH / PW);
  const row3 = snap((2 * pageH) / 3 + 32 + FLAT_M);
  const height = row3 + s.T + FLAT_M + 64;
  const flatCaption = (name: (typeof FLATS)[number]['name']) =>
    name === 'floor-dark' ? m.state_floor_dark() : m.state_floor_white();
  const flatX = (i: number) => s.W / 2 + (i === 0 ? -FLAT_W - 16 : 16);

  return (
    <Stage
      name="states"
      label={m.system_states()}
      size={size}
      theme={night ? 'night' : 'day'}
      height={height}
      backdrop={
        <>
          <SamplePage n={4} x={(s.W - PAGE_W) / 2} y={-pageH / 3} w={PAGE_W} h={pageH} />
          {FLATS.map((flat, i) => (
            <FlatPage
              key={flat.name}
              colour={flat.colour}
              x={flatX(i)}
              y={row3 - FLAT_M}
              w={FLAT_W}
              h={s.T + 2 * FLAT_M}
            />
          ))}
        </>
      }
    >
      {CONTROL_STATES.map((state, i) => {
        const x = LEFT + i * STEP;
        return (
          <Fragment key={state}>
            <Piece
              name={`state-${state}`}
              label={caption(state)}
              rect={{ x, y: TOP, w: s.T, h: s.T }}
              items={ONE}
              selected={state === 'selected' ? [0] : undefined}
              preview={state === 'pressed' ? 'pressed' : undefined}
              tipSide="top"
            >
              <IconButton
                label={m.tool_pen()}
                selected={state === 'selected'}
                disabled={state === 'disabled'}
                preview={
                  state === 'hover' ||
                  state === 'pressed' ||
                  state === 'focus' ||
                  state === 'tooltip'
                    ? state
                    : undefined
                }
              >
                <IconPen />
              </IconButton>
            </Piece>
            <span
              className={styles.caption}
              style={{ left: x + s.T / 2 - CAPTION_W / 2, top: TOP + s.T + CAPTION_GAP }}
            >
              {caption(state)}
            </span>
          </Fragment>
        );
      })}
      {BUTTON_STATES.map((state, i) => {
        const x = LEFT + i * (buttonW + STEP - s.T);
        return (
          <Fragment key={state}>
            <Button
              className={styles.placed}
              style={{ left: x, top: row2, width: buttonW }}
              disabled={state === 'disabled'}
              preview={state === 'pressed' || state === 'focus' ? state : undefined}
            >
              {m.export()}
            </Button>
            <span
              className={styles.caption}
              style={{ left: x + buttonW / 2 - CAPTION_W / 2, top: row2 + s.T + CAPTION_GAP }}
            >
              {caption(state)}
            </span>
          </Fragment>
        );
      })}
      {FLATS.map((flat, i) => {
        const cap = capLength(textWidth(flatCaption(flat.name)));
        const items: Item[] = [{ kind: 'cap', len: cap }, CTL, CTL];
        const w = runLength(s, items);
        return (
          <Piece
            key={flat.name}
            name={flat.name}
            label={flatCaption(flat.name)}
            rect={{ x: snap(flatX(i) + (FLAT_W - w) / 2), y: row3, w, h: s.T }}
            items={items}
          >
            <span className={pieceStyles.cap} data-cap="" style={{ width: cap }}>
              {flatCaption(flat.name)}
            </span>
            <IconButton label={m.tool_pen()}>
              <IconPen />
            </IconButton>
            <IconButton label={m.find()} disabled>
              <IconSearch />
            </IconButton>
          </Piece>
        );
      })}
    </Stage>
  );
}
