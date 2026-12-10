/**
 * The system page (`#system`): the design foundation shown from its real code (DSN-103,
 * DSN-104, GLS-30). The approved frame with the rail at its dock and the pen's flyout open, the
 * state sheet, then the colours, type, measures and icons. Switches change night, size and dock;
 * the dock switch writes the same remembered dock a drag does.
 */
import { type ReactNode, use, useLayoutEffect, useRef, useState } from 'react';

import {
  type Dock,
  DOCKS,
  EDGE,
  fontsReady,
  GAP_IN,
  GAP_OUT,
  ICON,
  IconClose,
  IconEraser,
  IconFile,
  IconHighlighter,
  IconInfo,
  IconLock,
  IconMark,
  IconMore,
  IconPages,
  IconPen,
  IconPrint,
  IconRead,
  IconRedo,
  IconSample,
  IconSearch,
  IconSelect,
  IconShapes,
  IconText,
  IconUndo,
  MENU_W,
  PAD,
  setDock,
  type Size,
  sys,
  TIP_H,
  U,
  useDock,
} from '../design';
import { m } from '../i18n';
import { FrameStage } from './Frame';
import { FILE } from './sample';
import { StatesStage } from './States';
import styles from './system-page.module.css';

// Lengths that come from text are measured in the loaded faces, so the page waits for them.
const fonts = fontsReady();

const COLOURS = [
  'ground',
  'outer',
  'ink',
  'ink-2',
  'ink-off',
  'accent',
  'accent-mid',
  'on-accent',
  'puck',
  'puck-ink',
  'hover',
  'hair',
  'surface',
  'solid',
  'paper',
  'tip-bg',
  'tip-ink',
  'glass-tint',
  'glass-floor',
];

const ICONS: [string, () => ReactNode][] = [
  ['IconRead', IconRead],
  ['IconMark', IconMark],
  ['IconPages', IconPages],
  ['IconSearch', IconSearch],
  ['IconMore', IconMore],
  ['IconUndo', IconUndo],
  ['IconRedo', IconRedo],
  ['IconPen', IconPen],
  ['IconHighlighter', IconHighlighter],
  ['IconText', IconText],
  ['IconShapes', IconShapes],
  ['IconEraser', IconEraser],
  ['IconSelect', IconSelect],
  ['IconLock', IconLock],
  ['IconFile', IconFile],
  ['IconSample', IconSample],
  ['IconInfo', IconInfo],
  ['IconPrint', IconPrint],
  ['IconClose', IconClose],
];

const prefersNight = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

export function SystemPage() {
  use(fonts);
  const [night, setNight] = useState(prefersNight);
  const [size, setSize] = useState<Size>('pointer');
  const dock = useDock();
  const dockLabel: Record<Dock, string> = {
    left: m.dock_left(),
    bottom: m.dock_bottom(),
    right: m.dock_right(),
  };

  return (
    <main className={styles.page} data-theme={night ? 'night' : 'day'} data-system="">
      <header className={styles.bar}>
        <h1 className={styles.heading}>{m.system_title()}</h1>
        <Option pressed={night} onClick={() => setNight(!night)} name="night">
          {m.system_night()}
        </Option>
        <Switch label={m.system_size()}>
          <Option pressed={size === 'pointer'} onClick={() => setSize('pointer')} name="pointer">
            {m.system_desktop()}
          </Option>
          <Option pressed={size === 'touch'} onClick={() => setSize('touch')} name="touch">
            {m.system_tablet()}
          </Option>
        </Switch>
        <Switch label={m.system_rail()}>
          {DOCKS.map((d) => (
            <Option key={d} pressed={dock === d} onClick={() => setDock(d)} name={d}>
              {dockLabel[d]}
            </Option>
          ))}
        </Switch>
      </header>

      <Section title={m.system_frame()}>
        {/* A new size is a new frame: its pieces start at their new rects, not sprung there. */}
        <FrameStage key={size} size={size} night={night} />
      </Section>
      <Section title={m.system_states()}>
        <StatesStage key={size} size={size} night={night} />
      </Section>
      <Section title={m.system_colours()}>
        <ul className={styles.grid}>
          {COLOURS.map((name) => (
            <Colour key={name} name={name} night={night} />
          ))}
        </ul>
      </Section>
      <Section title={m.system_type()}>
        <div className={styles.type}>
          <p className={styles.typeRow}>
            <span className={styles.typeName}>brand 600 24</span>
            <span className={styles.wordmark}>{m.wordmark()}</span>
          </p>
          <p className={styles.typeRow}>
            <span className={styles.typeName}>ui 500 15/20</span>
            <span className={styles.typeUi}>{FILE}</span>
          </p>
          <p className={styles.typeRow}>
            <span className={styles.typeName}>small 400 13/18</span>
            <span className={styles.typeSmall}>{m.system_states()}</span>
          </p>
        </div>
      </Section>
      <Section title={m.system_measures()}>
        <Measures />
      </Section>
      <Section title={m.system_icons()}>
        <ul className={styles.grid}>
          {ICONS.map(([name, Icon]) => (
            <li key={name} className={styles.icon}>
              <Icon />
              {name}
            </li>
          ))}
        </ul>
      </Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={title}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      {children}
    </section>
  );
}

function Switch({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.switch} role="group" aria-label={label}>
      <span className={styles.switchLabel} aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

function Option({
  pressed,
  onClick,
  name,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  name: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={styles.option}
      aria-pressed={pressed}
      data-switch={name}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A colour token with the value it resolves to in the current theme. */
function Colour({ name, night }: { name: string; night: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState('');
  useLayoutEffect(() => {
    if (ref.current) setValue(getComputedStyle(ref.current).backgroundColor);
  }, [night]);
  return (
    <li className={styles.chip}>
      <span ref={ref} className={styles.chipColour} style={{ background: `var(--${name})` }} />
      <span>
        <span className={styles.chipName}>--{name}</span>
        <span className={styles.chipValue}>{value}</span>
      </span>
    </li>
  );
}

/** The proportion system's numbers at both sizes. */
function Measures() {
  const sizes: Size[] = ['pointer', 'touch'];
  const all = sizes.map((s) => sys(s));
  const rows: [string, (i: number) => number][] = [
    ['U', () => U],
    ['C', (i) => all[i]?.C ?? 0],
    ['T = C + 8', (i) => all[i]?.T ?? 0],
    ['D = C − 16', (i) => all[i]?.D ?? 0],
    ['pad', () => PAD],
    ['gap in', () => GAP_IN],
    ['gap out', () => GAP_OUT],
    ['edge', () => EDGE],
    ['icon', () => ICON],
    ['menu', () => MENU_W],
    ['tooltip', () => TIP_H],
  ];
  return (
    <table className={styles.measures}>
      <thead>
        <tr>
          <th scope="col" />
          <th scope="col">{m.system_desktop()}</th>
          <th scope="col">{m.system_tablet()}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{value(0)}</td>
            <td>{value(1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
