/**
 * The approved frame (DSN-101, DSN-102) built from the real pieces over two sample pages: the
 * brand, the mode pill, find and more with its menu, the primary button, the page pill, and the
 * rail at its dock with the pen's flyout open. Controls change only their own state here.
 */
import { useId, useState } from 'react';

import {
  Button,
  buttonLength,
  CTL,
  ctls,
  DIV,
  Divider,
  EDGE,
  Flyout,
  frame,
  horizontal,
  IconButton,
  IconEraser,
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
  IconSearch,
  IconSelect,
  IconShapes,
  IconText,
  IconUndo,
  IconClose,
  itemRect,
  Menu,
  ModePill,
  PagePill,
  pagePillItems,
  Piece,
  Rail,
  rail,
  type Size,
  Stage,
  sys as makeSys,
  textWidth,
  useDock,
} from '../design';
import { getLocale, m } from '../i18n';
import marks from '../mark/mark.module.css';
import { paint } from '../mark/paint';
import { FILE, PAGES, PH, PW } from './sample';
import { SamplePage } from './SamplePage';
import styles from './system-page.module.css';

type ModeValue = 'read' | 'mark' | 'pages';
type Tool = 'pen' | 'highlighter' | 'text' | 'shapes' | 'eraser' | 'select';

/** pen, highlighter, text, shapes, eraser, select | undo, redo */
export const RAIL_ITEMS = [...ctls(6), DIV, CTL, CTL];
/** four colours | three widths */
export const FLYOUT_ITEMS = [...ctls(4), DIV, ...ctls(3)];
const CLUSTER_ITEMS = ctls(2);
/** The pen's colours: document ink, chosen in the pen toolbar study, not interface tokens. */
const INKS = ['#1c1f24', '#2c5fd4', '#cf3a2c', '#23875a'];
/** The width samples' thickness, px. */
const SAMPLE_PX = [2, 4, 7];
const ZOOMS = [1, 1.25, 1.5, 0.75];
const PAGE_W: Record<Size, number> = { pointer: 640, touch: 560 };
const PAGE_GAP = 40;

const percent = (v: number) =>
  new Intl.NumberFormat(getLocale(), { style: 'percent', maximumFractionDigits: 0 }).format(v);

