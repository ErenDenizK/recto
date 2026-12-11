// What is laid over the pages: the edit mode's layer and find's marks at once, each taken away
// on its own (DSN-109, DSN-111).
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { PageOverlayHost, type PageOverlayProps, setPageOverlay } from './overlay';

afterEach(cleanup);

const page = {
  sourceId: undefined,
  index: 0,
  pageIndex: 3,
  box: { left: 0, top: 0, width: 100, height: 140 },
  dpr: 1,
} as unknown as PageOverlayProps;

test('several overlays lie over a page in the order they came, and each goes on its own', () => {
  render(<PageOverlayHost {...page} />);
  const removes: (() => void)[] = [];
  act(() => {
    removes.push(
      setPageOverlay((p) => <i data-testid="layer">text {p.pageIndex}</i>),
      setPageOverlay((p) => <i data-testid="layer">marks {p.pageIndex}</i>),
    );
  });
  const removeText = () => removes[0]?.();
  const removeMarks = () => removes[1]?.();
  expect(screen.getAllByTestId('layer').map((el) => el.textContent)).toEqual(['text 3', 'marks 3']);
  act(() => removeText());
  expect(screen.getAllByTestId('layer').map((el) => el.textContent)).toEqual(['marks 3']);
  // Taking one away twice leaves the others.
  act(() => removeText());
  expect(screen.getAllByTestId('layer')).toHaveLength(1);
  act(() => removeMarks());
  expect(screen.queryAllByTestId('layer')).toHaveLength(0);
});
