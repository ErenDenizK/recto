/**
 * What a view reads of the workspace's pages: the active document (its pages are the page
 * count), and each page's displayed size and total rotation, by the model's rules
 * (`getActiveDocument`, `pageDisplaySize`, `pageTotalRotation`). The app takes the model's types
 * from here rather than depending on `@pdf-editor/document-model` itself.
 */
import {
  getActiveDocument,
  pageDisplaySize,
  pageTotalRotation,
  type PageId,
  type Rotation,
  type Size,
  type SourceId,
  type VirtualDocument,
  type VirtualPage,
  type Workspace,
} from '@pdf-editor/document-model';

export type {
  DocumentId,
  PageId,
  Rotation,
  Size,
  SourceId,
  VirtualDocument,
  VirtualPage,
  Workspace,
} from '@pdf-editor/document-model';

/** The document the workspace shows, if any. */
export function activeDocument(ws: Workspace): VirtualDocument | undefined {
  return getActiveDocument(ws);
}

/** US Letter, for a page whose source the workspace no longer knows (closed meanwhile). */
const FALLBACK_SIZE: Size = { width: 612, height: 792 };

/**
 * A page's displayed size in points (the resize, else the crop box, else the source, blank or
 * image size, turned for quarter rotations) and its total clockwise rotation (its source page's
 * /Rotate plus the model's own). A page whose source is gone, or whose size is empty, shows as
 * Letter, so a view never lays out a page of no size.
 */
export function pageGeometry(
  ws: Workspace,
  page: VirtualPage,
): { readonly size: Size; readonly rotation: Rotation } {
  let rotation: Rotation = page.rotation;
  let size: Size | undefined;
  try {
    rotation = pageTotalRotation(ws, page);
    size = pageDisplaySize(ws, page);
  } catch {
    // The model throws for a source it does not know: Letter, turned as the page is.
  }
  if (size !== undefined && size.width > 0 && size.height > 0) return { size, rotation };
  const quarter = rotation === 90 || rotation === 270;
  return {
    size: quarter ? { width: FALLBACK_SIZE.height, height: FALLBACK_SIZE.width } : FALLBACK_SIZE,
    rotation,
  };
}

/**
 * The turn a page of the active document is shown at: its /Rotate and the app's own together, at
 * which what is put on it stands upright (`viewer/upright.ts`, DSN-159). A page the document no
 * longer has is as its source has it.
 */
export function shownTurn(
  ws: Workspace,
  target: {
    readonly source: SourceId;
    readonly pageIndex: number;
    readonly pageId: PageId;
  },
): Rotation {
  const page = activeDocument(ws)?.pages.find((one) => one.id === target.pageId);
  return page === undefined
    ? (ws.sources[target.source]?.pages[target.pageIndex]?.rotation ?? 0)
    : pageGeometry(ws, page).rotation;
}
