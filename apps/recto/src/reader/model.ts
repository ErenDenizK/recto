/**
 * What the reader reads of the document model. The app does not depend on
 * `@pdf-editor/document-model` itself and app-core re-exports none of its selectors, so the
 * types come through app-core's workspace store and the two selectors the reader needs are
 * restated here with the model's rules (`getActiveDocument`, `pageDisplaySize` with
 * `pageTotalRotation`). A stand-in: once the app takes the model as a dependency (or app-core
 * re-exports these), this file goes.
 */
import type { WorkspaceState } from '@pdf-editor/app-core/workspace';

import type { PageSize } from './layout';

export type Workspace = WorkspaceState['workspace'];
export type VirtualDocument = NonNullable<Workspace['documents'][keyof Workspace['documents']]>;
export type VirtualPage = VirtualDocument['pages'][number];
export type Rotation = VirtualPage['rotation'];
export type SourceId = keyof Workspace['sources'];

/** The document the workspace shows, if any (the model's `getActiveDocument`). */
export function activeDocument(ws: Workspace): VirtualDocument | undefined {
  return ws.activeDocument === undefined ? undefined : ws.documents[ws.activeDocument];
}

/** Letter, for a page whose source the model no longer knows (closed meanwhile). */
const FALLBACK_SIZE: PageSize = { width: 612, height: 792 };

/**
 * A page's displayed size in points and its total clockwise rotation (its source page's
 * /Rotate plus the model's own): the resize, else the crop box, else the source, blank or image
 * size, turned for quarter rotations.
 */
export function pageGeometry(
  ws: Workspace,
  page: VirtualPage,
): { readonly size: PageSize; readonly rotation: Rotation } {
  const source = page.ref.kind === 'source' ? ws.sources[page.ref.source] : undefined;
  const info = page.ref.kind === 'source' ? source?.pages[page.ref.index] : undefined;
  const rotation = (((info?.rotation ?? 0) + page.rotation) % 360) as Rotation;
  const unrotated =
    page.resize ??
    page.cropBox ??
    (page.ref.kind === 'source' ? (info?.size ?? FALLBACK_SIZE) : page.ref.size);
  const { width, height } = unrotated.width > 0 && unrotated.height > 0 ? unrotated : FALLBACK_SIZE;
  const quarter = rotation === 90 || rotation === 270;
  return { size: quarter ? { width: height, height: width } : { width, height }, rotation };
}
