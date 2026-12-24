/**
 * PF-44: a saved file shows what the opened file showed. A layer (optional content group) that was
 * off is off in the output, whatever happened to the pages and whichever files were joined; and a
 * document saved with all of its pages in order keeps its accessibility tags, without anything the
 * edits took out.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  type PDFObject,
  type PDFRef,
  PDFStream,
  PDFString,
} from '@cantoo/pdf-lib';
import {
  addSource,
  createSequentialIdGenerator,
  createWorkspace,
  type EngineEdit,
  type SourceId,
} from '@pdf-editor/document-model';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { planExport } from '../src/export-plan';
import { PdfiumAdapter } from '../src/pdfium/pdfium-adapter';
import { PdfLibAssembler } from '../src/pdflib/pdflib-assembler';
import type { AssemblyInput } from '../src/types';
import { makePdf, sid, toBuffer, vdoc, vpage, wasmUrl } from './helpers';

const name = PDFName.of;
const assembler = new PdfLibAssembler();
let adapter: PdfiumAdapter;

beforeAll(() => {
  adapter = new PdfiumAdapter({ wasmUrl, inspector: assembler });
});
afterAll(async () => {
  await adapter.destroy();
});

/** Assembles pages given as `[source, page]`. */
async function assemble(
  sources: Readonly<Record<string, ArrayBuffer>>,
  pages: readonly (readonly [string, number])[],
  extra: Partial<AssemblyInput['document']> = {},
) {
  return assembler.assemble({
    document: {
      ...vdoc(
        pages.map(([source, index]) => vpage({ kind: 'source', source: sid(source), index })),
      ),
      ...extra,
    },
    sources: new Map(Object.entries(sources).map(([id, bytes]) => [sid(id), bytes.slice(0)])),
    blobs: new Map(),
  });
}

// --- Layers -----------------------------------------------------------------

const OFF_BAND = { x: 20, y: 100, width: 100, height: 40 };
const ON_BAND = { x: 20, y: 200, width: 100, height: 40 };

type LayerForm = 'off-listed' | 'off-by-default' | 'no-configuration';

/**
 * Pages with a black band on a layer that is off and one on a layer that is on; `form` is how the
 * file says so. Without a configuration both bands are seen.
 */
function layered(pageCount: number, form: LayerForm): Promise<ArrayBuffer> {
  const specs = Array.from({ length: pageCount }, () => ({ size: [200, 300] as [number, number] }));
  return makePdf(specs, (doc) => {
    const ctx = doc.context;
    const group = (title: string) =>
      ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of(title) }));
    const off = group('Internal prices');
    const on = group('Public');
    for (const page of doc.getPages()) {
      page.node.set(name('Resources'), ctx.obj({ Properties: { Off: off, On: on } }));
      const band = (layer: string, r: typeof OFF_BAND) =>
        `/OC /${layer} BDC 0 g ${r.x} ${r.y} ${r.width} ${r.height} re f EMC`;
      const content = ctx.flateStream(`${band('Off', OFF_BAND)}\n${band('On', ON_BAND)}`);
      page.node.set(name('Contents'), ctx.register(content));
    }
    if (form === 'no-configuration') return;
    const D =
      form === 'off-listed'
        ? { OFF: [off], Order: [off, on] }
        : { BaseState: 'OFF', ON: [on], Order: [on] };
    doc.catalog.set(name('OCProperties'), ctx.obj({ OCGs: [off, on], D }));
  });
}

/** What PDFium shows on each page: the bands whose middle is dark. */
async function bandsShown(bytes: ArrayBuffer): Promise<string[]> {
  const id = sid('layers-out');
  const opened = await adapter.open(id, bytes.slice(0));
  try {
    const pages: string[] = [];
    for (let i = 0; i < opened.pageCount; i++) {
      const { bitmap, width, height } = await adapter.renderPage(id, i, { scale: 1 });
      const ctx = new OffscreenCanvas(width, height).getContext('2d');
      if (!ctx) throw new Error('No canvas');
      ctx.drawImage(bitmap, 0, 0);
      const dark = (r: typeof OFF_BAND) =>
        (ctx.getImageData(r.x + r.width / 2, height - r.y - r.height / 2, 1, 1).data[0] ?? 0) < 128;
      pages.push([dark(OFF_BAND) ? 'off' : '', dark(ON_BAND) ? 'on' : ''].join('+'));
    }
    return pages;
  } finally {
    await adapter.close(id);
  }
}

