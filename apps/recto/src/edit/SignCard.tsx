/**
 * The signature card (DSN-114), centred over the stage where the password card stands, with its
 * surface, radius and padding: rows C tall, 4 apart, so every control is concentric with the
 * card's corners. Two states, nothing else:
 *
 * - **New.** The pad is the main thing: paper (dimmed towards the night's blue by night, so it
 *   does not glare), the signature's one ink, drawn with a pen, a finger or a mouse in the core's
 *   pad units (`PAD_WIDTH` × `PAD_HEIGHT`), with one quiet line in it until the first stroke.
 *   Under it the way of signing as one choice of three (Draw, Type, Upload; the one in use
 *   carries the selection's fill and ink, DSN-123), which swaps the pad for a field in the typed
 *   face or for the photo's cleaned ink, and Clear at the row's end. Then the one sentence that
 *   it is a visual signature, and Save, disabled until there is ink. Text in the row and the
 *   sentence starts on one line (20 in from the controls' edge), and Clear's text ends where
 *   Save's does.
 * - **List.** The saved signatures as rows: the default's check in a C-wide column (the password
 *   card's icon column), the ink after it, a quiet Remove; a row tapped becomes the default and
 *   the card closes. One action, New signature, disabled at the core's limit with one sentence.
 *
 * The card fetches the typed face when it opens (PRC-47); typed text, in the field or in a row,
 * shows only once the face has loaded or failed, so it never jumps from the fallback to the face.
 *
 * Escape or a press outside closes it (the press does nothing else); with none saved the tool
 * goes off too once it has gone (`closeCard`, `cardGone`). It comes and goes as every popup
 * does (DSN-123): it grows in over `--pop-in` and out over `--pop-out`, staying on screen, out of
 * reach, until it has gone. A refusal (a file that is no image, a photo without ink, a window
 * that keeps nothing) takes the sentence's place until the next change.
 */
import {
  defaultSignature,
  PAD_HEIGHT,
  PAD_WIDTH,
  type SavedSignature,
  SIGNATURE_INK,
  SIGNATURE_LINE,
  type SignatureInk,
  type StrokePoint,
  svgPath,
  TYPED_MAX,
  TYPED_SIGNATURE_SIZE,
  typedSignatureFont,
} from '@pdf-editor/app-core/signatures';
import {
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { Button, CARD_W, ICON_LINE, PAD, snap, useStage } from '../design';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import { photoInk } from './clean-ink';
import styles from './edit.module.css';
import { IconCheck } from './icons';
import {
  canAddSignature,
  cardGone,
  chooseDefault,
  closeCard,
  faceSettled,
  inkOf,
  keepSignature,
  loadTypedFace,
  openCard,
  removeSaved,
  saved,
  signStore,
  type Card,
  type Way,
} from './signing';

/** CSS px per pad unit: the pad is the card's inner width. */
const PAD_SCALE = (CARD_W - 2 * PAD) / PAD_WIDTH;
/** The images the Upload way takes (what `createImageBitmap` reads in every browser). */
const PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

export function SignCard() {
  const card = useStore(signStore, (s) => s.card);
  // The card on screen: the open one, or the one leaving after it closed.
  const [shown, setShown] = useState<Card | null>(card);
  if (card !== null && card !== shown) setShown(card);
  if (shown === null) return null;
  return (
    <CardFrame
      key={shown}
      label={shown === 'list' ? m.sign_list() : m.sign_new()}
      kind={shown}
      leaving={card === null}
      onGone={() => {
        setShown(null);
        cardGone();
      }}
    >
      {shown === 'list' ? <SavedList /> : <NewSignature />}
    </CardFrame>
  );
}

/**
 * Centred like the password card (its height is its content's); closes on Escape or outside.
 * Leaving, it plays its way out out of reach and says when that has ended.
 */
function CardFrame({
  label,
  kind,
  leaving,
  onGone,
  children,
}: {
  readonly label: string;
  readonly kind: string;
  readonly leaving: boolean;
  readonly onGone: () => void;
  readonly children: ReactNode;
}) {
  const { sys: s } = useStage();
  const root = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    setHeight(el.offsetHeight);
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const shown = height > 0;
  useEffect(() => {
    if (shown) root.current?.focus({ preventScroll: true });
  }, [shown]);
  useEffect(() => void loadTypedFace(), []);
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  useLayoutEffect(() => {
    if (!leaving) return;
    let live = true;
    const end = () => {
      if (live) gone.current();
    };
    // Its way out is the CSS animation `data-leaving` starts; a cancelled one ends it too.
    const out = root.current?.getAnimations() ?? [];
    if (out.length === 0) end();
    else void Promise.allSettled(out.map((a) => a.finished)).then(end);
    return () => {
      live = false;
    };
  }, [leaving]);
  useEffect(() => {
    if (leaving) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeCard();
    };
    // A press outside only closes: the tap that follows places nothing.
    const swallow = (event: MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
    };
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target)) return;
      window.addEventListener('click', swallow, { capture: true, once: true });
      window.addEventListener(
        'pointerdown',
        () => window.removeEventListener('click', swallow, { capture: true }),
        { capture: true, once: true },
      );
      closeCard(event);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, [leaving]);
  return (
    <div
      ref={root}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      className={styles.signCard}
      data-sign-card={kind}
      data-leaving={leaving || undefined}
      inert={leaving || undefined}
      style={{
        left: snap((s.W - CARD_W) / 2),
        top: snap((s.H - height) / 2 - s.T / 2),
        width: CARD_W,
        visibility: shown ? undefined : 'hidden',
      }}
    >
      {children}
    </div>
  );
}

