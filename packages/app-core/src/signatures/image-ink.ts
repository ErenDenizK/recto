// A picked image as a signature's ink.
/**
 * Ported from apps/web `signatures/image-ink.ts` (MK-13 §4), without the old app's image
 * decoder: the browser decodes the file upright (EXIF orientation applied). A PNG is kept as
 * it is; any other image is drawn upright and re-encoded, a JPEG as JPEG, anything else as
 * PNG (which keeps a transparent background). An image wider than 1600 or taller than 800 px,
 * or one whose data URL would pass the store's limit, is scaled down first.
 */
import { DATA_URL_MAX, type SignatureInk } from './signature-ink';

const MAX_WIDTH = 1600;
const MAX_HEIGHT = 800;
/** Base64 grows bytes by 4/3; leave room for the header. */
const BYTES_MAX = Math.floor((DATA_URL_MAX - 64) * 0.75);
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

function base64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** The file as image ink; rejects when the browser cannot read it as an image. */
export async function imageInk(file: Blob): Promise<SignatureInk> {
  const original = await file.arrayBuffer();
  const head = new Uint8Array(original, 0, Math.min(4, original.byteLength));
  const png = PNG_MAGIC.every((byte, i) => head[i] === byte);
  const jpeg = head[0] === 0xff && head[1] === 0xd8;
  const bitmap = await createImageBitmap(new Blob([original]), { imageOrientation: 'from-image' });
  try {
    const fit = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
    let bytes = original;
    let type = 'image/png';
    let width = bitmap.width;
    let height = bitmap.height;
    if (!png || fit < 1 || original.byteLength > BYTES_MAX) {
      width = Math.max(1, Math.round(bitmap.width * fit));
      height = Math.max(1, Math.round(bitmap.height * fit));
      type = jpeg ? 'image/jpeg' : 'image/png';
      const canvas = new OffscreenCanvas(width, height);
      const g = canvas.getContext('2d');
      if (!g) throw new Error('No 2D context for the signature image');
      g.drawImage(bitmap, 0, 0, width, height);
      const blob = await canvas.convertToBlob({ type, quality: 0.92 });
      bytes = await blob.arrayBuffer();
    }
    const dataUrl = `data:${type};base64,${base64(new Uint8Array(bytes))}`;
    if (dataUrl.length > DATA_URL_MAX) throw new Error('The signature image is too large');
    return { kind: 'image', dataUrl, width, height };
  } finally {
    bitmap.close();
  }
}
