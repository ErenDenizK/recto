/**
 * The document reader: everything the reading slice needs to know about the open document,
 * behind one narrow interface instead of an import of the workspace store or the engine. The
 * app sets it once (`setDocumentReader`), from the workspace store and the engine service; the
 * viewer only reads through it. Until one is set there is no document: no active document, no
 * crop box, and a page size that throws (callers keep their fallback).
 */
import type {
  Rect,
  Size,
  SourceId,
  VirtualDocument,
  VirtualPage,
} from '@pdf-editor/document-model';

export interface DocumentReader {
  /** The document the page view shows (the workspace's active one), or undefined. */
  activeDocument(): VirtualDocument | undefined;
  /**
   * The unrotated size of `page`'s content in points, as the model's `pageContentSize` gives
   * it for the current workspace. Throws when the page's source is unknown (closed meanwhile).
   */
  pageContentSize(page: VirtualPage): Size;
  /**
   * The CropBox of page `index` of source `sourceId`, in that page's user space, as the engine
   * read it when the source opened (`EngineService.pageCropBox`); undefined while not known.
   */
  sourceCropBox(sourceId: SourceId, index: number): Rect | undefined;
}

/** No document open: what the viewer reads before the app sets its reader. */
const NO_DOCUMENT: DocumentReader = {
  activeDocument: () => undefined,
  pageContentSize: () => {
    throw new Error('No document reader is set');
  },
  sourceCropBox: () => undefined,
};

let current: DocumentReader = NO_DOCUMENT;

/** Sets what the viewer reads the open document through; null goes back to no document. */
export function setDocumentReader(reader: DocumentReader | null): void {
  current = reader ?? NO_DOCUMENT;
}

/** The reader the viewer reads the open document through (`setDocumentReader`). */
export function documentReader(): DocumentReader {
  return current;
}
