/**
 * The accessibility tags of a file that is saved with its own pages in their own order (PF-44):
 * its structure tree goes over whole, once what the edits took out is out of it too.
 */
import {
  PDFArray,
  PDFDict,
  type PDFDocument,
  PDFName,
  type PDFObject,
  PDFStream,
} from '@cantoo/pdf-lib';

import { pruneStructure } from '../redaction/scrub-structure';

const N = {
  ActualText: PDFName.of('ActualText'),
  K: PDFName.of('K'),
  Pg: PDFName.of('Pg'),
  Resources: PDFName.of('Resources'),
  StructTreeRoot: PDFName.of('StructTreeRoot'),
  XObject: PDFName.of('XObject'),
};

/** The pictures and forms the pages can draw, those inside forms included. */
function drawnXObjects(doc: PDFDocument): Set<PDFStream> {
  const { context } = doc;
  const drawn = new Set<PDFStream>();
  const visit = (resources: PDFObject | undefined): void => {
    const dict = context.lookupMaybe(resources, PDFDict);
    const xObjects = context.lookupMaybe(dict?.get(N.XObject), PDFDict);
    for (const [, ref] of xObjects?.entries() ?? []) {
      const stream = context.lookup(ref);
      if (!(stream instanceof PDFStream) || drawn.has(stream)) continue;
      drawn.add(stream);
      visit(stream.dict.get(N.Resources));
    }
  };
  for (const { node } of doc.getPages()) visit(node.Resources());
  return drawn;
}

/**
 * Makes the structure tree of `doc` (a private copy of the source) fit its pages as they are now,
 * and says whether it can be kept. Redaction's `pruneStructure` does the work: references to
 * marked content and annotations that are gone are dropped, so a deleted comment or picture does
 * not stay in the file through its tag. A tree it cannot read, or finds unsound, is not kept.
 *
 * `annotations` are the annotations the output will have. On `editedPages` an element's
 * /ActualText, the words a reader speaks instead of the page's, goes: it may hold the words the
 * edit replaced, and the page's own are read then.
 */
export function prepareStructureTree(
  doc: PDFDocument,
  annotations: ReadonlySet<PDFDict>,
  editedPages: readonly number[],
): boolean {
  const { context, catalog } = doc;
  try {
    const gone = new Set<PDFDict>();
    for (const [, object] of context.enumerateIndirectObjects()) {
      if (object instanceof PDFDict && !annotations.has(object)) gone.add(object);
    }
    const { outcome } = pruneStructure(doc, gone, drawnXObjects(doc));
    if (outcome !== 'intact' && outcome !== 'pruned') return false;
    const pages = doc.getPages();
    const edited = new Set<PDFObject>(editedPages.flatMap((index) => pages[index]?.ref ?? []));
    /** Whether `node` or anything under it is on an edited page; the pruned tree has no cycle. */
    const forget = (node: PDFDict): boolean => {
      const kids = context.lookup(node.get(N.K));
      let touched = edited.has(node.get(N.Pg) as PDFObject);
      for (const kid of kids instanceof PDFArray ? kids.asArray() : [kids]) {
        const child = context.lookup(kid);
        if (child instanceof PDFDict && forget(child)) touched = true;
      }
      if (touched) node.delete(N.ActualText);
      return touched;
    };
    if (edited.size > 0) forget(context.lookup(catalog.get(N.StructTreeRoot), PDFDict));
    return true;
  } catch {
    return false;
  }
}
