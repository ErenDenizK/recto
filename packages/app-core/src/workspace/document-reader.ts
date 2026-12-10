/**
 * The viewer's `DocumentReader` built from the workspace: the active document and its page
 * sizes from the workspace store, the CropBoxes from the engine service. The app sets it once
 * (`setDocumentReader(workspaceDocumentReader())`); every call reads the store as it is then.
 */
import { getActiveDocument, pageContentSize } from '@pdf-editor/document-model';

import { getEngineService } from '../engine';
import type { DocumentReader } from '../viewer/reader';
import { workspaceStore } from './workspace-store';

/** The reader the viewer reads the workspace's open document through. */
export function workspaceDocumentReader(): DocumentReader {
  return {
    activeDocument: () => getActiveDocument(workspaceStore.getState().workspace),
    pageContentSize: (page) => pageContentSize(workspaceStore.getState().workspace, page),
    sourceCropBox: (sourceId, index) => getEngineService().pageCropBox(sourceId, index),
  };
}
