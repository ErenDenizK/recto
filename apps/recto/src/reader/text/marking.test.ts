// Marking a selection (DSN-164): one that fails lets it go all the same and is said, and the line
// of a long one is ended by no other.
import type { MarkTextOptions, PageTarget } from '@pdf-editor/app-core/annotations';
import type { VirtualPage } from '@pdf-editor/app-core/workspace';
import { afterEach, expect, test, vi } from 'vitest';

import { onTextFailed } from './failed';
import { markingProgress, markSelection } from './marking';

/** Set: what marks instead of the core. */
let marks: ((options: MarkTextOptions) => Promise<readonly PageTarget[]>) | undefined;
vi.mock(import('@pdf-editor/app-core/annotations'), async (load) => {
  const core = await load();
  return {
    ...core,
    markText: (kind, selected, color, options) =>
      marks ? marks(options ?? {}) : core.markText(kind, selected, color, options),
  };
});

afterEach(() => {
  marks = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const range = [
  { page: 0, offset: 0 },
  { page: 0, offset: 4 },
] as const;

test('a mark that fails lets the selection go and is said once', async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const heard = vi.fn();
  const letGo = vi.fn();
  const stop = onTextFailed(heard);
  // A page of a source the engine does not have.
  const page = {
    id: 'page',
    ref: { kind: 'source', source: 'gone', index: 0 },
    rotation: 0,
  } as unknown as VirtualPage;
  await markSelection('highlight', {
    selection: { range, hold: () => letGo },
    pages: [page],
  });
  stop();
  expect(letGo).toHaveBeenCalledOnce();
  expect(heard.mock.calls).toEqual([['mark']]);
  expect(warned).toHaveBeenCalled();
});

test('a marking cancelled at its page leaves the line of the next one alone', async () => {
  vi.useFakeTimers();
  const jobs: { options: MarkTextOptions; end: () => void }[] = [];
  marks = (options) => new Promise((done) => jobs.push({ options, end: () => done([]) }));
  const mark = () =>
    markSelection('highlight', {
      selection: { range, hold: () => () => undefined },
      pages: [],
    });
  const first = mark();
  vi.advanceTimersByTime(1000);
  jobs[0]?.options.onPage?.(3, 700);
  expect(markingProgress.getState()).toEqual({ phase: 'preparing', done: 3, total: 700 });
  markingProgress.cancel();
  await vi.waitFor(() => expect(markingProgress.getState().phase).toBe('idle'));

  const second = mark();
  vi.advanceTimersByTime(1000);
  jobs[1]?.options.onPage?.(1, 20);
  const line = { phase: 'preparing', done: 1, total: 20 };
  expect(markingProgress.getState()).toEqual(line);
  jobs[0]?.options.onPage?.(4, 700);
  jobs[0]?.end();
  await first;
  expect(markingProgress.getState()).toEqual(line);

  markingProgress.cancel();
  jobs[1]?.end();
  await second;
  await vi.waitFor(() => expect(markingProgress.getState().phase).toBe('idle'));
});
