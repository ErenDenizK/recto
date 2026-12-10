// The copy pulse (motion-2026-10 viewer.md §5): boxes over the copied lines that fade and go.
import { afterEach, describe, expect, it } from 'vitest';

import { COPY_PULSE, pulseSelection } from './copy-pulse';

describe('pulseSelection', () => {
  let host: HTMLElement | null = null;
  afterEach(() => {
    host?.remove();
    host = null;
    document.documentElement.removeAttribute('data-motion');
    window.getSelection()?.removeAllRanges();
  });

  /** A page with one line of text, selected. */
  const selectedPage = () => {
    host = document.createElement('div');
    host.dataset.pageId = 'p1';
    host.style.cssText = 'position: relative; width: 300px; height: 400px';
    document.body.append(host);
    const line = document.createElement('span');
    line.textContent = 'Copied words';
    line.style.cssText = 'position: absolute; left: 10px; top: 10px';
    host.append(line);
    const range = document.createRange();
    range.selectNodeContents(line);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return { sheet: host, selection };
  };

  it('pulses the copied lines in their page, within 150 ms under reduced motion', () => {
    document.documentElement.dataset.motion = 'reduced';
    const { sheet, selection } = selectedPage();
    expect(pulseSelection(selection)).toBeGreaterThan(0);
    const pulse = sheet.querySelector<HTMLElement>('[data-copy-pulse]');
    const animation = pulse?.getAnimations()[0];
    expect(Number(animation?.effect?.getComputedTiming().duration)).toBeLessThanOrEqual(150);
  });

  it("takes the app's classes and timing (old tokens by default) and goes at its end", async () => {
    const { sheet, selection } = selectedPage();
    pulseSelection(selection);
    const plain = sheet.querySelector<HTMLElement>('[data-copy-pulse]');
    const timing = plain?.getAnimations()[0]?.effect?.getComputedTiming();
    expect(timing?.duration).toBe(COPY_PULSE.riseMs + COPY_PULSE.fadeMs);
    plain?.remove();
    pulseSelection(selection, { layerClass: 'wash', lineClass: 'line', riseMs: 20, fadeMs: 40 });
    const pulse = sheet.querySelector<HTMLElement>('[data-copy-pulse]');
    expect(pulse?.className).toBe('wash');
    expect(pulse?.firstElementChild?.className).toBe('line');
    const animation = pulse?.getAnimations()[0];
    expect(animation?.effect?.getComputedTiming().duration).toBe(60);
    // The pulse removes its boxes on its `finish` event, which runs before this listener.
    await new Promise((resolve) => animation?.addEventListener('finish', resolve));
    expect(sheet.querySelector('[data-copy-pulse]')).toBeNull();
  });
});
