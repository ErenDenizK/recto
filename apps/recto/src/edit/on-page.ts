/**
 * The words just written, drawn into the picture the page has now (DSN-172). The engine draws the
 * page anew a moment after a commit; until then its picture is the old one. The editor lies over
 * it meanwhile, but goes with whatever is pressed: another tool, another mode, another block. So
 * the picture itself is given what the editor showed, and keeps it on every such way, into the
 * pages mode's flight too, until the engine's own drawing replaces it.
 */
import { notePainted } from '../reader/canvases';

/**
 * Draws on page `pageIndex` as it is shown, on its canvas and on the tiles over it; `paint` gets a
 * context in the page's CSS px. Called as the commit resolves: the page was asked for in the same
 * task, so nothing newer than the old picture can be there yet.
 */
export function drawOnPage(
  pageIndex: number,
  paint: (context: CanvasRenderingContext2D) => void,
): void {
  const canvases = document.querySelectorAll<HTMLCanvasElement>(
    `[data-reader-viewport] [data-page-index="${pageIndex}"] ` +
      'canvas:is([data-layer="page"], [data-layer="tile"])',
  );
  for (const canvas of canvases) {
    // As laid out: a zoom gesture's transform is not in these. The page's own canvas has no place.
    const at = getComputedStyle(canvas);
    const [left = 0, top = 0, width = 0, height = 0] = [at.left, at.top, at.width, at.height].map(
      (px) => Number.parseFloat(px) || 0,
    );
    const context = canvas.getContext('2d');
    // One that holds no pixels shows what is under it.
    if (context === null || canvas.dataset.state === 'placeholder' || width === 0) continue;
    const kx = canvas.width / width;
    const ky = canvas.height / height;
    context.save();
    context.setTransform(kx, 0, 0, ky, -left * kx, -top * ky);
    paint(context);
    context.restore();
    notePainted(canvas);
  }
}
