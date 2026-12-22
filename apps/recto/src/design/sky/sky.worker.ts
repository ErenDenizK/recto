/** Draws one sky off the main thread and hands it back as bitmaps (design/ground.ts, DSN-130). */
import { LOOKS, SKY } from './looks';
import { picture } from './picture';

export interface SkyOrder {
  readonly theme: 'day' | 'night';
  /** The stage's size, CSS px, and the picture's px for each. */
  readonly w: number;
  readonly h: number;
  readonly scale: number;
}

/** The picture as shown, and a small one for the glass. */
export interface SkyBitmaps {
  readonly shown: ImageBitmap;
  readonly glass: ImageBitmap;
}

/**
 * The glass's copy, px on its longer side at any window size. The frost blurs past what it leaves
 * out, and with as many mips as a page at 1:1 the two share a sampler: software WebGL compiles one
 * for each mip count, which held the first menu to open over a page for 40 ms.
 */
const GLASS = 1024;

addEventListener('message', (event: MessageEvent<SkyOrder>) => {
  const { theme, w, h, scale } = event.data;
  const { pixels, width, height } = picture(LOOKS[theme][SKY[theme]], w, h, scale);
  const image = new ImageData(pixels, width, height);
  const glass = GLASS / Math.max(w, h);
  void Promise.all([
    createImageBitmap(image),
    createImageBitmap(image, {
      resizeWidth: Math.round(w * glass),
      resizeHeight: Math.round(h * glass),
      resizeQuality: 'medium',
    }),
  ]).then(([shown, small]) => {
    const bitmaps: SkyBitmaps = { shown, glass: small };
    postMessage(bitmaps, { transfer: [shown, small] });
  });
});
