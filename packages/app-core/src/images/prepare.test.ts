// Picture files made ready for the engine. The sniffing, pass-through, re-encoding, EXIF and
// longest-side tests are ported from apps/web `files/images.test.ts`; the limits are new.
import { describe, expect, it, vi } from 'vitest';

import {
  type DecodedImage,
  IMAGE_MAX_BYTES,
  IMAGE_MAX_EMBED_BYTES,
  IMAGE_MAX_SIDE,
  prepareImage,
  sniffImageFormat,
} from './prepare';

async function canvasImage(
  type: string,
  width: number,
  height: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2d context');
  context.fillStyle = '#3a7';
  context.fillRect(0, 0, width, height);
  return new Uint8Array(await (await canvas.convertToBlob({ type })).arrayBuffer());
}

/** A JPEG with an APP1 Exif block holding Orientation = 6 (shown a quarter clockwise). */
function withOrientation6(plain: Uint8Array): Uint8Array {
  const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0];
  const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff, 0, 0, 0, 0];
  const app1 = [0xff, 0xe1, 0, payload.length + 2, ...payload];
  return new Uint8Array([...plain.subarray(0, 2), ...app1, ...plain.subarray(2)]);
}

/** A PNG signature and IHDR chunk claiming `width` × `height` (no pixel data). */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

const ascii = (text: string) => new TextEncoder().encode(text);

/** A WebP of `width` × `height` as its first chunk declares it (no image data). */
function webpHeader(chunk: 'VP8 ' | 'VP8L' | 'VP8X', width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(30);
  const view = new DataView(bytes.buffer);
  bytes.set(ascii('RIFF'));
  bytes.set(ascii(`WEBP${chunk}`), 8);
  if (chunk === 'VP8 ') {
    bytes.set([0x9d, 0x01, 0x2a], 23);
    view.setUint16(26, width, true);
    view.setUint16(28, height, true);
  } else if (chunk === 'VP8L') {
    bytes[20] = 0x2f;
    view.setUint32(21, (width - 1) | ((height - 1) << 14), true);
  } else {
    const [w, h] = [width - 1, height - 1];
    bytes.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff], 24);
    bytes.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 27);
  }
  return bytes;
}

/** An ISO box of `type` around `content`. */
function box(type: string, ...content: Uint8Array[]): Uint8Array {
  const size = 8 + content.reduce((n, c) => n + c.length, 0);
  const bytes = new Uint8Array(size);
  new DataView(bytes.buffer).setUint32(0, size);
  bytes.set(ascii(type), 4);
  let at = 8;
  for (const c of content) {
    bytes.set(c, at);
    at += c.length;
  }
  return bytes;
}

/** A HEIC container whose properties hold an `ispe` for each size (no image data). */
function heicHeader(...sizes: [number, number][]): Uint8Array {
  const ispe = sizes.map(([width, height]) => {
    const body = new Uint8Array(12);
    new DataView(body.buffer).setUint32(4, width);
    new DataView(body.buffer).setUint32(8, height);
    return box('ispe', body);
  });
  const ftyp = box('ftyp', new TextEncoder().encode('heic\0\0\0\0mif1heic'));
  const meta = box(
    'meta',
    new Uint8Array(4),
    box('hdlr', new Uint8Array(20)),
    box('iprp', box('ipco', ...ispe)),
  );
  return new Uint8Array([...ftyp, ...meta]);
}

/** A decoder that reports `width` × `height` and records whether it encoded. */
function fakeDecoder(width: number, height: number, bytes = 1) {
  const encode = vi.fn<DecodedImage['encode']>(async () => Promise.resolve(new Uint8Array(bytes)));
  const close = vi.fn();
  const hasAlpha = vi.fn(async () => Promise.resolve(false));
  const decode = vi.fn(
    async (): Promise<DecodedImage> => Promise.resolve({ width, height, encode, hasAlpha, close }),
  );
  return { decode, encode };
}

