/**
 * A picture file made ready for the engine: PNG or JPEG bytes and the size it shows at, or a
 * refusal code.
 *
 * - **As they are.** PDFium embeds PNG and JPEG itself, so their bytes pass through untouched
 *   (no quality loss, a small recorded edit). Their size is read from the file's own header,
 *   the same in every browser; a JPEG's is the upright one (`jpegInfo`, M1-b).
 * - **Decoded.** Anything else the browser reads (WebP; HEIC and HEIF where WebKit decodes
 *   them) is decoded upright and re-encoded as PNG, which keeps transparency. So is a camera
 *   JPEG that its EXIF turns, when it replaces an image object's pixels: an object's JPEG stream
 *   carries no EXIF, so its bytes as they are would show sideways. A JPEG added as a picture
 *   keeps its bytes; the engine draws a stamp's JPEG upright itself.
 * - **Size first.** Nothing is decoded before its pixel size is known: it is read from the
 *   file's header (PNG's IHDR, JPEG's frame, WebP's VP8, VP8L or VP8X chunk, a HEIF or AVIF
 *   container's `ispe` property), since a file of a few KB can claim a gigabyte of pixels. Over
 *   `IMAGE_MAX_BYTES` to read, or over `IMAGE_MAX_PIXELS`, the file is refused (`too-large`); a
 *   file whose size no header gives is refused as `unsupported-format`, undecoded.
 * - **Bounded bytes.** The bytes ride in the history and the session inline (PF-27), so none
 *   leaves here above `IMAGE_MAX_EMBED_BYTES`. A longest side over `IMAGE_MAX_SIDE` is scaled
 *   down (the old app's cap for embedded images), a JPEG staying a JPEG. Encoded bytes still
 *   over the bound turn an opaque image into a JPEG, then scale it down until they fit; an image
 *   with transparency stays a PNG and is scaled down. One that never fits is `too-large`.
 * - **Refused.** A file no decoder reads is `unsupported-format`.
 *
 * Decoding needs the DOM (`createImageBitmap`, a canvas), so it is a function the caller may
 * pass (`ImageDecoder`); `browserImageDecoder` is the default.
 *
 * Ported from apps/web `files/images.ts` (`sniffImageType`, `decodeImageFile`) and
 * `image-objects/actions.ts` (`replacementOfFile`, `reencodePng`). The byte and pixel limits are
 * new: the old app had none and let a huge file fail inside the decoder.
 */
import { jpegInfo, uprightSize } from '@pdf-editor/engine/images';

/** The encodings the engine embeds as they are. */
export type ImageFormat = 'png' | 'jpeg';

/** Why an image operation was refused; nothing changed. */
export type ImageRefusal =
  /** Not an image any decoder here reads, or pixels the engine cannot take. */
  | 'unsupported-format'
  /** Over `IMAGE_MAX_BYTES` or `IMAGE_MAX_PIXELS`, or never under `IMAGE_MAX_EMBED_BYTES`. */
  | 'too-large'
  /** The engine cannot make this change to the object (a degenerate size, a locked stamp). */
  | 'not-editable'
  /** The page changed since the image was listed: list again. */
  | 'stale'
  /** The history moved (an undo) while the change ran: it was taken back. */
  | 'interrupted'
  /**
   * The image is in a form the document draws more than once (`LocatedImage.sharedForm`): an
   * edit takes it out of the form, so the other places would lose it (DSN-120).
   */
  | 'shared-form'
  /** What was pressed is an image inside forms nested deeper than the engine walks. */
  | 'nested'
  /** What was pressed is a drawn shape, not an image (`imageAbsenceAt`). */
  | 'drawing';

/** Largest file read, in bytes. */
export const IMAGE_MAX_BYTES = 50 * 1024 * 1024;
/** Largest image handed to the engine, in bytes: it rides inline in its edit (PF-27). */
export const IMAGE_MAX_EMBED_BYTES = 8 * 1024 * 1024;
/** Largest image taken, in pixels: its decode alone is 4 bytes a pixel (256 MB here). */
export const IMAGE_MAX_PIXELS = 8192 * 8192;
/** The longest side an embedded image keeps, in pixels; larger ones are scaled down. */
export const IMAGE_MAX_SIDE = 4000;

/** For pickers: the formats the browser decoders read (HEIC and HEIF only in WebKit). */
export const IMAGE_ACCEPT =
  'image/png,image/jpeg,image/webp,image/heic,image/heif,.png,.jpg,.jpeg,.webp,.heic,.heif';

