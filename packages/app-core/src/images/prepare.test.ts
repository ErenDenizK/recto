// Picture files made ready for the engine. The sniffing, pass-through, re-encoding, EXIF and
// longest-side tests are ported from apps/web `files/images.test.ts`; the limits are new.
import { describe, expect, it, vi } from 'vitest';

import {
  type DecodedImage,
  IMAGE_MAX_BYTES,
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

/** A decoder that reports `width` × `height` and records whether it encoded. */
function fakeDecoder(width: number, height: number) {
  const encode = vi.fn(async () => Promise.resolve(new Uint8Array([1])));
  const close = vi.fn();
  const decode = vi.fn(
    async (): Promise<DecodedImage> => Promise.resolve({ width, height, encode, close }),
  );
  return { decode, encode };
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
    const { decode, encode } = fakeDecoder(9000, 9000);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(await prepareImage(webp, 'add', { decode })).toEqual({
      ok: false,
      refusal: 'too-large',
    });
    expect(decode).toHaveBeenCalledOnce();
    expect(encode).not.toHaveBeenCalled();
  });
});
