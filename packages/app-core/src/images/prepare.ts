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
 * - **Size.** Over `IMAGE_MAX_BYTES`, or over `IMAGE_MAX_PIXELS` by the header or once decoded,
 *   the file is refused (`too-large`) before it costs the memory a decode takes. A longest side
 *   over `IMAGE_MAX_SIDE` is scaled down once, a JPEG staying a JPEG (the old app's cap for
 *   embedded images).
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
  /** Over `IMAGE_MAX_BYTES` or `IMAGE_MAX_PIXELS`. */
  | 'too-large'
  /** The engine cannot make this change to the object (a degenerate size, a locked stamp). */
  | 'not-editable'
  /** The page changed since the image was listed: list again. */
  | 'stale'
  /** The history moved (an undo) while the change ran: it was taken back. */
  | 'interrupted'
  /** The engine could not be brought to the history first (a replay failed). */
  | 'out-of-step';

/** Largest file taken, in bytes. */
export const IMAGE_MAX_BYTES = 50 * 1024 * 1024;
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

/** Size and turn of a PNG or JPEG from its header, without decoding it. */
function headerOf(bytes: Uint8Array, format: ImageFormat) {
  if (format === 'png') {
    const size = pngSize(bytes);
    return size && { ...size, turned: false };
  }
  const info = jpegInfo(bytes);
  return info && { ...uprightSize(info), turned: info.orientation !== 1 };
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
  const header = format && headerOf(bytes, format);
  if (header) {
    if (header.width * header.height > IMAGE_MAX_PIXELS) return refused('too-large');
    const fits = Math.max(header.width, header.height) <= IMAGE_MAX_SIDE;
    const upright = !header.turned || use === 'add';
    if (format && fits && upright && options.reencode !== true && header.width > 0) {
      return { ok: true, image: { format, bytes, width: header.width, height: header.height } };
    }
  }
  let decoded: DecodedImage;
  try {
    decoded = await (options.decode ?? browserImageDecoder)(new Blob([bytes.slice()]));
  } catch {
    return refused('unsupported-format');
  }
  try {
    if (decoded.width * decoded.height > IMAGE_MAX_PIXELS) return refused('too-large');
    const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const to: ImageFormat = format === 'jpeg' ? 'jpeg' : 'png';
    return {
      ok: true,
      image: { format: to, bytes: await decoded.encode(to, width, height), width, height },
    };
  } catch {
    return refused('unsupported-format');
  } finally {
    decoded.close();
  }
}