export interface PreparedImage {
  readonly format: ImageFormat;
  readonly bytes: Uint8Array;
  /** Pixel size as shown (upright). */
  readonly width: number;
  readonly height: number;
}

export type Prepared =
  | { readonly ok: true; readonly image: PreparedImage }
  | { readonly ok: false; readonly refusal: ImageRefusal };

/** An image decoded upright, ready to encode at any size. */
export interface DecodedImage {
  readonly width: number;
  readonly height: number;
  /** The image drawn at `width` × `height` pixels and encoded. */
  encode(format: ImageFormat, width: number, height: number): Promise<Uint8Array>;
  /** Whether a pixel is not fully opaque. */
  hasAlpha(): Promise<boolean>;
  close(): void;
}

/** Decodes a file upright; rejects when it is not an image it reads. */
export type ImageDecoder = (file: Blob) => Promise<DecodedImage>;

/** The browser's decoder: `createImageBitmap` (EXIF applied) and an `OffscreenCanvas`. */
export const browserImageDecoder: ImageDecoder = async (file) => {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  return {
    width: bitmap.width,
    height: bitmap.height,
    async encode(format, width, height) {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No 2D context to encode the image');
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = await canvas.convertToBlob({ type: `image/${format}`, quality: 0.92 });
      return new Uint8Array(await blob.arrayBuffer());
    },
    hasAlpha() {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) return Promise.reject(new Error('No 2D context to read the image'));
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return Promise.resolve(true);
      return Promise.resolve(false);
    },
    close: () => bitmap.close(),
  };
};

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

/** The container from the first bytes; a file's MIME type can lie. */
export function sniffImageFormat(bytes: Uint8Array): ImageFormat | undefined {
  if (PNG_MAGIC.every((b, i) => bytes[i] === b)) return 'png';
  if (JPEG_MAGIC.every((b, i) => bytes[i] === b)) return 'jpeg';
  return undefined;
}

/** A PNG's size from its IHDR chunk, which the format puts first. */
function pngSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes.length < 24) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, 24);
  if (view.getUint32(12) !== 0x49484452) return undefined; // "IHDR"
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

interface Size {
  readonly width: number;
  readonly height: number;
}

/** Whether `bytes` hold the ASCII `text` at `at`. */
function ascii(bytes: Uint8Array, at: number, text: string): boolean {
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

/** A WebP's canvas size from its first chunk: VP8 (lossy), VP8L (lossless) or VP8X (extended). */
function webpSize(bytes: Uint8Array): Size | undefined {
  if (bytes.length < 30 || !ascii(bytes, 0, 'RIFF') || !ascii(bytes, 8, 'WEBP')) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, 30);
  if (ascii(bytes, 12, 'VP8 ')) {
    // A key frame's start code, then 14-bit width and height.
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return undefined;
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  }
  if (ascii(bytes, 12, 'VP8L')) {
    if (bytes[20] !== 0x2f) return undefined;
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(bytes, 12, 'VP8X')) {
    const width = (view.getUint32(24, true) & 0xffffff) + 1;
    const height = (view.getUint32(26, true) >>> 8) + 1;
    return { width, height };
  }
  return undefined;
}

/**
 * A HEIF or AVIF image's size from its container: the largest `ispe` (image spatial extents)
 * property in `meta` → `iprp` → `ipco` (a grid's own size is its largest; its tiles are smaller).
 */
function heifSize(bytes: Uint8Array): Size | undefined {
  if (bytes.length < 12 || !ascii(bytes, 4, 'ftyp')) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  /** The boxes between `start` and `end`: type and content range. */
  function* boxes(start: number, end: number) {
    let at = start;
    while (at + 8 <= end) {
      let size = view.getUint32(at);
      let header = 8;
      if (size === 1) {
        if (at + 16 > end) return;
        size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12);
        header = 16;
      } else if (size === 0) {
        size = end - at;
      }
      if (size < header || at + size > end) return;
      yield { type: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), at, header, size };
      at += size;
    }
  }
  const child = (start: number, end: number, type: string) => {
    for (const box of boxes(start, end)) if (box.type === type) return box;
    return undefined;
  };
  const meta = child(0, bytes.length, 'meta');
  // `meta` is a full box: four bytes of version and flags before its children.
  const iprp = meta && child(meta.at + meta.header + 4, meta.at + meta.size, 'iprp');
  const ipco = iprp && child(iprp.at + iprp.header, iprp.at + iprp.size, 'ipco');
  if (!ipco) return undefined;
  let largest: Size | undefined;
  for (const box of boxes(ipco.at + ipco.header, ipco.at + ipco.size)) {
    if (box.type !== 'ispe' || box.size < box.header + 12) continue;
    const width = view.getUint32(box.at + box.header + 4);
    const height = view.getUint32(box.at + box.header + 8);
    if (!largest || width * height > largest.width * largest.height) largest = { width, height };
  }
  return largest;
}

