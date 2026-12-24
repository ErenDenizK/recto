// A text that cannot be marked (DSN-164): the selection is let go all the same, and it is said.
import type { VirtualPage } from '@pdf-editor/app-core/workspace';
import { afterEach, expect, test, vi } from 'vitest';

import { markSelection, onMarkFailed } from './marking';

afterEach(() => vi.restoreAllMocks());

test('a mark that fails lets the selection go and is said once', async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const heard = vi.fn();
  const letGo = vi.fn();
  const stop = onMarkFailed(heard);
  // A page of a source the engine does not have.
  const page = {
    id: 'page',
    ref: { kind: 'source', source: 'gone', index: 0 },
    rotation: 0,
  } as unknown as VirtualPage;
  await markSelection('highlight', {
    selection: {
      range: [
        { page: 0, offset: 0 },
        { page: 0, offset: 4 },
      ],
      hold: () => letGo,
    },
    pages: [page],
  });
  stop();
  expect(letGo).toHaveBeenCalledOnce();
  expect(heard).toHaveBeenCalledOnce();
  expect(warned).toHaveBeenCalled();
});
