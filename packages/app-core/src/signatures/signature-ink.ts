// What a signature is made of, and the field-by-field check every stored record passes.
/**
 * The three kinds the old signature tool made (apps/web `signatures/saved-signatures.ts`,
 * MK-13), with one change: a drawn signature keeps each point's pressure, so the placed ink
 * can be as thick and thin as the pen was (the stroke is a vector, never an image).
 *
 * - **drawn**: strokes in pad units (the pad is 440 × 160 whatever size it is shown at), each
 *   point with its pressure, 0 to 1 (a mouse reports 0.5).
 * - **typed**: the text, drawn in the signature face when it is placed (`typed-signature.ts`).
 * - **image**: a PNG or JPEG as a data URL, with its pixel size.
 */

/** The pad's own units: strokes are kept in them whatever size the pad is drawn at. */
export const PAD_WIDTH = 440;
export const PAD_HEIGHT = 160;

/** Limits a stored record must keep to be read back. */
export const NAME_MAX = 60;
export const TYPED_MAX = 80;
const STROKES_MAX = 400;
const POINTS_MAX = 20_000;
/** Strokes may leave the pad by a little (a pen lifted past its edge). */
const PAD_SLACK = 60;
/** A kept image's data URL stays under this many characters (about 2.2 MB of image). */
export const DATA_URL_MAX = 3_000_000;
export const IMAGE_SIDE_MAX = 8192;

/** A point of a drawn stroke, in pad units, with the pen's pressure there (0 to 1). */
export interface StrokePoint {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
}

export type SignatureInk =
  | { readonly kind: 'drawn'; readonly strokes: readonly (readonly StrokePoint[])[] }
  | { readonly kind: 'typed'; readonly text: string }
  | {
      readonly kind: 'image';
      /** `data:image/png;base64,…` or `data:image/jpeg;base64,…`. */
      readonly dataUrl: string;
      readonly width: number;
      readonly height: number;
    };

export type SavedSignature = SignatureInk & {
  readonly id: string;
  /** When it was kept (ms since the epoch); the list is newest first. */
  readonly createdAt: number;
  /** The person's name for it; empty when none was given. */
  readonly name: string;
};

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const DATA_URL = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function validPoint(value: unknown): value is StrokePoint {
  if (!isRecord(value)) return false;
  const { x, y, pressure } = value;
  return (
    finite(x) &&
    finite(y) &&
    finite(pressure) &&
    x >= -PAD_SLACK &&
    x <= PAD_WIDTH + PAD_SLACK &&
    y >= -PAD_SLACK &&
    y <= PAD_HEIGHT + PAD_SLACK &&
    pressure >= 0 &&
    pressure <= 1
  );
}

function validStrokes(value: unknown): value is StrokePoint[][] {
  if (!Array.isArray(value) || value.length === 0 || value.length > STROKES_MAX) return false;
  let points = 0;
  for (const stroke of value as unknown[]) {
    if (!Array.isArray(stroke) || stroke.length === 0) return false;
    points += stroke.length;
    if (points > POINTS_MAX) return false;
    if (!stroke.every(validPoint)) return false;
  }
  return true;
}

const side = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= IMAGE_SIDE_MAX;

/** The ink of a record or of what the maker made, or null when it is not one. */
export function parseSignatureInk(value: unknown): SignatureInk | null {
  if (!isRecord(value)) return null;
  switch (value.kind) {
    case 'drawn':
      return validStrokes(value.strokes)
        ? {
            kind: 'drawn',
            strokes: value.strokes.map((s) => s.map(({ x, y, pressure }) => ({ x, y, pressure }))),
          }
        : null;
    case 'typed': {
      if (typeof value.text !== 'string') return null;
      const text = value.text.trim();
      return text.length > 0 && text.length <= TYPED_MAX ? { kind: 'typed', text } : null;
    }
    case 'image':
      return typeof value.dataUrl === 'string' &&
        value.dataUrl.length <= DATA_URL_MAX &&
        DATA_URL.test(value.dataUrl) &&
        side(value.width) &&
        side(value.height)
        ? { kind: 'image', dataUrl: value.dataUrl, width: value.width, height: value.height }
        : null;
    default:
      return null;
  }
}

/** A stored record as a saved signature, checked field by field; null when any is wrong. */
export function parseSavedSignature(value: unknown): SavedSignature | null {
  if (!isRecord(value)) return null;
  const { id, createdAt, name } = value;
  if (typeof id !== 'string' || !SAFE_ID.test(id)) return null;
  if (!finite(createdAt) || createdAt <= 0) return null;
  if (name !== undefined && (typeof name !== 'string' || name.length > NAME_MAX)) return null;
  const ink = parseSignatureInk(value);
  if (!ink) return null;
  return { ...ink, id, createdAt, name: (name ?? '').trim() };
}

/**
 * A drawn signature as it is kept: empty strokes dropped, points rounded to 0.1 pad units and
 * pressure to 0.01 (clamped to 0 to 1).
 */
export function drawnInk(strokes: readonly (readonly StrokePoint[])[]): SignatureInk {
  const tenth = (v: number) => Math.round(v * 10) / 10;
  return {
    kind: 'drawn',
    strokes: strokes
      .filter((s) => s.length > 0)
      .map((s) =>
        s.map((p) => ({
          x: tenth(p.x),
          y: tenth(p.y),
          pressure: Math.min(1, Math.max(0, Math.round(p.pressure * 100) / 100)),
        })),
      ),
  };
}