type Problem = 'unsupported' | 'no-ink' | 'refused';

const WAYS: readonly Way[] = ['draw', 'type', 'upload'];
const WAY_LABEL: Record<Way, () => string> = {
  draw: () => m.sign_draw(),
  type: () => m.sign_type(),
  upload: () => m.sign_upload(),
};
const PROBLEM: Record<Problem, () => string> = {
  unsupported: () => m.edit_image_unsupported(),
  'no-ink': () => m.sign_no_ink(),
  refused: () => m.sign_refused(),
};

function NewSignature() {
  const status = useStore(saved().store, (s) => s.status);
  const settled = useStore(signStore, (s) => faceSettled(s.face));
  const [way, setWay] = useState<Way>('draw');
  const [strokes, setStrokes] = useState<readonly StrokePoint[][]>([]);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<SignatureInk | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const typed = useRef<HTMLInputElement>(null);
  const ink = inkOf(way, strokes, text, photo);

  useEffect(() => {
    if (way === 'type') typed.current?.focus({ preventScroll: true });
  }, [way, settled]);

  const choose = (next: Way) => {
    setProblem(null);
    if (next === way && next !== 'upload') return;
    if (next === 'upload') {
      file.current?.click();
      return;
    }
    setWay(next);
  };
  const picked = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    // The same file may be picked again.
    input.value = '';
    if (!chosen) return;
    setBusy(true);
    try {
      const cleaned = await photoInk(chosen);
      if (cleaned === null) setProblem('no-ink');
      else {
        setPhoto(cleaned);
        setWay('upload');
        setProblem(null);
      }
    } catch {
      setProblem('unsupported');
    } finally {
      setBusy(false);
    }
  };
  const clear = () => {
    setProblem(null);
    if (way === 'draw') setStrokes([]);
    else if (way === 'type') setText('');
    else {
      setPhoto(null);
      setWay('draw');
    }
  };
  const save = async () => {
    if (ink === null) return;
    setBusy(true);
    const kept = await keepSignature(ink);
    setBusy(false);
    if (!kept) setProblem('refused');
  };
  const say = status === 'refused' ? 'refused' : problem;

  return (
    <>
      <div className={styles.signArea} data-sign-area={way}>
        {way === 'draw' ? (
          <Pad
            strokes={strokes}
            onStroke={(stroke) => {
              setProblem(null);
              setStrokes((all) => [...all, stroke]);
            }}
          />
        ) : way === 'type' ? (
          settled && (
            <input
              ref={typed}
              className={styles.signTyped}
              type="text"
              autoComplete="name"
              spellCheck={false}
              maxLength={TYPED_MAX}
              aria-label={m.sign_typed_label()}
              placeholder={m.sign_type_hint()}
              value={text}
              style={{
                font: typedSignatureFont(TYPED_SIGNATURE_SIZE * PAD_SCALE),
                color: SIGNATURE_INK,
              }}
              onChange={(event) => {
                setProblem(null);
                setText(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void save();
              }}
            />
          )
        ) : photo?.kind === 'image' ? (
          <img className={styles.signPhoto} src={photo.dataUrl} alt={m.sign_photo()} />
        ) : null}
      </div>
      <div className={styles.signRow}>
        <div className={styles.signWays} role="group" aria-label={m.sign_ways()}>
          {WAYS.map((w) => (
            <button
              key={w}
              type="button"
              className={styles.signWay}
              data-sign-way={w}
              aria-pressed={w === way}
              disabled={busy}
              onClick={() => choose(w)}
            >
              {WAY_LABEL[w]()}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`${styles.signQuiet} ${styles.signEnd}`}
          data-sign-clear=""
          disabled={ink === null || busy}
          onClick={clear}
        >
          {m.sign_clear()}
        </button>
      </div>
      <div className={styles.signRow}>
        <p className={styles.signNote} data-sign-note="" role={say === null ? undefined : 'alert'}>
          {say === null ? m.sign_honest() : PROBLEM[say]()}
        </p>
        <Button disabled={ink === null || busy || status !== 'ready'} onClick={() => void save()}>
          {m.sign_save()}
        </Button>
      </div>
      <input
        ref={file}
        className={styles.file}
        type="file"
        accept={PHOTO_ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        data-sign-file=""
        onChange={(event) => void picked(event)}
      />
    </>
  );
}

/** A line's width at `pressure`, as the signature core draws it (`widthFromPressure`). */
const lineAt = (pressure: number) =>
  SIGNATURE_LINE * (1 + 0.5 * (2 * Math.min(1, Math.max(0, pressure)) - 1));

/**
 * One stroke as the core traces it (`traceSmooth`: curves through the midpoints), each piece in
 * the width of its point's pressure, so the pad shows what the page will.
 */
function paintStroke(g: CanvasRenderingContext2D, points: readonly StrokePoint[], k: number) {
  const first = points[0];
  if (!first) return;
  if (points.length === 1) {
    g.beginPath();
    g.arc(first.x * k, first.y * k, (lineAt(first.pressure) * k) / 2, 0, 2 * Math.PI);
    g.fill();
    return;
  }
  let from = first;
  for (let i = 1; i < points.length; i += 1) {
    const p = points[i] as StrokePoint;
    const next = points[i + 1];
    const to = next ? { ...p, x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 } : p;
    g.beginPath();
    g.moveTo(from.x * k, from.y * k);
    if (next) g.quadraticCurveTo(p.x * k, p.y * k, to.x * k, to.y * k);
    else g.lineTo(to.x * k, to.y * k);
    g.lineWidth = lineAt(p.pressure) * k;
    g.stroke();
    from = to;
  }
}

/**
 * The drawing pad: one pointer at a time (a second finger or the palm draws nothing), every
 * coalesced sample kept, a pen's pressure kept (a mouse or a finger draws at 0.5). It takes the
 * finger (`touch-action: none`), so drawing never scrolls.
 */
function Pad({
  strokes,
  onStroke,
}: {
  readonly strokes: readonly (readonly StrokePoint[])[];
  readonly onStroke: (stroke: StrokePoint[]) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef<{ id: number; points: StrokePoint[] } | null>(null);
  const frame = useRef(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // The hint goes with the first stroke's press.
  const [drawing, setDrawing] = useState(false);

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const measure = () => {
      const dpr = window.devicePixelRatio || 1;
      setSize({ w: Math.round(el.clientWidth * dpr), h: Math.round(el.clientHeight * dpr) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const paint = () => {
    frame.current = 0;
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const k = el.width / PAD_WIDTH;
    g.clearRect(0, 0, el.width, el.height);
    g.strokeStyle = SIGNATURE_INK;
    g.fillStyle = SIGNATURE_INK;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const stroke of strokes) paintStroke(g, stroke, k);
    if (live.current) paintStroke(g, live.current.points, k);
  };
  // Painted again at every render (new strokes, a new size); a stroke in progress per frame.
  useLayoutEffect(() => paint());
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const point = (event: PointerEvent): StrokePoint => {
    const r = (canvas.current as HTMLCanvasElement).getBoundingClientRect();
    const x = ((event.clientX - r.left) / r.width) * PAD_WIDTH;
    const y = ((event.clientY - r.top) / r.height) * PAD_HEIGHT;
    return {
      x: Math.min(PAD_WIDTH, Math.max(0, x)),
      y: Math.min(PAD_HEIGHT, Math.max(0, y)),
      pressure: event.pointerType === 'pen' && event.pressure > 0 ? event.pressure : 0.5,
    };
  };
  const down = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (live.current !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    live.current = { id: event.pointerId, points: [point(event.nativeEvent)] };
    setDrawing(true);
    paint();
  };
  const move = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const stroke = live.current;
    if (stroke?.id !== event.pointerId) return;
    const native = event.nativeEvent;
    const samples = native.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length > 0 ? samples : [native]) stroke.points.push(point(sample));
    if (frame.current === 0) frame.current = requestAnimationFrame(paint);
  };
  const up = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const stroke = live.current;
    if (stroke?.id !== event.pointerId) return;
    live.current = null;
    setDrawing(false);
    onStroke(stroke.points);
  };

  return (
    <>
      {strokes.length === 0 && !drawing ? (
        <span className={styles.signHint} aria-hidden="true">
          {m.sign_pad_hint()}
        </span>
      ) : null}
      <canvas
        ref={canvas}
        className={styles.signPad}
        width={size.w}
        height={size.h}
        role="img"
        aria-label={m.sign_pad()}
        data-sign-pad=""
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
    </>
  );
}

/** A saved signature's ink, in the interface's ink, to recognise it by (not its colour or weight). */
function Preview({ signature }: { readonly signature: SavedSignature }) {
  const settled = useStore(signStore, (s) => faceSettled(s.face));
  if (signature.kind === 'image') {
    return (
      <span
        className={styles.signMask}
        style={{
          maskImage: `url(${signature.dataUrl})`,
          aspectRatio: `${signature.width} / ${signature.height}`,
        }}
      />
    );
  }
  if (signature.kind === 'typed') {
    if (!settled) return null;
    return (
      <span style={{ font: typedSignatureFont(TYPED_SIGNATURE_SIZE * 0.6) }}>{signature.text}</span>
    );
  }
  const points = signature.strokes.flat();
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs) - SIGNATURE_LINE;
  const y = Math.min(...ys) - SIGNATURE_LINE;
  const w = Math.max(...xs) + SIGNATURE_LINE - x;
  const h = Math.max(...ys) + SIGNATURE_LINE - y;
  return (
    <svg viewBox={`${x} ${y} ${w} ${h}`} aria-hidden="true" focusable="false">
      <path
        d={svgPath(signature.strokes)}
        fill="none"
        stroke="currentColor"
        // A line the weight of the interface's icons, whatever the preview's scale.
        strokeWidth={ICON_LINE}
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SavedList() {
  const state = useStore(saved().store, (s) => s);
  const chosen = defaultSignature(state);
  const room = canAddSignature(state);
  return (
    <>
      <ul className={styles.signList}>
        {state.signatures.map((signature, i) => {
          const name = m.sign_row({ number: i + 1 });
          return (
            <li key={signature.id} className={styles.signItem} data-sign-row={signature.kind}>
              <button
                type="button"
                className={styles.signPick}
                aria-label={name}
                aria-pressed={signature.id === chosen?.id}
                onClick={() => void chooseDefault(signature.id)}
              >
                {signature.id === chosen?.id ? <IconCheck /> : <span />}
                <span className={styles.signPreview}>
                  <Preview signature={signature} />
                </span>
              </button>
              <button
                type="button"
                className={styles.signQuiet}
                aria-label={m.sign_remove_row({ number: i + 1 })}
                onClick={() => void removeSaved(signature.id)}
              >
                {m.sign_remove()}
              </button>
            </li>
          );
        })}
      </ul>
      <div className={styles.signRow}>
        <p className={styles.signNote} data-sign-note="">
          {room ? '' : m.sign_limit({ limit: state.signatures.length })}
        </p>
        <Button disabled={!room} onClick={() => openCard('new')}>
          {m.sign_new()}
        </Button>
      </div>
    </>
  );
}