/** The names of the groups the default configuration lists under `key`. */
async function groupsIn(bytes: ArrayBuffer, key: 'ON' | 'OFF'): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const properties = doc.catalog.lookup(name('OCProperties'), PDFDict);
  const list = properties.lookup(name('D'), PDFDict).lookupMaybe(name(key), PDFArray);
  return (list?.asArray() ?? []).map((ref) =>
    doc.context.lookup(ref, PDFDict).lookup(name('Name'), PDFString).decodeText(),
  );
}

describe('layers', () => {
  test('a hidden layer stays hidden after a mark is drawn and the file saved', async () => {
    const id = sid('marked');
    await adapter.open(id, await layered(1, 'off-listed'));
    await adapter.createAnnotation(id, {
      kind: 'ink',
      pageIndex: 0,
      rect: { x: 0, y: 0, width: 0, height: 0 },
      paths: [
        [
          { x: 150, y: 20 },
          { x: 180, y: 60 },
        ],
      ],
      strokeWidth: 2,
      color: '#1E88E5',
    });
    const saved = await adapter.save(id);
    await adapter.close(id);
    const { bytes } = await assemble({ a: saved }, [['a', 0]]);
    expect(await bandsShown(bytes)).toEqual(['+on']);
  });

  test.each([
    ['reordered', [2, 0, 1]],
    ['deleted', [0, 2]],
    ['duplicated', [0, 1, 1, 2]],
  ])('and after pages were %s', async (_what, order) => {
    for (const form of ['off-listed', 'off-by-default'] as const) {
      const a = await layered(3, form);
      const { bytes } = await assemble(
        { a },
        order.map((index) => ['a', index] as const),
      );
      expect(await bandsShown(bytes)).toEqual(order.map(() => '+on'));
    }
  });

  test('files with layers of their own, joined, each keep what they hid and what they showed', async () => {
    const { bytes } = await assemble(
      {
        a: await layered(2, 'off-listed'),
        b: await layered(1, 'off-by-default'),
        c: await layered(1, 'no-configuration'),
        d: await makePdf([{ size: [200, 300] }]),
      },
      [
        ['b', 0],
        ['a', 0],
        ['c', 0],
        ['a', 1],
        ['d', 0],
      ],
    );
    expect(await bandsShown(bytes)).toEqual(['+on', '+on', 'off+on', '+on', '+']);
    // Said group by group: a reader's rule for groups that are not listed cannot show one.
    expect(await groupsIn(bytes, 'OFF')).toEqual(['Internal prices', 'Internal prices']);
    expect(await groupsIn(bytes, 'ON')).toEqual(['Public', 'Public']);
  });

  test('entries that are not groups are left out of a joined list', async () => {
    // Poppler stops at one and would show the hidden layers of the files after it.
    const source = await PDFDocument.load(await layered(1, 'off-listed'));
    const list = source.catalog
      .lookup(name('OCProperties'), PDFDict)
      .lookup(name('OCGs'), PDFArray);
    for (const junk of [PDFNull, PDFNumber.of(7), source.context.nextRef()]) list.insert(0, junk);
    const { bytes } = await assemble(
      { a: toBuffer(await source.save()), b: await layered(1, 'off-listed') },
      [
        ['a', 0],
        ['b', 0],
      ],
    );
    const out = await PDFDocument.load(bytes, { updateMetadata: false });
    const groups = out.catalog
      .lookup(name('OCProperties'), PDFDict)
      .lookup(name('OCGs'), PDFArray)
      .asArray();
    expect(groups.map((group) => out.context.lookup(group) instanceof PDFDict)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(await bandsShown(bytes)).toEqual(['+on', '+on']);
  });

  test('a file without layers gets none', async () => {
    const { bytes } = await assemble({ a: await makePdf([{ size: [200, 300] }]) }, [['a', 0]]);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(doc.catalog.has(name('OCProperties'))).toBe(false);
  });
});

// --- Tags -------------------------------------------------------------------

/**
 * Two tagged pages. Each has a paragraph whose element carries /ActualText; page 1 also a note and
 * a picture with their elements, and a link to page 2 whose action has a structure destination.
 */
function tagged(): Promise<ArrayBuffer> {
  return makePdf([{ size: [200, 300] }, { size: [200, 300] }], (doc) => {
    const ctx = doc.context;
    const [one, two] = doc.getPages();
    if (!one || !two) throw new Error('No pages');
    const root = ctx.nextRef();
    const top = ctx.nextRef();
    const element = (S: string, Pg: PDFRef, K: PDFObject, more = {}) =>
      ctx.register(ctx.obj({ Type: 'StructElem', S, P: top, Pg, K, ...more }));
    const objr = (Obj: PDFRef) => ctx.obj({ Type: 'OBJR', Obj });
    const image = ctx.register(
      ctx.flateStream(new Uint8Array([200, 0, 0]), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 1,
        Height: 1,
        ColorSpace: 'DeviceRGB',
        BitsPerComponent: 8,
        StructParent: 4,
      }),
    );
    const note = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [150, 250, 170, 270],
        Contents: PDFString.of('deleted words'),
        NM: PDFString.of('note-1'),
        StructParent: 2,
      }),
    );
    const spoken = (text: string) => ({ ActualText: PDFHexString.fromText(text) });
    const paragraphs = [
      element('P', one.ref, PDFNumber.of(0), spoken('spoken one')),
      element('P', two.ref, PDFNumber.of(0), spoken('spoken two')),
    ];
    const link = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [20, 20, 60, 40],
        A: { S: 'GoTo', D: [two.ref, 'Fit'], SD: [paragraphs[1], 'Fit'] },
        StructParent: 3,
      }),
    );
    const about = [
      element('Annot', one.ref, objr(note), { Alt: PDFString.of('a note') }),
      element('Link', one.ref, objr(link)),
      element('Figure', one.ref, objr(image), { Alt: PDFString.of('a picture') }),
    ];
    for (const [i, page] of [one, two].entries()) {
      page.node.set(name('StructParents'), PDFNumber.of(i));
      page.node.set(name('Resources'), ctx.obj(i === 0 ? { XObject: { Im: image } } : {}));
      const content = '/P <</MCID 0>> BDC 20 200 40 10 re f EMC';
      const picture = ' q 20 0 0 20 100 100 cm /Im Do Q';
      page.node.set(
        name('Contents'),
        ctx.register(ctx.flateStream(i === 0 ? content + picture : content)),
      );
    }
    one.node.set(name('Annots'), ctx.obj([note, link]));
    ctx.assign(
      top,
      ctx.obj({ Type: 'StructElem', S: 'Document', P: root, K: [...paragraphs, ...about] }),
    );
    const Nums = [0, [paragraphs[0]], 1, [paragraphs[1]], 2, about[0], 3, about[1], 4, about[2]];
    ctx.assign(
      root,
      ctx.obj({
        Type: 'StructTreeRoot',
        K: top,
        ParentTree: { Nums: Nums as PDFObject[] },
        ParentTreeNextKey: 5,
      }),
    );
    doc.catalog.set(name('StructTreeRoot'), root);
    doc.catalog.set(name('MarkInfo'), ctx.obj({ Marked: true }));
    doc.setLanguage('tr-TR');
  });
}

