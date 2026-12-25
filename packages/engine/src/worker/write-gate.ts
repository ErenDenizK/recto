/**
 * Which worker calls may change a document, so the image editor's kept snapshot (`Snapshots`,
 * DSN-120) is never read after one began and never held after one ended (a close included).
 */
import type { Snapshots } from '../image-objects/absence';
import type { PdfiumWorkerApi } from './pdfium-protocol';

/**
 * Whether each call may change a document. Every call is listed, so a new one must be placed;
 * one in doubt is a `write`, which only costs the image editor a fresh snapshot. `edit`: an
 * image edit, a write that may read the snapshot taken before it began.
 */
export const ACCESS: Record<keyof PdfiumWorkerApi, 'read' | 'write' | 'edit'> = {
  configure: 'write',
  wasmModule: 'read',
  open: 'write',
  close: 'write',
  renderPage: 'read',
  getPageText: 'read',
  search: 'read',
  listAnnotations: 'read',
  createAnnotation: 'write',
  updateAnnotation: 'write',
  deleteAnnotation: 'write',
  getAnnotationAppearance: 'read',
  appendInkPath: 'write',
  listFormFields: 'read',
  setFormFieldValue: 'write',
  applyRedactions: 'write',
  save: 'write',
  copyPages: 'read',
  verify: 'read',
  locateRuns: 'read',
  analyzeRun: 'read',
  analyzeParagraphs: 'read',
  glyphPaths: 'read',
  checkEditability: 'read',
  applyTextEdit: 'write',
  analyzeParagraphLayout: 'read',
  applyParagraphEdit: 'write',
  renderParagraphPreview: 'write',
  locateImages: 'read',
  imageAbsenceAt: 'read',
  extractImage: 'read',
  transformImage: 'edit',
  removeImage: 'edit',
  replaceImage: 'edit',
  applyRedactionPlan: 'write',
  verifyRedactedOutput: 'read',
  computeSaveReceipt: 'read',
  ocrPageFacts: 'read',
  renderForOcr: 'read',
  applyOcrLayer: 'write',
  destroy: 'write',
};

/** Wraps each write of `api` in place: `snapshots` is told when it begins and when it ends. */
export function gateWrites(api: PdfiumWorkerApi, snapshots: Snapshots): void {
  for (const name of Object.keys(ACCESS) as (keyof PdfiumWorkerApi)[]) {
    const access = ACCESS[name];
    if (access === 'read') continue;
    const run = (api[name] as (...args: unknown[]) => unknown).bind(api);
    const ended = () => snapshots.end();
    (api as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
      snapshots.begin(access === 'edit');
      try {
        const result = run(...args);
        if (result instanceof Promise) return result.finally(ended);
        ended();
        return result;
      } catch (error) {
        ended();
        throw error;
      }
    };
  }
}
