/**
 * Even light over a photographed page (PF-55). A phone's photo of a paper is darker towards a
 * corner and under the hand; Tesseract takes one threshold for the whole page, so the text in the
 * shade goes under and specks come up as words. The paper's own light is measured (the brightest of
 * the cells around each place, smoothed) and divided out. In the test photos 13 to 19 % of the
 * letters were wrong before it, under 2 % after.
 */

/** A page whose darkest paper is this near its brightest is evenly lit: a scan stays as it is. */
const EVEN = 0.85;
/** The paper's light is taken for at least this: a dark picture is not raised to paper. */
const DARKEST = 40;
/** What paper becomes. */
export const PAPER = 245;
/** Cells along the longer side; a letter is smaller than the neighbourhood of `REACH` cells. */
const CELLS = 250;
const REACH = 4;

/** `cells` with each replaced by `pick` of those within `REACH`, along rows and then columns. */
function spread(
  cells: Float32Array,
  columns: number,
  rows: number,
  pick: (from: Float32Array, start: number, step: number, count: number) => number,
): Float32Array {
  const across = new Float32Array(cells.length);
  const both = new Float32Array(cells.length);
  const range = (at: number, size: number): [number, number] => {
    const first = Math.max(0, at - REACH);
    return [first, Math.min(size - 1, at + REACH) - first + 1];
  };
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) {
      const [first, count] = range(x, columns);
      across[y * columns + x] = pick(cells, y * columns + first, 1, count);
    }
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) {
      const [first, count] = range(y, rows);
      both[y * columns + x] = pick(across, first * columns + x, columns, count);
    }
  return both;
}

function brightest(from: Float32Array, start: number, step: number, count: number): number {
  let most = 0;
  for (let i = 0; i < count; i++) most = Math.max(most, from[start + i * step] ?? 0);
  return most;
}

function mean(from: Float32Array, start: number, step: number, count: number): number {
  let sum = 0;
  for (let i = 0; i < count; i++) sum += from[start + i * step] ?? 0;
  return sum / count;
}

/** Evens the light of `grey` in place; true when it was uneven. */
export function evenLight(grey: Uint8Array, width: number, height: number): boolean {
  const cell = Math.max(4, Math.round(Math.max(width, height) / CELLS));
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const means = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    const bottom = Math.min(height, (row + 1) * cell);
    for (let column = 0; column < columns; column++) {
      const right = Math.min(width, (column + 1) * cell);
      let sum = 0;
      for (let y = row * cell; y < bottom; y++)
        for (let x = column * cell; x < right; x++) sum += grey[y * width + x] ?? 0;
      means[row * columns + column] = sum / ((bottom - row * cell) * (right - column * cell));
    }
  }
  const light = spread(means, columns, rows, brightest);
  const sorted = light.slice().sort();
  const at = (share: number) => sorted[Math.floor((sorted.length - 1) * share)] ?? 0;
  if (at(0.05) >= at(0.95) * EVEN) return false;

  const smooth = spread(spread(light, columns, rows, mean), columns, rows, mean);
  // Between the cells' middles the light runs straight.
  const lefts = new Int32Array(width);
  const parts = new Float32Array(width);
  const place = (pixel: number, size: number): [number, number] => {
    const cells = Math.min(size - 1, Math.max(0, (pixel + 0.5) / cell - 0.5));
    const first = Math.min(Math.max(0, size - 2), Math.floor(cells));
    return [first, cells - first];
  };
  for (let x = 0; x < width; x++) [lefts[x], parts[x]] = place(x, columns);
  const line = new Float32Array(columns);
  for (let y = 0; y < height; y++) {
    const [top, down] = place(y, rows);
    const above = top * columns;
    const below = Math.min(rows - 1, top + 1) * columns;
    for (let c = 0; c < columns; c++) {
      const a = smooth[above + c] ?? 0;
      line[c] = a + ((smooth[below + c] ?? 0) - a) * down;
    }
    for (let x = 0; x < width; x++) {
      const left = lefts[x] ?? 0;
      const a = line[left] ?? 0;
      const paper = a + ((line[left + 1] ?? a) - a) * (parts[x] ?? 0);
      const o = y * width + x;
      grey[o] = Math.min(255, ((grey[o] ?? 0) * PAPER) / Math.max(DARKEST, paper));
    }
  }
  return true;
}