interface Tag {
  readonly type: string;
  /** Output page the element is on (-1: none of them). */
  readonly page: number;
  readonly actualText?: string;
  readonly alt?: string;
}

/** The elements under the /Document element, in order. */
function tagsOf(doc: PDFDocument): Tag[] {
  const pages = doc.getPages().map((page) => page.ref);
  const root = doc.catalog.lookup(name('StructTreeRoot'), PDFDict);
  const kids = doc.context.lookup(root.lookup(name('K'), PDFDict).get(name('K')));
  return (kids as PDFArray).asArray().map((ref) => {
    const element = doc.context.lookup(ref, PDFDict);
    const text = (key: string) =>
      element.lookupMaybe(name(key), PDFString, PDFHexString)?.decodeText();
    const actualText = text('ActualText');
    const alt = text('Alt');
    return {
      type: element.lookup(name('S'), PDFName).decodeText(),
      page: pages.indexOf(element.get(name('Pg')) as PDFRef),
      ...(actualText === undefined ? {} : { actualText }),
      ...(alt === undefined ? {} : { alt }),
    };
  });
}

/** Every string and stream dictionary of the file, to look for words that should be gone. */
function wordsOf(doc: PDFDocument): string {
  return doc.context
    .enumerateIndirectObjects()
    .map(([, object]) => String(object instanceof PDFStream ? object.dict : object))
    .join('\n');
}

const countPages = (doc: PDFDocument) =>
  doc.context
    .enumerateIndirectObjects()
    .filter(([, o]) => o instanceof PDFDict && o.get(name('Type')) === name('Page')).length;

const BOTH: readonly (readonly [string, number])[] = [
  ['a', 0],
  ['a', 1],
];

const TAGS: readonly Tag[] = [
  { type: 'P', page: 0, actualText: 'spoken one' },
  { type: 'P', page: 1, actualText: 'spoken two' },
  { type: 'Annot', page: 0, alt: 'a note' },
  { type: 'Link', page: 0 },
  { type: 'Figure', page: 0, alt: 'a picture' },
];

