/**
 * The ground behind the pages (DSN-106, DSN-107, DSN-130): a sky worked out from the air itself,
 * high cloud by day and stars by night (`sky/`, its settings in `sky/looks.ts`). It is drawn once
 * per size and theme in a worker and laid as a still canvas; nothing runs while the person works.
 * The stage gives the same picture to the glass as its ground (`setGround`), so what shows through
 * the glass is what lies behind it; the glass frosts away the fine detail, so its copy is small
 * (sky.worker.ts), and giving it to the GPU holds no frame.
 */
import type { GroundSource } from '../glass';
import { LOOKS, SKY } from './sky/looks';
import type { SkyBitmaps, SkyOrder } from './sky/sky.worker';

export type Ground = 'flat' | 'sky';

/** A window being resized is at rest after this long: one picture then, none on the way. */
const RESIZE_REST = 150;
/** Canvas px down the plain sky, which is laid until the drawn one is ready. */
const PLAIN = 64;

/**
 * The sky on its element. `show` takes each new ground for the glass: the plain colours of the
 * theme's sky at once, then the drawn sky, when it has faded in over them (`.ground`,
 * pieces.module.css). Where there is no worker the plain sky stays.
 */
export class Sky {
  private el: HTMLElement | null = null;
  /** The picture on its way, until it has faded in. */
  private order: SkyOrder | null = null;
  private worker: Worker | null = null;
  private timer = 0;
  private revision = 0;
  /** What is laid or on its way, so an order given twice is drawn once. */
  private wanted = '';
  private theme = '';

  constructor(private readonly show: (ground: GroundSource) => void) {}

  /** Whether a picture is on its way. */
  get drawing(): boolean {
    return this.order !== null;
  }

  /** Lays the sky for `theme` on `el`, `w` × `h` CSS px on a screen of `dpr` device px each. */
  lay(el: HTMLElement, theme: 'day' | 'night', w: number, h: number, dpr: number): void {
    // Cloud is soft: one px for each CSS px looks the same as two. Stars are finer, and one and a
    // half looks the same: the fewer px, the shorter the frame that shows them first.
    const scale = theme === 'night' ? Math.min(dpr, 1.5) : 1;
    const wanted = `${theme} ${w}x${h}@${scale}`;
    if (this.el === el && this.wanted === wanted) return;
    // The picture on its way is for another size or theme: it never arrives.
    this.stop();
    const turned = this.el !== el || this.theme !== theme;
    this.el = el;
    this.theme = theme;
    this.wanted = wanted;
    if (turned) this.plain(el, theme, h);
    if (typeof Worker === 'undefined') return;
    const order: SkyOrder = { theme, w, h, scale };
    this.order = order;
    // A new theme is drawn at once; a new size, once it is at rest: until then the sky that is
    // there is stretched to it, so nothing flickers.
    if (turned) this.draw(el, order);
    else this.timer = window.setTimeout(() => this.draw(el, order), RESIZE_REST);
  }

  /** Gives up the picture on its way, if any; what is laid stays. */
  stop(): void {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
    this.order = null;
    this.wanted = '';
  }

  private draw(el: HTMLElement, order: SkyOrder): void {
    const worker = new Worker(new URL('./sky/sky.worker.ts', import.meta.url), { type: 'module' });
    this.worker = worker;
    worker.addEventListener('message', ({ data }: MessageEvent<SkyBitmaps>) => {
      worker.terminate();
      if (this.order === order) this.fade(el, order, data);
    });
    worker.addEventListener('error', () => {
      worker.terminate();
      // The plain sky stays.
      if (this.order === order) this.order = null;
    });
    worker.postMessage(order);
  }

  /** The drawn sky comes over what is there; once it has, that goes and the glass turns to it. */
  private fade(el: HTMLElement, order: SkyOrder, bitmaps: SkyBitmaps): void {
    const shown = still(bitmaps.shown);
    shown.dataset.sky = order.theme;
    const glass = still(bitmaps.glass);
    glass.hidden = true;
    const before = [...el.children];
    el.append(glass, shown);
    const fades = shown.getAnimations().map((animation) => animation.finished);
    void Promise.allSettled(fades).then(() => {
      if (this.order === order) this.order = null;
      // Another theme took its place while it came.
      if (!shown.isConnected) return;
      this.give(glass, glass.width / order.w);
      for (const old of before) old.remove();
    });
  }

  /** The theme's colours alone, drawn here and now: no first frame is blank. */
  private plain(el: HTMLElement, theme: 'day' | 'night', h: number): void {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = PLAIN;
    const g = canvas.getContext('2d');
    if (g) {
      const { rest } = LOOKS[theme][SKY[theme]];
      const down = g.createLinearGradient(0, 0, 0, PLAIN);
      rest.forEach((colour, i) => down.addColorStop(i / (rest.length - 1), colour));
      g.fillStyle = down;
      g.fillRect(0, 0, 1, PLAIN);
    }
    el.replaceChildren(canvas);
    this.give(canvas, PLAIN / h);
  }

  /** The glass's ground from now on, `scale` px for each CSS px. */
  private give(canvas: HTMLCanvasElement, scale: number): void {
    this.show({ canvas, revision: ++this.revision, scale });
  }
}

/** A canvas showing `bitmap`, handed over without a copy. */
function still(bitmap: ImageBitmap): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('bitmaprenderer')?.transferFromImageBitmap(bitmap);
  return canvas;
}
