/**
 * Layers (optional content groups, ISO 32000-2 §8.11) of an assembled file (PF-44). A page's
 * content only names its layers; which of them are hidden stands in the catalog's
 * /OCProperties. Without it every reader shows everything, so what the opened file hid would be
 * seen in the saved one.
 *
 * The copier that copied a source's pages must be the one that copies its layers: the lists must
 * name the very group objects the copied pages name.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  type PDFObject,
  PDFObjectCopier,
  PDFPage,
  PDFRef,
} from '@cantoo/pdf-lib';

import { PDFLIB_LOAD_TICKS, PDFLIB_SAVE_TICKS } from './ticks';

const N = {
  AS: PDFName.of('AS'),
  BaseState: PDFName.of('BaseState'),
  D: PDFName.of('D'),
  Intent: PDFName.of('Intent'),
  Locked: PDFName.of('Locked'),
  OCGs: PDFName.of('OCGs'),
  OCProperties: PDFName.of('OCProperties'),
  OFF: PDFName.of('OFF'),
  ON: PDFName.of('ON'),
  Order: PDFName.of('Order'),
  RBGroups: PDFName.of('RBGroups'),
  View: PDFName.of('View'),
};

export interface LayerSource {
  readonly doc: PDFDocument;
  /** The copier the source's pages were copied with. */
  readonly copier: PDFObjectCopier;
  /** Heads the source's layers in a reader's layer list when several files are joined. */
  readonly name: string;
}

/**
 * Writes the sources' layers into `out`. A single source's /OCProperties goes over as it is.
 * With several, one default configuration is written in which each group is listed as on or off,
 * as its own file has it: a file whose groups are off unless listed (/BaseState /OFF) cannot
 * share that default with the others. Alternate configurations (/Configs) are left out then,
 * because one of them, chosen in a reader, would show the hidden groups of the other files.
 * PDFium does choose one, of /Intent /View, over the default for the groups it lists.
 */
export function carryLayers(out: PDFDocument, sources: readonly LayerSource[]): void {
  const only = sources.length === 1 ? sources[0] : undefined;
  if (only) {
    const properties = only.doc.catalog.get(N.OCProperties);
    if (properties) out.catalog.set(N.OCProperties, only.copier.copy(properties));
    return;
  }
  const all: PDFObject[] = [];
  const lists = new Map<PDFName, PDFObject[]>(
    [N.ON, N.OFF, N.AS, N.Order, N.RBGroups, N.Locked].map((key) => [key, []]),
  );
  const intents = new Set<PDFName>();
  for (const { doc, copier, name } of sources) {
    const { context } = doc;
    const items = (dict: PDFDict | undefined, key: PDFName): PDFObject[] => {
      const list = context.lookup(dict?.get(key));
      return list instanceof PDFArray ? list.asArray() : [];
    };
    const properties = context.lookup(doc.catalog.get(N.OCProperties));
    if (!(properties instanceof PDFDict)) continue;
    const d = context.lookup(properties.get(N.D));
    const config = d instanceof PDFDict ? d : undefined;
    const offByDefault = context.lookup(config?.get(N.BaseState)) === N.OFF;
    const on = new Set(items(config, N.ON));
    const off = new Set(items(config, N.OFF));
    // A group missing from /OCGs is shown by PDFium, MuPDF and Poppler, here as in its own file.
    for (const group of items(properties, N.OCGs)) {
      // Poppler stops reading the list at an entry that is not a group and shows all after it.
      if (!(group instanceof PDFRef && context.lookup(group) instanceof PDFDict)) continue;
      const copy = copier.copy(group);
      all.push(copy);
      lists.get(off.has(group) || (offByDefault && !on.has(group)) ? N.OFF : N.ON)?.push(copy);
    }
    for (const key of [N.AS, N.RBGroups, N.Locked]) {
      lists.get(key)?.push(...items(config, key).map((item) => copier.copy(item)));
    }
    const order = items(config, N.Order).map((item) => copier.copy(item));
    if (order.length > 0) {
      lists.get(N.Order)?.push(out.context.obj([PDFHexString.fromText(name), ...order]));
    }
    const intent = context.lookup(config?.get(N.Intent)) ?? N.View;
    for (const value of intent instanceof PDFArray ? intent.asArray() : [intent]) {
      if (value instanceof PDFName) intents.add(value);
    }
  }
  if (all.length === 0) return;
  const config = out.context.obj({ Intent: [...intents] });
  for (const [key, list] of lists) {
    if (list.length > 0) config.set(key, out.context.obj(list));
  }
  out.catalog.set(N.OCProperties, out.context.obj({ OCGs: all, D: config }));
}

/**
 * The pages of a file and its layers, without anything else: PDFium, which deleted other pages
 * of it, still writes what they used.
 */
export async function pagesAndLayers(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ...PDFLIB_LOAD_TICKS, updateMetadata: false });
  const out = await PDFDocument.create({ updateMetadata: false });
  const copier = PDFObjectCopier.for(doc.context, out.context);
  for (const { node } of doc.getPages()) {
    const copy = copier.copy(node);
    out.addPage(PDFPage.of(copy, out.context.register(copy), out));
  }
  carryLayers(out, [{ doc, copier, name: '' }]);
  return out.save({ ...PDFLIB_SAVE_TICKS, useObjectStreams: false });
}