/** Size, and for a JPEG its turn, from the file's header, without decoding it. */
function headerOf(bytes: Uint8Array, format: ImageFormat | undefined) {
  if (format === 'png') {
    const size = pngSize(bytes);
    return size && { ...size, turned: false };
  }
  if (format === 'jpeg') {
    const info = jpegInfo(bytes);
    return info && { ...uprightSize(info), turned: info.orientation !== 1 };
  }
  const size = webpSize(bytes) ?? heifSize(bytes);
  return size && { ...size, turned: false };
}

const refused = (refusal: ImageRefusal): Prepared => ({ ok: false, refusal });

export interface PrepareOptions {
  readonly decode?: ImageDecoder;
  /**
   * Decode and re-encode even a PNG or JPEG (a PNG PDFium's own decoder refuses, such as a
   * 16-bit one, goes in through the browser's).
   */
  readonly reencode?: boolean;
}

/**
 * Makes `file` ready for the engine: `add` places it as a picture, `replace` gives an image
 * object its pixels (see the module comment).
 */
export async function prepareImage(
  file: Blob | Uint8Array,
  use: 'add' | 'replace',
  options: PrepareOptions = {},
): Promise<Prepared> {
  const size = file instanceof Uint8Array ? file.byteLength : file.size;
  if (size > IMAGE_MAX_BYTES) return refused('too-large');
  const bytes = file instanceof Uint8Array ? file : new Uint8Array(await file.arrayBuffer());
  const format = sniffImageFormat(bytes);
  const header = headerOf(bytes, format);
  if (!header || header.width <= 0 || header.height <= 0) return refused('unsupported-format');
  if (header.width * header.height > IMAGE_MAX_PIXELS) return refused('too-large');
  const fits = Math.max(header.width, header.height) <= IMAGE_MAX_SIDE;
  const upright = !header.turned || use === 'add';
  const small = bytes.byteLength <= IMAGE_MAX_EMBED_BYTES;
  if (format && fits && upright && small && options.reencode !== true) {
    return { ok: true, image: { format, bytes, width: header.width, height: header.height } };
  }
  let decoded: DecodedImage;
  try {
    decoded = await (options.decode ?? browserImageDecoder)(new Blob([bytes.slice()]));
  } catch {
    return refused('unsupported-format');
  }
  try {
    if (decoded.width * decoded.height > IMAGE_MAX_PIXELS) return refused('too-large');
    return await encodeWithin(decoded, format === 'jpeg' ? 'jpeg' : 'png');
  } catch {
    return refused('unsupported-format');
  } finally {
    decoded.close();
  }
}

/** Scale-downs tried before an image that does not fit `IMAGE_MAX_EMBED_BYTES` is refused. */
const SHRINK_TRIES = 4;

/**
 * Encodes `decoded` as `format` within `IMAGE_MAX_SIDE` and `IMAGE_MAX_EMBED_BYTES`: an opaque
 * PNG over the bound becomes a JPEG, then each try scales the image by the square root of the
 * bytes over (a little more), until it fits (module comment).
 */
async function encodeWithin(decoded: DecodedImage, preferred: ImageFormat): Promise<Prepared> {
  const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(decoded.width, decoded.height));
  let width = Math.max(1, Math.round(decoded.width * scale));
  let height = Math.max(1, Math.round(decoded.height * scale));
  let format = preferred;
  let bytes = await decoded.encode(format, width, height);
  if (bytes.byteLength > IMAGE_MAX_EMBED_BYTES && format === 'png' && !(await decoded.hasAlpha())) {
    format = 'jpeg';
    bytes = await decoded.encode(format, width, height);
  }
  for (let tries = 0; bytes.byteLength > IMAGE_MAX_EMBED_BYTES && tries < SHRINK_TRIES; tries++) {
    const shrink = Math.sqrt(IMAGE_MAX_EMBED_BYTES / bytes.byteLength) * 0.9;
    width = Math.max(1, Math.round(width * shrink));
    height = Math.max(1, Math.round(height * shrink));
    bytes = await decoded.encode(format, width, height);
  }
  if (bytes.byteLength > IMAGE_MAX_EMBED_BYTES) return refused('too-large');
  return { ok: true, image: { format, bytes, width, height } };
}
