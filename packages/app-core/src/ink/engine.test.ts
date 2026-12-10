/// <reference types="vite/client" />
/**
 * The ink core on the real engine (PDFium in its worker, through the engine bridge): a pen
 * stroke run through `InkStroke` and committed with `inkAnnotation` is created on a fixture
 * page and read back with its path and widths; a Highlighter stroke along the page's text,
 * snapped with the engine's own glyph boxes, is created as a Highlight.
 */
import PdfiumWorker from '@pdf-editor/engine/pdfium.worker?worker';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import simpleTextUrl from '../../../../test/fixtures/simple-text.pdf?url';
// The engine package's own wasm: app-core does not depend on `@embedpdf/pdfium` itself.
import wasmUrl from '../../../engine/node_modules/@embedpdf/pdfium/dist/pdfium.wasm?url';
import { configureEngine, getEngineService } from '../engine';
import type { PageFrame } from '../engine/page-geometry';
import { inkAnnotation, userToCss } from './commit';
import { highlighterAnnotation, highlighterPath, snapHighlighter } from './highlighter';
import { createPenSession } from './ink-input';
import { InkStroke } from './stroke';

const service = () => getEngineService();
let source: Awaited<ReturnType<typeof open>>;

async function open() {
  const bytes = await (await fetch(simpleTextUrl)).arrayBuffer();
  const file = new File([bytes], 'simple-text.pdf', { type: 'application/pdf' });
  const opened = await service().open(file);
  if (!opened.ok) throw new Error(`open failed: ${opened.error.code}`);
  return opened.value;
}

beforeAll(async () => {
  configureEngine({
    pdfiumWorker: () => new PdfiumWorker({ name: 'ink test pdfium' }),
    pdfiumWasmUrl: wasmUrl,
  });
  source = await open();
});

afterAll(async () => {
  await service().close(source.id);
  await service().destroy();
});

/** Page 1 at 100 % zoom: 4/3 CSS px per point. */
function frameOf(): PageFrame {
  const page = source.document.pages[0];
  if (!page) throw new Error('no page');
  return { size: page.size, originX: 0, originY: 0, rotation: 0, scale: 4 / 3 };
}

describe('ink on the engine', () => {
  it('a pen stroke is created on the page and read back with its path and widths', async () => {
    const frame = frameOf();
    const session = createPenSession();
    const press = { x: 120, y: 300, pressure: 0.3, time: 0 };
    const stroke = new InkStroke(
      { ...press, pointerId: 1, pointerType: 'pen', shiftKey: false },
      {
        context: { width: 1.5, color: '#1760EE', opacity: 1, scale: frame.scale },
        layerWidth: frame.size.width * frame.scale,
        session,
        now: () => 0,
      },
    );
    for (let i = 1; i <= 30; i++) {
      stroke.move(
        [{ x: 120 + i * 6, y: 300 + Math.sin(i / 4) * 12, pressure: 0.3 + i / 50, time: i * 8 }],
        { shiftKey: false },
      );
    }
    const { stroke: input } = stroke.release(
      { x: 300, y: 300 + Math.sin(30 / 4) * 12, pressure: 0, time: 248 },
      { shiftKey: false },
    );
    const style = { color: '#1760EE', opacity: 1, strokeWidth: 1.5 };
    const draft = inkAnnotation(input, frame, 0, style);
    if (draft?.kind !== 'ink') throw new Error('no ink draft');

    const editor = await service().editor();
    const created = await editor.createAnnotation(source.id, draft);
    const listed = await editor.listAnnotations(source.id, 0);
    const ink = listed.find((a) => a.id === created.id);
    if (ink?.kind !== 'ink') throw new Error('the ink was not read back');
    expect(ink.color?.toUpperCase()).toBe('#1760EE');
    expect(ink.strokeWidth).toBeCloseTo(1.5, 2);
    expect(ink.paths).toHaveLength(1);
    const [path] = ink.paths;
    const [sent] = draft.paths;
    expect(path).toHaveLength(sent?.length ?? -1);
    path?.forEach((p, i) => {
      expect(p.x).toBeCloseTo(sent?.[i]?.x ?? Number.NaN, 1);
      expect(p.y).toBeCloseTo(sent?.[i]?.y ?? Number.NaN, 1);
    });
    // Variable width (ADR-0018): stored to two decimals, parallel to the path.
    const widths = ink.widths?.[0] ?? [];
    expect(widths).toHaveLength(path?.length ?? -1);
    widths.forEach((w, i) => expect(w).toBeCloseTo(draft.widths?.[0]?.[i] ?? Number.NaN, 1));
    expect(Math.max(...widths)).toBeGreaterThan(Math.min(...widths));
  });

  it('a Highlighter stroke along a line of text becomes a Highlight', async () => {
    const frame = frameOf();
    const text = await service().getPageText(source.id, 0);
    if (!text.ok) throw new Error(`text failed: ${text.error.code}`);
    const line = text.value.find((run) => run.text.includes('PAGE 1'));
    if (!line) throw new Error('no line of text');
    // Along the line's centre, from its first glyph to its last, in CSS px.
    const y = line.rect.y + line.rect.height / 2;
    const points = Array.from({ length: 16 }, (_, i) =>
      userToCss(frame, { x: line.rect.x + 1 + ((line.rect.width - 2) * i) / 15, y }),
    );
    // The line is set at 24 pt (glyphs 28 pt tall): the widest Highlighter covers half of them.
    const width = 18;
    const path = highlighterPath(
      {
        points,
        widths: points.map(() => width),
        pointerType: 'mouse',
        widthSource: 'constant',
        straight: false,
      },
      frame,
      width,
    );
    const outcome = snapHighlighter(text.value, path, width);
    expect(outcome.kind).toBe('highlight');
    const draft = highlighterAnnotation(outcome, path, 0, {
      color: '#FFEA00',
      opacity: 1,
      strokeWidth: width,
    });

    const editor = await service().editor();
    const created = await editor.createAnnotation(source.id, draft);
    const listed = await editor.listAnnotations(source.id, 0);
    const highlight = listed.find((a) => a.id === created.id);
    expect(highlight?.kind).toBe('highlight');
    if (highlight?.kind !== 'highlight') return;
    expect(highlight.quads).toHaveLength(1);
    expect(highlight.quads[0]?.x).toBeCloseTo(line.rect.x, 0);
  });
});