describe('accessibility tags', () => {
  test('go along whole when the pages are the file’s own, in order', async () => {
    const { bytes, report } = await assemble({ a: await tagged() }, BOTH);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(report.structureTreeRemoved).toBe(false);
    expect(tagsOf(doc)).toEqual(TAGS);
    expect(doc.catalog.lookup(name('MarkInfo'), PDFDict).get(name('Marked'))?.toString()).toBe(
      'true',
    );
    expect(doc.catalog.lookup(name('Lang'))?.toString()).toContain('tr-TR');
    // The tree names the output's own pages and annotations, not second copies of them.
    expect(countPages(doc)).toBe(2);
    expect(doc.getPages().map((p) => p.node.get(name('StructParents'))?.toString())).toEqual([
      '0',
      '1',
    ]);
    const onPage = doc.getPage(0).node.lookup(name('Annots'), PDFArray).asArray();
    const keyed = onPage.map((ref) =>
      doc.context.lookup(ref, PDFDict).get(name('StructParent'))?.toString(),
    );
    expect(keyed).toEqual(['2', '3']);
    const named = doc.context.enumerateIndirectObjects().flatMap(([, o]) => {
      const kid = o instanceof PDFDict ? doc.context.lookup(o.get(name('K'))) : undefined;
      return kid instanceof PDFDict && kid.get(name('Type')) === name('OBJR')
        ? [kid.get(name('Obj')) as PDFRef]
        : [];
    });
    expect(named.slice(0, 2)).toEqual(onPage);
  });

  test('lose what was deleted: a comment does not stay in the file through its tag', async () => {
    const id = sid('tagged-edit');
    await adapter.open(id, await tagged());
    const note = (await adapter.listAnnotations(id, 0)).find((a) => a.kind === 'text');
    if (!note) throw new Error('No note');
    expect(note.contents).toBe('deleted words');
    await adapter.deleteAnnotation(id, 0, note.id);
    const saved = await adapter.save(id);
    await adapter.close(id);
    const { bytes } = await assemble({ a: saved }, BOTH);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(wordsOf(doc)).not.toContain('deleted words');
    expect(tagsOf(doc)).toEqual(TAGS.filter((tag) => tag.type !== 'Annot'));
  });

  test('lose a picture the page no longer draws, with its description', async () => {
    const source = await PDFDocument.load(await tagged());
    const page = source.getPage(0);
    page.node.set(name('Resources'), source.context.obj({}));
    const { bytes } = await assemble({ a: toBuffer(await source.save()) }, BOTH);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(tagsOf(doc)).toEqual(TAGS.filter((tag) => tag.type !== 'Figure'));
    expect(wordsOf(doc)).not.toContain('/Image');
  });

  test('lose the spoken words of a page whose text was edited', async () => {
    const S = sid('a');
    const opened = await adapter.open(S, await tagged());
    await adapter.close(S);
    const { workspace, documentId } = addSource(
      createWorkspace(),
      { ...opened, name: 'Tagged.pdf', byteLength: 1 },
      createSequentialIdGenerator(),
      { sourceId: S },
    );
    const edit: EngineEdit = {
      id: 'e1',
      source: S,
      pageIndex: 1,
      kind: 'text.editParagraph',
      payload: {},
    };
    const { document } = planExport({ ...workspace, engineEdits: [edit] }, documentId);
    const { bytes } = await assembler.assemble({
      document,
      sources: new Map<SourceId, ArrayBuffer>([[S, await tagged()]]),
      blobs: new Map(),
    });
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(tagsOf(doc)).toEqual(
      TAGS.map((tag) => (tag.page === 1 ? { type: tag.type, page: 1 } : tag)),
    );
  });

  test.each([
    ['reordered', [1, 0]],
    ['deleted', [0]],
    ['duplicated', [0, 1, 1]],
  ])('are taken out when pages were %s, with everything they name', async (_what, order) => {
    const { bytes, report } = await assemble(
      { a: await tagged() },
      order.map((index) => ['a', index] as const),
    );
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(report.structureTreeRemoved).toBe(true);
    expect(doc.catalog.has(name('StructTreeRoot'))).toBe(false);
    expect(doc.catalog.has(name('MarkInfo'))).toBe(false);
    expect(countPages(doc)).toBe(order.length);
    expect(wordsOf(doc)).not.toMatch(/StructElem|StructParents/);
  });

  test('are taken out when the tree is damaged', async () => {
    const source = await PDFDocument.load(await tagged());
    const root = source.catalog.lookup(name('StructTreeRoot'), PDFDict);
    // The document element under itself.
    const top = root.get(name('K')) as PDFRef;
    source.context.lookup(top, PDFDict).lookup(name('K'), PDFArray).push(top);
    const { bytes, report } = await assemble({ a: toBuffer(await source.save()) }, BOTH);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(report.structureTreeRemoved).toBe(true);
    expect(doc.catalog.has(name('StructTreeRoot'))).toBe(false);
  });
});
