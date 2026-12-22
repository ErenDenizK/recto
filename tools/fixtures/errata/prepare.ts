/**
 * Fetches the two pieces of ground the sample draws (SOURCES.md) and keeps them small in `data/`:
 * heights in metres on a Web Mercator grid. Run by hand, once; the build reads only `data/`.
 *
 *   node --experimental-strip-types tools/fixtures/errata/prepare.ts
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';
import { GROUNDS, type GroundSpec, tileX, tileY } from './ground.ts';

const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';

/** The pixels of an 8-bit RGB PNG, three bytes each. */
function decode(png: Uint8Array): { width: number; height: number; rgb: Uint8Array } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const [width, height] = [view.getUint32(16), view.getUint32(20)];
  if (png[24] !== 8 || png[25] !== 2 || png[28] !== 0) throw new Error('not a plain RGB PNG');
  const data: Uint8Array[] = [];
  for (let at = 8; at < png.length; ) {
    const size = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (type === 'IDAT') data.push(png.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * 3;
  const rgb = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const left = x >= 3 ? (rgb[y * stride + x - 3] ?? 0) : 0;
      const up = y > 0 ? (rgb[(y - 1) * stride + x] ?? 0) : 0;
      const corner = x >= 3 && y > 0 ? (rgb[(y - 1) * stride + x - 3] ?? 0) : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        add = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      rgb[y * stride + x] = (raw[y * (stride + 1) + 1 + x] ?? 0) + add;
    }
  }
  return { width, height, rgb };
}

async function fetchGround(spec: GroundSpec): Promise<Uint8Array> {
  const [left, top] = [
    Math.floor(tileX(spec.west, spec.zoom) * 256),
    Math.floor(tileY(spec.north, spec.zoom) * 256),
  ];
  const heights = new Float64Array(spec.width * spec.height);
  const [tx1, ty1] = [
    Math.floor((left + spec.width * spec.step - 1) / 256),
    Math.floor((top + spec.height * spec.step - 1) / 256),
  ];
  for (let ty = Math.floor(top / 256); ty <= ty1; ty++)
    for (let tx = Math.floor(left / 256); tx <= tx1; tx++) {
      const answer = await fetch(`${TILES}/${spec.zoom}/${tx}/${ty}.png`);
      if (!answer.ok) throw new Error(`${spec.zoom}/${tx}/${ty}: ${answer.status}`);
      const { rgb } = decode(new Uint8Array(await answer.arrayBuffer()));
      for (let j = 0; j < 256; j++)
        for (let i = 0; i < 256; i++) {
          const x = Math.floor((tx * 256 + i - left) / spec.step);
          const y = Math.floor((ty * 256 + j - top) / spec.step);
          if (x < 0 || y < 0 || x >= spec.width || y >= spec.height) continue;
          const at = (j * 256 + i) * 3;
          const metres =
            (rgb[at] ?? 0) * 256 + (rgb[at + 1] ?? 0) + (rgb[at + 2] ?? 0) / 256 - 32768;
          const cell = y * spec.width + x;
          heights[cell] = (heights[cell] ?? 0) + metres / spec.step ** 2;
        }
    }
  // Steps of `unit` metres, each cell as its difference from the one before it: it packs well.
  const out = new Int16Array(heights.length);
  let before = 0;
  heights.forEach((h, i) => {
    const v = Math.round(h / spec.unit);
    out[i] = v - before;
    before = v;
  });
  return new Uint8Array(deflateSync(new Uint8Array(out.buffer), { level: 9 }));
}

for (const [name, spec] of Object.entries(GROUNDS)) {
  const bytes = await fetchGround(spec);
  writeFileSync(fileURLToPath(new URL(`./data/${name}.bin`, import.meta.url)), bytes);
  console.log(`${name}: ${bytes.length} bytes`);
}
