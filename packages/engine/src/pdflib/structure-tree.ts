/**
 * Whether a source's accessibility tags can go into the output (PF-44). `planExport` lets them go
 * only with a document whose own content is untouched; here the tree itself is looked at. It is
 * never repaired: one that names anything the saved pages do not have (a page or a comment taken
 * out by an earlier program, a form no page draws) would bring that back into the file, so it
 * does not go at all.
 */
import {
  PDFArray,
  PDFDict,
  type PDFDocument,
  PDFName,
  type PDFObject,
  PDFPageLeaf,
  PDFStream,
} from '@cantoo/pdf-lib';

const N = {
  MarkInfo: PDFName.of('MarkInfo'),
  Obj: PDFName.of('Obj'),
  Parent: PDFName.of('Parent'),
  Pg: PDFName.of('Pg'),
  Resources: PDFName.of('Resources'),
  StructTreeRoot: PDFName.of('StructTreeRoot'),
  Type: PDFName.of('Type'),
};

/** What a tree has no business holding, however it is reached, unless it is on a page. */
const FOREIGN: ReadonlySet<PDFObject | undefined> = new Set(
  ['Annot', 'Catalog', 'Page', 'Pages'].map((type) => PDFName.of(type)),
);

/** Deepest nesting copied: pdf-lib's copier calls itself for every level. */
const MAX_DEPTH = 1_000;

/** Everything the pages bring into the output; a page's /Parent the copier leaves out. */
function contentOf(doc: PDFDocument): Set<PDFObject> {
  const { context } = doc;
  const seen = new Set<PDFObject>();
  const stack: (PDFObject | undefined)[] = doc
    .getPages()
    .flatMap(({ node }) => [node, node.getInheritableAttribute(N.Resources)]);
  while (stack.length > 0) {
    const value = context.lookup(stack.pop());
    if (value === undefined || seen.has(value)) continue;
    if (value instanceof PDFArray) {
      seen.add(value);
      for (const item of value.asArray()) stack.push(item);
    } else if (value instanceof PDFDict || value instanceof PDFStream) {
      seen.add(value);
      for (const [key, child] of (value instanceof PDFStream ? value.dict : value).entries()) {
        if (key === N.Parent && value instanceof PDFPageLeaf) continue;
        stack.push(child);
      }
    }
  }
  return seen;
}

/** Whether the tags of `doc` name nothing but its pages, their content and `annotations`. */
export function tagsNameOnlyPages(doc: PDFDocument, annotations: ReadonlySet<PDFObject>): boolean {
  const { context, catalog } = doc;
  if (!(context.lookup(catalog.get(N.StructTreeRoot)) instanceof PDFDict)) return false;
  const pages = new Set<PDFObject>(doc.getPages().map(({ node }) => node));
  const content = contentOf(doc);
  const seen = new Set<PDFObject>();
  // In the copier's own order, so that the depth here is the copier's.
  const sound = (reference: PDFObject, depth: number): boolean => {
    const value = context.lookup(reference);
    if (value instanceof PDFStream) return content.has(value);
    if (!(value instanceof PDFDict || value instanceof PDFArray)) return true;
    if (seen.has(value) || pages.has(value)) return true;
    if (depth > MAX_DEPTH) return false;
    seen.add(value);
    if (value instanceof PDFArray) return value.asArray().every((item) => sound(item, depth + 1));
    if (FOREIGN.has(context.lookup(value.get(N.Type)))) return annotations.has(value);
    return value.entries().every(([key, child]) => {
      const target = context.lookup(child);
      if (key === N.Pg) return target !== undefined && pages.has(target);
      if (key === N.Obj && !(target instanceof PDFStream)) {
        return target !== undefined && annotations.has(target);
      }
      return sound(child, depth + 1);
    });
  };
  return [N.StructTreeRoot, N.MarkInfo].every((key) => {
    const value = catalog.get(key);
    return value === undefined || sound(value, 0);
  });
}
