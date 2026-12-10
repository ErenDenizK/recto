// A jump's landing is rendered as it starts: the target exact, its neighbours as previews.
import type { Rotation, SourceId } from '@pdf-editor/document-model';
import { describe, expect, it } from 'vitest';

import {
  type PrefetchEngine,
  type PrefetchPage,
  type PrefetchRender,
  prefetchLanding,
} from './jump-prefetch';

/** An engine whose scales are plain arithmetic, recording what it is asked to render. */
function fakeEngine(cached: ReadonlySet<string> = new Set()) {
  const asked: PrefetchRender[] = [];
  const engine: PrefetchEngine = {
    peek: (sourceId, index, _rotation: Rotation, bucket) =>
      cached.has(`${sourceId}:${index}@${bucket}`),
    renderPage: (request) => asked.push(request),
    pagePriority: 3,
    sheetSize: (widthPt, _heightPt, cssScale, dpr) => ({ width: (widthPt * cssScale * dpr) / dpr }),
    exactScale: (cssWidth, widthPt, dpr) => (cssWidth * dpr) / widthPt,
    chooseScale: (scale) => scale,
    chooseBucket: (scale) => Math.round(scale * 4) / 4,
  };
  return { engine, asked };
}

const page = (index: number): PrefetchPage => ({
  sourceId: 's' as SourceId,
  index,
  rotation: 0,
  widthPt: 600,
  heightPt: 800,
});

describe('prefetchLanding', () => {
  it('asks for the target at its exact scale, its neighbours at a quarter, page first', () => {
    const { engine, asked } = fakeEngine();
    expect(prefetchLanding(engine, page(5), [page(4), page(6)], 1.5, 2)).toBe(3);
    expect(asked.map((r) => [r.index, r.bucket, r.priority])).toEqual([
      [5, 3, 3],
      [4, 0.75, 3],
      [6, 0.75, 3],
    ]);
  });

  it('skips what is cached, and a newer jump aborts what an older one still waits for', () => {
    const { engine, asked } = fakeEngine(new Set(['s:5@3']));
    expect(prefetchLanding(engine, page(5), [page(6)], 1.5, 2)).toBe(1);
    const older = asked[0]?.signal;
    expect(older?.aborted).toBe(false);
    prefetchLanding(engine, undefined, [page(9)], 1.5, 2);
    expect(older?.aborted).toBe(true);
    expect(asked.at(-1)?.signal.aborted).toBe(false);
  });
});
