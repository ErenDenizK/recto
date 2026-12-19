/**
 * A hit's rectangle keeps to its own line (DSN-127), on the real PDFium worker and the sample's
 * cover: "FENER YANDI" is set 6.75 pt under "18:52", 8 pt apart, and PDFium's loose glyph boxes
 * (the font's ascent to descent, here rounded out to whole points) are 10 pt tall, so a hit drawn
 * on them covered half of the line above.
 */
/// <reference types="vite/client" />
import type { Rect, SourceId } from '@pdf-editor/document-model';
import { afterAll, beforeAll, expect, it } from 'vitest';

import sampleUrl from '../../../../apps/recto/public/sample/recto-sample-tr.pdf?url';
import { getEngineService } from '../engine';
import { unionRect } from '../engine/clipped-repaint';
import { bootTestEngine } from '../workspace/test-engine';
import { type PageRun, pageMatches } from './match';

const ANY = { matchCase: false, wholeWord: false };

let sample: SourceId;
let cover: readonly PageRun[];

beforeAll(async () => {
  bootTestEngine();
  const bytes = await (await fetch(sampleUrl)).arrayBuffer();
  const opened = await getEngineService().open(new File([bytes], 'sample.pdf'));
  if (!opened.ok) throw new Error(opened.error.message);
  sample = opened.value.id;
  const text = await getEngineService().getPageText(sample, 0);
  if (!text.ok) throw new Error(text.error.message);
  cover = text.value;
}, 60_000);

afterAll(() => getEngineService().close(sample));

/** The one hit of `query` on the cover, in one row. */
function only(query: string): Rect {
  const hits = pageMatches(cover, query, ANY);
  expect(hits, query).toHaveLength(1);
  const rects = hits[0] ?? [];
  expect(rects, query).toHaveLength(1);
  return rects[0] as Rect;
}

it('a hit on a tightly set line does not reach the line above it', () => {
  const fener = only('fener yandı');
  const time = only('18:52');
  // The two lines' hits share no height: each ends where the other line's glyph boxes begin.
  const line = (text: string) => cover.find((run) => run.text === text)?.rect as Rect;
  expect(fener.y + fener.height).toBe(line('18:52').y);
  expect(time.y).toBe(line('FENER YANDI').y + line('FENER YANDI').height);
  // Below and across, the hit keeps its glyphs' boxes.
  expect(fener.y).toBe(line('FENER YANDI').y);
  expect(fener.x).toBe(line('FENER YANDI').x);
  expect(fener.width).toBe(line('FENER YANDI').width);
});

it('a hit with no line in its reach keeps its glyphs’ boxes', () => {
  const hit = only('kurgusal veriler');
  const line = cover.find((run) => run.text.startsWith('Recto örnek belge'));
  const glyphs = line?.glyphs ?? [];
  const from = line?.text.indexOf('kurgusal') ?? -1;
  const box = glyphs
    .slice(from, from + 'kurgusal veriler'.length)
    .map((g) => g.rect)
    .reduce(unionRect);
  expect(hit).toEqual(box);
});
