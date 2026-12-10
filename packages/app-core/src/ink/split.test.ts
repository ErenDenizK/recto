/** Removing some paths of an Ink (experience-redesign spec §6.5, the delete case), pure. */
import type { InkAnnotation } from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import { alignedWidths, inkWithPaths, removeInkPaths, splitPlan } from './split';

const P = (x: number, y: number) => ({ x, y });

/** Three strokes; widths 1, 2, 3 pt per stroke so each path is recognisable by its widths. */
function burst(extra: Partial<InkAnnotation> = {}): InkAnnotation {
  return {
    id: 'ink-1',
    kind: 'ink',
    pageIndex: 0,
    rect: { x: 0, y: 0, width: 100, height: 100 },
    color: '#1F1F1F',
    opacity: 0.8,
    author: 'Ada',
    contents: 'a comment',
    modified: '2026-10-01T00:00:00.000Z',
    strokeWidth: 2,
    paths: [
      [P(10, 10), P(20, 10)],
      [P(30, 10), P(40, 12), P(50, 10)],
      [P(60, 10), P(70, 10)],
    ],
    widths: [
      [1, 1],
      [2, 2, 2],
      [3, 3],
    ],
    ...extra,
  };
}

describe('splitPlan', () => {
  it('sorts, dedupes and bounds the taken indices; the rest keeps its order', () => {
    expect(splitPlan(4, [2, 0, 2, 9, -1])).toEqual({ taken: [0, 2], rest: [1, 3], whole: false });
    expect(splitPlan(2, [1, 0])).toEqual({ taken: [0, 1], rest: [], whole: true });
    expect(splitPlan(2, [])).toEqual({ taken: [], rest: [0, 1], whole: false });
  });
});

describe('widths stay parallel to paths', () => {
  it('keeps each path with its own widths', () => {
    const only = inkWithPaths(burst(), [0, 2]);
    expect(only.paths).toEqual([
      [P(10, 10), P(20, 10)],
      [P(60, 10), P(70, 10)],
    ]);
    expect(only.widths).toEqual([
      [1, 1],
      [3, 3],
    ]);
    // The rect follows the paths, grown by half the widest width plus 1.
    expect(only.rect).toEqual({ x: 7.5, y: 7.5, width: 65, height: 5 });
  });

  it('drops widths that do not match the paths (written elsewhere)', () => {
    const odd = burst({ widths: [[1, 1], [2]] });
    expect(alignedWidths(odd)).toBeUndefined();
    expect(inkWithPaths(odd, [1]).widths).toBeUndefined();
    expect(
      alignedWidths(
        burst({
          widths: [
            [1, 1],
            [2, 2],
            [3, 3],
          ],
        }),
      ),
    ).toBeUndefined();
  });
});

describe('removeInkPaths', () => {
  it('deleting some paths removes them from the ink; deleting all removes the ink', () => {
    const some = removeInkPaths(burst(), [0]);
    expect(some.remove).toBe(false);
    expect(some.count).toBe(1);
    expect(some.update?.id).toBe('ink-1');
    expect(some.update?.contents).toBe('a comment');
    expect(some.update?.paths).toHaveLength(2);
    expect(some.update?.widths).toEqual([
      [2, 2, 2],
      [3, 3],
    ]);
    const all = removeInkPaths(burst(), [0, 1, 2]);
    expect(all).toEqual({ remove: true, count: 3 });
  });

  it('takes nothing for indices out of range', () => {
    expect(removeInkPaths(burst(), [7])).toEqual({ remove: false, count: 0 });
  });
});
