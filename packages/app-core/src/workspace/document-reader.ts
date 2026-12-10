/**
 * The viewer's `DocumentReader` built from the workspace: the active document and its page
 * sizes from the workspace store, the CropBoxes from the engine service. The app sets it once
 * (`setDocumentReader(workspaceDocumentReader())`); every call reads the store as it is then.
 */
import {
  getActiveDocument,
  pageContentSize,
  type Rect,
  type Size,
  type SourceId,
  type VirtualDocument,
  type VirtualPage,
} from '@pdf-editor/document-model';

import { getEngineService } from '../engine';
import { workspaceStore } from './workspace-store';

/**
 * A copy of the viewer's interface (`viewer/reader.ts` on the viewer branch, not on `develop`
 * yet). Once the viewer lands, replace this interface with the one line below.
 */
// import type { DocumentReader } from '../viewer/reader';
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

/** The reader the viewer reads the workspace's open document through. */
export function workspaceDocumentReader(): DocumentReader {
  return {
    activeDocument: () => getActiveDocument(workspaceStore.getState().workspace),
    pageContentSize: (page) => pageContentSize(workspaceStore.getState().workspace, page),
    sourceCropBox: (sourceId, index) => getEngineService().pageCropBox(sourceId, index),
  };
}