/** A `width` × `height` image of random pixels (it does not compress), opaque or not. */
async function noise(width: number, height: number, opaque: boolean): Promise<Uint8Array> {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < pixels.length; at += 65536) {
    crypto.getRandomValues(pixels.subarray(at, at + 65536));
  }
  for (let i = 3; i < pixels.length; i += 4) {
    pixels[i] = opaque ? 255 : 64 + ((pixels[i] as number) % 128);
  }
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')?.putImageData(new ImageData(pixels, width, height), 0, 0);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

/** Whether a pixel of an encoded image is not fully opaque. */
async function seeThrough(bytes: Uint8Array): Promise<boolean> {
  const bitmap = await createImageBitmap(new Blob([bytes.slice()]));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2d context');
  context.drawImage(bitmap, 0, 0);
  const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
  bitmap.close();
  return data.some((value, i) => i % 4 === 3 && value < 255);
}

describe('preparing a picture', () => {
  it('sniffs PNG and JPEG signatures', () => {
    expect(sniffImageFormat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      'png',
    );
    expect(sniffImageFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(sniffImageFormat(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBeUndefined();
  });

  it('keeps PNG and JPEG bytes, re-encodes WebP to PNG and refuses what is not an image', async () => {
    const pngBytes = await canvasImage('image/png', 40, 30);
    const png = await prepareImage(pngBytes, 'add');
    // Under every bound: the very bytes, byte for byte.
    expect(png).toEqual({
      ok: true,
      image: { format: 'png', bytes: pngBytes, width: 40, height: 30 },
    });
    const jpeg = await prepareImage(await canvasImage('image/jpeg', 20, 10), 'replace');
    expect(jpeg.ok && jpeg.image).toMatchObject({ format: 'jpeg', width: 20, height: 10 });
    const webp = await prepareImage(new Blob([await canvasImage('image/webp', 16, 12)]), 'add');
    expect(webp.ok && webp.image).toMatchObject({ format: 'png', width: 16, height: 12 });
    expect(webp.ok && sniffImageFormat(webp.image.bytes)).toBe('png');
    const text = new TextEncoder().encode('not a picture at all');
    expect(await prepareImage(text, 'add')).toEqual({ ok: false, refusal: 'unsupported-format' });
  });

  it('adds a camera JPEG as it is, sized upright; replacing with it re-encodes it upright (M1-b)', async () => {
    const bytes = withOrientation6(await canvasImage('image/jpeg', 40, 20));
    const added = await prepareImage(bytes, 'add');
    expect(added).toEqual({ ok: true, image: { format: 'jpeg', bytes, width: 20, height: 40 } });
    const replacing = await prepareImage(bytes, 'replace');
    if (!replacing.ok) throw new Error(replacing.refusal);
    expect(replacing.image).toMatchObject({ format: 'jpeg', width: 20, height: 40 });
    expect(replacing.image.bytes).not.toEqual(bytes);
  });

  it('scales an image over the longest-side cap and keeps a JPEG a JPEG', async () => {
    const wide = await prepareImage(
      await canvasImage('image/jpeg', IMAGE_MAX_SIDE + 400, 220),
      'add',
    );
    expect(wide.ok && wide.image).toMatchObject({
      format: 'jpeg',
      width: IMAGE_MAX_SIDE,
      height: 200,
    });
    const tall = await prepareImage(
      await canvasImage('image/png', 110, IMAGE_MAX_SIDE + 400),
      'add',
    );
    expect(tall.ok && tall.image).toMatchObject({
      format: 'png',
      width: 100,
      height: IMAGE_MAX_SIDE,
    });
  });

  it('refuses a file over the byte limit or an image over the pixel limit before decoding it', async () => {
    const { decode } = fakeDecoder(1, 1);
    const huge = { size: IMAGE_MAX_BYTES + 1 } as Blob;
    expect(await prepareImage(huge, 'add', { decode })).toEqual({
      ok: false,
      refusal: 'too-large',
    });
    expect(await prepareImage(pngHeader(9000, 9000), 'replace', { decode })).toEqual({
      ok: false,
      refusal: 'too-large',
    });
    expect(decode).not.toHaveBeenCalled();
  });

  it('refuses a decoded image over the pixel limit without encoding it', async () => {
    // The header says 100 × 100; the decoder finds more.
    const { decode, encode } = fakeDecoder(9000, 9000);
    const webp = webpHeader('VP8X', 100, 100);
    expect(await prepareImage(webp, 'add', { decode })).toEqual({
      ok: false,
      refusal: 'too-large',
    });
    expect(decode).toHaveBeenCalledOnce();
    expect(encode).not.toHaveBeenCalled();
  });

  it('reads the size of a WebP or a HEIC from its header and refuses a huge one undecoded', async () => {
    const huge = [
      webpHeader('VP8 ', 16383, 16383),
      webpHeader('VP8L', 16384, 16384),
      webpHeader('VP8X', 16383, 16383),
      heicHeader([512, 512], [20000, 20000]),
    ];
    for (const bytes of huge) {
      const { decode } = fakeDecoder(1, 1);
      expect(await prepareImage(bytes, 'add', { decode })).toEqual({
        ok: false,
        refusal: 'too-large',
      });
      expect(decode).not.toHaveBeenCalled();
    }
    const small = [
      webpHeader('VP8 ', 30, 20),
      webpHeader('VP8L', 30, 20),
      webpHeader('VP8X', 30, 20),
      heicHeader([30, 20]),
    ];
    for (const bytes of small) {
      const { decode, encode } = fakeDecoder(30, 20);
      expect(await prepareImage(bytes, 'add', { decode })).toMatchObject({
        ok: true,
        image: { format: 'png', width: 30, height: 20 },
      });
      expect(encode).toHaveBeenCalledWith('png', 30, 20);
    }
  });

  it('decodes nothing whose size no header gives, nor an image of no width or no height', async () => {
    const { decode } = fakeDecoder(10, 10);
    for (const bytes of [
      new TextEncoder().encode('GIF89a and the rest'),
      pngHeader(10, 0),
      pngHeader(0, 10),
      webpHeader('VP8X', 10, 10).subarray(0, 20),
    ]) {
      expect(await prepareImage(bytes, 'add', { decode })).toEqual({
        ok: false,
        refusal: 'unsupported-format',
      });
    }
    expect(decode).not.toHaveBeenCalled();
  });

  it('brings a file over the embed bound under it, keeping transparency where it was', {
    timeout: 60_000,
  }, async () => {
    const opaque = await noise(2000, 2000, true);
    expect(opaque.byteLength).toBeGreaterThan(IMAGE_MAX_EMBED_BYTES);
    const photo = await prepareImage(opaque, 'add');
    if (!photo.ok) throw new Error(photo.refusal);
    expect(photo.image.format).toBe('jpeg');
    expect(photo.image.bytes.byteLength).toBeLessThanOrEqual(IMAGE_MAX_EMBED_BYTES);

    const clear = await noise(2000, 2000, false);
    expect(clear.byteLength).toBeGreaterThan(IMAGE_MAX_EMBED_BYTES);
    const cutout = await prepareImage(clear, 'replace');
    if (!cutout.ok) throw new Error(cutout.refusal);
    expect(cutout.image.format).toBe('png');
    expect(cutout.image.bytes.byteLength).toBeLessThanOrEqual(IMAGE_MAX_EMBED_BYTES);
    expect(cutout.image.width).toBeLessThan(2000);
    expect(await seeThrough(cutout.image.bytes)).toBe(true);
  });

  it('refuses an image whose bytes never come under the embed bound', async () => {
    const { decode, encode } = fakeDecoder(5000, 2000, IMAGE_MAX_EMBED_BYTES + 1);
    expect(await prepareImage(pngHeader(5000, 2000), 'add', { decode })).toEqual({
      ok: false,
      refusal: 'too-large',
    });
    // The PNG, the JPEG it became (opaque), then each scale-down.
    expect(encode.mock.calls.map(([format]) => format)).toEqual([
      'png',
      'jpeg',
      'jpeg',
      'jpeg',
      'jpeg',
      'jpeg',
    ]);
  });
});
