import { pageFaceUrl } from '@pdf-editor/engine/forms';
import { afterEach, expect, it, vi } from 'vitest';

import { loadFace, loadTextBoxFace } from './face';

afterEach(() => vi.restoreAllMocks());

/** Safari's canvas has no `fontKerning`: what is set there does nothing. */
const withoutFontKerning = () =>
  vi.spyOn(CanvasRenderingContext2D.prototype, 'fontKerning', 'set').mockReturnValue(undefined);

it('measures without kerning where the canvas cannot turn it off', async () => {
  withoutFontKerning();
  for (const measure of [
    await loadTextBoxFace(),
    await loadFace('Test Arimo', pageFaceUrl('Arimo-Regular')),
    await loadFace('Test Tinos', pageFaceUrl('Tinos-Regular')),
  ]) {
    // Three pairs that every one of these faces draws closer when it kerns.
    const alone = Array.from('AVAToY').reduce((sum, letter) => sum + measure(letter), 0);
    expect(measure('AVAToY')).toBeCloseTo(alone, 3);
  }
});
