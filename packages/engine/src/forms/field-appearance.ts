/**
 * The picture of a filled text or choice field (PF-47).
 *
 * PDFium draws one too, in the font the file names, and leaves out what that font has no code
 * for: a Turkish name in a tax form lost its letters, or stood there empty. This one is set in
 * the bundled face with the same widths (`fonts/page-faces.ts`), so it shows every Latin, Greek
 * and Cyrillic letter, and looks the same in every reader. The box around it comes from /MK and
 * /BS, as readers draw it. /DA stays, so a later editor goes on in the file's own font.
 */
import {
  beginMarkedContent,
  beginText,
  clip,
  concatTransformationMatrix,
  drawObject,
  endMarkedContent,
  endPath,
  endText,
  fill,
  lineTo,
  moveText,
  moveTo,
  PDFArray,
  PDFDict,
  PDFDocument,
  type PDFFont,
  PDFName,
  type PDFNumber,
  PDFObjectCopier,
  type PDFOperator,
  type PDFPage,
  type PDFRef,
  PDFStream,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setDashPattern,
  setFillingRgbColor,
  setFontAndSize,
  setLineWidth,
  setStrokingRgbColor,
  showText,
  stroke,
} from '@cantoo/pdf-lib';

import { APPEARANCE_WRAPPER, rgbOf } from '../annotations/free-text-appearance';
import { turnedBack } from '../images/upright-page';
import type { FormField, FormFieldWidget } from '../types';
import { combCells, FIELD_LINE, layoutField, plain } from './field-layout';

/** The font's name in the appearance's own resources. */
const FONT = 'RectoField';

/** Behind a chosen row of a list: what Acrobat paints there. */
const CHOSEN = [0.6, 0.757, 0.855] as const;

/** The box around a field from /MK and /BS, as readers draw it: its ground and its border. */
export function boxOps(field: FormField, widget: FormFieldWidget): PDFOperator[] {
  const { width, height } = widget.rect;
  const look = widget.look;
  const ops: PDFOperator[] = [];
  if (look?.background) {
    ops.push(setFillingRgbColor(...rgbOf(look.background)), rectangle(0, 0, width, height), fill());
  }
  const line = look?.borderWidth ?? 0;
  if (!look?.border || line <= 0) return ops;
  ops.push(setStrokingRgbColor(...rgbOf(look.border)), setLineWidth(line));
  if (look.borderStyle === 'D') ops.push(setDashPattern([3], 0));
  if (look.borderStyle === 'U') {
    ops.push(moveTo(0, line / 2), lineTo(width, line / 2), stroke());
    return ops;
  }
  ops.push(rectangle(line / 2, line / 2, width - line, height - line), stroke());
  const cells = look.turn === 0 ? (combCells(field) ?? 1) : 1;
  for (let i = 1; i < cells; i++) {
    const x = (i * width) / cells;
    ops.push(moveTo(x, line), lineTo(x, height - line));
  }
  if (cells > 1) ops.push(stroke());
  return ops;
}

function fieldOps(field: FormField, widget: FormFieldWidget, font: PDFFont): PDFOperator[] {
  const { rect, look } = widget;
  const layout = layoutField(field, widget, (s) => font.widthOfTextAtSize(plain(s), 1));
  const { width, height, size } = layout;
  const edge = look?.borderWidth ?? 1;
  const ops = [
    pushGraphicsState(),
    ...boxOps(field, widget),
    popGraphicsState(),
    beginMarkedContent('Tx'),
    pushGraphicsState(),
    ...(look?.turn
      ? [concatTransformationMatrix(...turnedBack(look.turn, rect.width, rect.height))]
      : []),
    rectangle(edge, edge, Math.max(width - 2 * edge, 0), Math.max(height - 2 * edge, 0)),
    clip(),
    endPath(),
  ];
  const row = size * FIELD_LINE;
  layout.lines.forEach((line, i) => {
    if (!line.chosen) return;
    const y = height - edge - (i + 1) * row;
    ops.push(setFillingRgbColor(...CHOSEN), rectangle(edge, y, width - 2 * edge, row), fill());
  });
  ops.push(
    beginText(),
    setFillingRgbColor(...rgbOf(look?.color ?? '#000000')),
    setFontAndSize(FONT, size),
  );
  let [x, y] = [0, 0];
  for (const line of layout.lines) {
    if (line.text === '') continue;
    ops.push(moveText(line.x - x, line.y - y), showText(font.encodeText(plain(line.text))));
    [x, y] = [line.x, line.y];
  }
  ops.push(endText(), popGraphicsState(), endMarkedContent());
  return ops;
}

/** The appearance of `widget` with `field`'s value, as a form of `doc`. */
export function fieldAppearance(
  doc: PDFDocument,
  field: FormField,
  widget: FormFieldWidget,
  font: PDFFont,
) {
  const { context } = doc;
  const { width, height } = widget.rect;
  const form = context.formXObject(fieldOps(field, widget, font), {
    BBox: [0, 0, width, height],
    Resources: { Font: { [FONT]: font.ref } },
  });
  return context.register(form);
}

/**
 * The same appearance on a page of the widget's size, for `EPDFAnnot_SetAppearanceFromPage`
 * (see `APPEARANCE_WRAPPER`): what the open document shows until it is saved.
 */
export async function fieldAppearancePdf(
  field: FormField,
  widget: FormFieldWidget,
  fontBytes: Uint8Array,
  fontkit: unknown,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(fontkit as Parameters<PDFDocument['registerFontkit']>[0]);
  const font = await doc.embedFont(fontBytes, { subset: true });
  const page = doc.addPage([Math.max(widget.rect.width, 1), Math.max(widget.rect.height, 1)]);
  return wrapped(doc, page, fieldAppearance(doc, field, widget, font));
}

function wrapped(doc: PDFDocument, page: PDFPage, form: PDFRef): Promise<Uint8Array> {
  page.node.setXObject(PDFName.of(APPEARANCE_WRAPPER), form);
  page.pushOperators(pushGraphicsState(), drawObject(APPEARANCE_WRAPPER), popGraphicsState());
  return doc.save();
}

/**
 * A picture PDFium gave out as a page, as a page it takes back. The page it gives draws the
 * file's own form, turned out of the page where its /Matrix turns it: that form is taken, on a
 * page as large as it lies.
 */
export async function pictureAgain(bytes: Uint8Array): Promise<Uint8Array> {
  const given = await PDFDocument.load(bytes, { updateMetadata: false });
  const [own] =
    given.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict).values() ?? [];
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ref = own && PDFObjectCopier.for(given.context, doc.context).copy(own);
  const { dict } = doc.context.lookup(ref, PDFStream);
  const numbers = (key: string): readonly number[] =>
    dict
      .lookupMaybe(PDFName.of(key), PDFArray)
      ?.asArray()
      .map((n) => (n as PDFNumber).asNumber()) ?? [];
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = numbers('BBox');
  const [a = 1, b = 0, c = 0, d = 1] = numbers('Matrix');
  const across = [a * x0, a * x1].flatMap((x) => [x + c * y0, x + c * y1]);
  const up = [b * x0, b * x1].flatMap((y) => [y + d * y0, y + d * y1]);
  const [left, bottom] = [Math.min(...across), Math.min(...up)];
  dict.set(PDFName.of('Matrix'), doc.context.obj([a, b, c, d, -left, -bottom]));
  const page = doc.addPage([Math.max(...across) - left, Math.max(...up) - bottom]);
  return wrapped(doc, page, ref as PDFRef);
}
