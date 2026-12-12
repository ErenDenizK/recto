/**
 * What a drag lifts off a page (PF-34): the page as it would be without the thing being moved,
 * the thing alone and, for an image object, what the page paints over it, each rendered by the
 * engine for that one render while nothing of the document changes. The interface asks for them
 * when a thing is selected and shows them while it is dragged: the page without it at its old
 * place, the thing alone in the box, and what lay over it still over it.
 *
 * A piece is an image object (by its `ImageObjectRef`) or an annotation (a placed picture, a
 * signature, a stroke, a shape, a text box, by its id). Renders are not cached: each is asked
 * for once per selection, at the page's revision then.
 */
import type { Rect, Rotation, SourceId } from '@pdf-editor/document-model';
import type { PagePiece } from '@pdf-editor/engine';

import { getEngineService } from '../engine';
import type { PageImage } from './page-images';

export type { PagePiece };

/** The piece of an image the image tool lists: an object by its reference, a picture by id. */
export function pieceOf(image: PageImage): PagePiece {
  return image.kind === 'object'
    ? { kind: 'image', ref: image.image }
    : { kind: 'annotation', id: image.stamp.id };
}

export interface PieceRequest {
  /** Device pixels per point. */
  readonly scale: number;
  /** The view's rotation on top of the page's /Rotate (`VirtualPage.rotation`). */
  readonly rotation: Rotation;
  /** The part of the page rendered, user space. */
  readonly clip: Rect;
  readonly piece: PagePiece;
  /**
   * `without`: the page without the piece. `alone`: the piece by itself on transparent.
   * `over`: what the page paints after an image object (its later content, annotations and
   * fields) on transparent.
   */
  readonly mode: 'without' | 'alone' | 'over';
  readonly signal?: AbortSignal;
}

/**
 * The render `request` asks for, as a bitmap the caller owns (and closes). Rejects when the
 * engine cannot make it: a piece gone stale, or an annotation without /F (PF-34).
 */
export async function renderPiece(
  source: SourceId,
  index: number,
  request: PieceRequest,
): Promise<ImageBitmap> {
  const service = getEngineService();
  const opened = await service.ensureOpen(source);
  if (!opened.ok) throw new Error(`Reopening ${source} failed: ${opened.error.message}`);
  const { piece, mode, ...options } = request;
  if (mode === 'over' && piece.kind !== 'image') throw new Error('Only an image has an over');
  const engine = await service.engine();
  const result = await engine.renderPage(source, index, {
    ...options,
    ...(mode === 'alone'
      ? { only: piece }
      : mode === 'over' && piece.kind === 'image'
        ? { over: piece }
        : { without: piece }),
  });
  return result.bitmap;
}