export function FrameStage({ size, night }: { size: Size; night: boolean }) {
  const s = makeSys(size);
  const dock = useDock();
  const [mode, setMode] = useState<ModeValue>('mark');
  const [tool, setTool] = useState<Tool>('pen');
  const [open, setOpen] = useState(true);
  const [colour, setColour] = useState(2);
  const [width, setWidth] = useState(1);
  const [zoom, setZoom] = useState(0);
  // The open menu's opener carries a fill, as in the app's frame.
  const [menuOpen, setMenuOpen] = useState(false);
  const flyoutId = useId();

  const pillItems = pagePillItems(`${PAGES} / ${PAGES}`, percent(1.5));
  const f = frame(s, {
    mode: ctls(3),
    cluster: CLUSTER_ITEMS,
    pagePill: pillItems,
    buttonW: buttonLength(textWidth(m.export())),
  });
  const railRect = rail(s, dock, RAIL_ITEMS);
  const vertical = !horizontal(dock);
  const tools: { value: Tool; label: string; icon: React.ReactNode }[] = [
    { value: 'pen', label: m.tool_pen(), icon: <IconPen /> },
    { value: 'highlighter', label: m.tool_highlighter(), icon: <IconHighlighter /> },
    { value: 'text', label: m.tool_text(), icon: <IconText /> },
    { value: 'shapes', label: m.tool_shapes(), icon: <IconShapes /> },
    { value: 'eraser', label: m.tool_eraser(), icon: <IconEraser /> },
    { value: 'select', label: m.tool_select(), icon: <IconSelect /> },
  ];
  const toolIndex = tools.findIndex((t) => t.value === tool);
  const opener = itemRect(s, railRect, RAIL_ITEMS, toolIndex, vertical);
  const styled = tool === 'pen' || tool === 'highlighter';
  const colours = [m.colour_black(), m.colour_blue(), m.colour_red(), m.colour_green()];
  const widths = [m.width_thin(), m.width_medium(), m.width_thick()];

  // The prototype's view: page 3 scrolled so its text runs under the top pieces.
  const pageW = PAGE_W[size];
  const pageH = pageW * (PH / PW);
  const pageX = (s.W - pageW) / 2;
  const top3 = EDGE - 3 * s.T;

  const choose = (t: Tool) => {
    if (t === tool && (t === 'pen' || t === 'highlighter')) setOpen((o) => !o);
    else {
      setOpen(false);
      setTool(t);
    }
  };

  return (
    <Stage
      name="frame"
      label={m.system_frame()}
      size={size}
      theme={night ? 'night' : 'day'}
      backdrop={
        <>
          <SamplePage n={3} x={pageX} y={top3} w={pageW} h={pageH} />
          <SamplePage n={4} x={pageX} y={top3 + pageH + PAGE_GAP} w={pageW} h={pageH} />
        </>
      }
    >
      <div
        className={styles.brand}
        data-brand=""
        style={{ left: f.brand.x, top: f.brand.y, height: f.brand.h }}
      >
        <span className={styles.wordmark} data-wordmark="">
          {m.wordmark()}
        </span>
        <Divider />
        <span className={styles.title} data-title="">
          {FILE}
        </span>
      </div>

      <ModePill
        label={m.mode_label()}
        rect={f.mode}
        value={mode}
        onChange={setMode}
        modes={[
          { value: 'read', label: m.mode_read(), icon: <IconRead /> },
          { value: 'mark', label: m.mode_mark(), icon: <IconMark /> },
          { value: 'pages', label: m.mode_pages(), icon: <IconPages /> },
        ]}
      />

      <Piece
        name="cluster"
        label={m.document_label()}
        rect={f.cluster}
        items={CLUSTER_ITEMS}
        selected={[menuOpen ? 1 : null]}
      >
        <IconButton label={m.find()}>
          <IconSearch />
        </IconButton>
        <Menu
          label={m.more()}
          icon={<IconMore />}
          piece={f.cluster}
          pieceName="cluster"
          opener={itemRect(s, f.cluster, CLUSTER_ITEMS, 1, false)}
          rows={[
            { label: m.menu_info(), icon: <IconInfo /> },
            { label: m.menu_print(), icon: <IconPrint /> },
            { label: m.menu_protect(), icon: <IconLock /> },
            'divider',
            { label: m.menu_close(), icon: <IconClose /> },
          ]}
          onOpenChange={setMenuOpen}
        />
      </Piece>

      <Button
        className={styles.placed}
        style={{ left: f.button.x, top: f.button.y, width: f.button.w }}
      >
        {m.export()}
      </Button>

      <PagePill
        label={m.page_label()}
        rect={f.pagePill}
        items={pillItems}
        page={3}
        count={PAGES}
        zoom={percent(ZOOMS[zoom] ?? 1)}
        zoomLabel={m.zoom()}
        onZoom={() => setZoom((z) => (z + 1) % ZOOMS.length)}
      />

      <Rail
        label={m.tools_label()}
        items={RAIL_ITEMS}
        selected={toolIndex}
        onDragStart={() => setOpen(false)}
      >
        {tools.map((t) => {
          const isOpener = t.value === tool && styled;
          return (
            <IconButton
              key={t.value}
              label={t.label}
              selected={t.value === tool}
              expanded={isOpener ? open : undefined}
              aria-controls={isOpener ? flyoutId : undefined}
              onClick={() => choose(t.value)}
            >
              {t.icon}
            </IconButton>
          );
        })}
        <Divider />
        <IconButton label={m.undo()} disabled>
          <IconUndo />
        </IconButton>
        <IconButton label={m.redo()} disabled>
          <IconRedo />
        </IconButton>
      </Rail>

      <Flyout
        id={flyoutId}
        label={m.pen_style_label()}
        open={open && styled}
        onClose={() => setOpen(false)}
        rail={railRect}
        opener={opener}
        dock={dock}
        items={FLYOUT_ITEMS}
        selected={[colour, 5 + width]}
      >
        {INKS.map((ink, i) => (
          <IconButton
            key={ink}
            label={colours[i] ?? ''}
            selected={i === colour}
            onClick={() => setColour(i)}
          >
            <span className={marks.swatch} data-swatch="" style={paint(ink)} />
          </IconButton>
        ))}
        <Divider />
        {SAMPLE_PX.map((px, i) => (
          <IconButton
            key={px}
            label={widths[i] ?? ''}
            selected={i === width}
            onClick={() => setWidth(i)}
          >
            <span className={styles.widthSample} data-width-sample="" style={{ height: px }} />
          </IconButton>
        ))}
      </Flyout>
    </Stage>
  );
}
