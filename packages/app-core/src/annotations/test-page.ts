/**
 * Test support for the annotations core on the real engine: a fixture opened as a document in
 * the workspace, the page target of one of its pages, the history's labels, and a reset of
 * every store the core keeps.
 */
import {
  getActiveDocument,
  historyEntries,
  type PageId,
  type SourceId,
} from '@pdf-editor/document-model';
import { expect } from 'vitest';

import { bootTestEngine, fixtureFile } from '../workspace/test-engine';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import { type PageTarget, resetAnnotationStore } from './annotation-store';
import { resetEditRunner } from './edit-runner';
import { setAnnotationWording } from './labels';

export const model = () => workspaceStore.getState();

export interface OpenedPage {
  readonly source: SourceId;
  readonly doc: string;
  readonly pages: readonly PageId[];
  /** The target of page `pageIndex` (0-based) of the document. */
  readonly target: (pageIndex?: number) => PageTarget;
}

/** Opens fixture `name` as the active document. */
export async function openFixture(name: string): Promise<OpenedPage> {
  bootTestEngine();
  const report = await model().openFiles([await fixtureFile(name)]);
  expect(report.skipped).toEqual([]);
  const doc = getActiveDocument(model().workspace);
  const first = doc?.pages[0];
  if (!doc || first?.ref.kind !== 'source') throw new Error('not opened');
  const source = first.ref.source;
  const pages = doc.pages.map((p) => p.id);
  return {
    source,
    doc: doc.id,
    pages,
    target: (pageIndex = 0) => ({
      source,
      pageIndex,
      pageId: pages[pageIndex] as PageId,
      position: pageIndex + 1,
    }),
  };
}

/** The history's labels, oldest first. */
export function labels(): string[] {
  return historyEntries(model().history).map((e) => e.label);
}

/** Every store of the core back to its start (between tests). */
export function resetCore(): void {
  resetWorkspace();
  resetEditRunner();
  resetAnnotationStore();
  setAnnotationWording(null);
}
