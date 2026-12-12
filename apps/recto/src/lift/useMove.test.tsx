// The one way a thing moves (PF-34, DSN-120), with the order forced: a nudge pressed before the
// page has painted the change before it, or before that change is written at all, starts from
// where the thing is and is written as a move by its offset, never as the dropped box's size.
import type { Box, PageFrame } from '@pdf-editor/app-core/viewer';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { type MoveOptions, useMove } from './useMove';

afterEach(cleanup);

const frame: PageFrame = {
  size: { width: 612, height: 792 },
  originX: 0,
  originY: 0,
  rotation: 0,
  scale: 1,
};
const page: Box = { left: 0, top: 0, width: 612, height: 792 };
/** A sheet that never paints while the test runs: a drop is held unpainted. */
const sheet = document.createElement('div');

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  width,
  height,
});
const nudged = (b: Box | null): Box => ({ ...(b as Box), left: (b as Box).left + 1 });

const before = box(120, 440, 124, 24);
/** Where a corner drag dropped the thing. */
const dropped = box(120, 440, 330.5, 63.9);
/** Where the store keeps it: a little apart, as an ink's line keeps its width when it grows. */
const stored = box(121.1, 439.2, 328.2, 61.7);

function moving(commit: MoveOptions['commit']) {
  return renderHook(
    (props: { base: Box }) =>
      useMove({
        id: 'a',
        spec: null,
        base: props.base,
        frame,
        page,
        dpr: 1,
        sheet: () => sheet,
        commit,
      }),
    { initialProps: { base: before } },
  );
}

test('written but not painted: the thing is where the store has it, and a nudge starts there', async () => {
  const commit = vi.fn<MoveOptions['commit']>(() => Promise.resolve(true));
  const { result, rerender } = moving(commit);
  act(() => result.current.drop(dropped));
  rerender({ base: stored });
  await waitFor(() => expect(result.current.shown).toEqual(stored));

  act(() => result.current.follow(nudged(result.current.shown), true));
  act(() => result.current.drop(result.current.live?.box as Box));
  expect(commit).toHaveBeenLastCalledWith(nudged(stored), stored);
});

test('a nudge pressed while the change before is written goes as an offset from where it began', () => {
  // The write before it never ends while the test runs.
  const commit = vi.fn<MoveOptions['commit']>(() => new Promise<boolean>(() => undefined));
  const { result } = moving(commit);
  act(() => result.current.drop(dropped));
  expect(result.current.shown).toEqual(dropped);

  act(() => result.current.follow(nudged(result.current.shown), true));
  act(() => result.current.drop(result.current.live?.box as Box));
  expect(commit).toHaveBeenLastCalledWith(nudged(dropped), dropped);
});
