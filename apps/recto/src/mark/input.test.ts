// Who draws while a marking tool is on (DSN-115): the input rules as a state machine.
import { describe, expect, test } from 'vitest';

import { InputRules, type Press } from './input';

const mouse = (id = 1, button = 0): Press => ({
  pointerId: id,
  pointerType: 'mouse',
  button,
  buttons: 1,
});
const pen = (id = 2, extra: Partial<Press> = {}): Press => ({
  pointerId: id,
  pointerType: 'pen',
  button: 0,
  buttons: 1,
  ...extra,
});
const finger = (id: number, size = 20): Press => ({
  pointerId: id,
  pointerType: 'touch',
  button: 0,
  buttons: 1,
  width: size,
  height: size,
});

describe('a stylus and a mouse', () => {
  test('a stylus always draws, and erases with the eraser tool', () => {
    const rules = new InputRules();
    expect(rules.press(pen(), 'pen', 0)).toEqual({ role: 'draw', drop: false });
    rules.release(2, 10);
    expect(rules.press(pen(), 'highlighter', 1000)).toEqual({ role: 'draw', drop: false });
    rules.release(2, 1010);
    expect(rules.press(pen(), 'eraser', 2000)).toEqual({ role: 'erase', drop: false });
  });

  test('the eraser end and the barrel button erase with the pen on', () => {
    const rules = new InputRules();
    expect(rules.press(pen(2, { buttons: 32, button: 5 }), 'pen', 0).role).toBe('erase');
    rules.release(2, 10);
    expect(rules.press(pen(2, { buttons: 3, button: 2 }), 'pen', 1000).role).toBe('erase');
  });

  test('a mouse draws with its main button only', () => {
    const rules = new InputRules();
    expect(rules.press(mouse(1, 2), 'pen', 0).role).toBe('ignore');
    expect(rules.press(mouse(1, 0), 'pen', 0).role).toBe('draw');
    expect(rules.owns(1)).toBe(true);
    rules.release(1, 10);
    expect(rules.owns(1)).toBe(false);
  });
});

describe('fingers', () => {
  test('a finger draws until a stylus is seen, then scrolls', () => {
    const rules = new InputRules();
    expect(rules.press(finger(10), 'pen', 0).role).toBe('draw');
    rules.release(10, 10);
    // A stylus hovering anywhere counts.
    rules.see('pen');
    expect(rules.press(finger(11), 'pen', 5000).role).toBe('pan');
    rules.release(11, 5010);
    expect(rules.press(finger(12), 'eraser', 6000).role).toBe('pan');
  });

  test('a palm does nothing while the stylus is down, just after it lifts, or by its size', () => {
    const rules = new InputRules();
    expect(rules.press(pen(), 'pen', 0).role).toBe('draw');
    expect(rules.press(finger(10), 'pen', 50)).toEqual({ role: 'ignore', drop: false });
    rules.release(10, 60);
    rules.release(2, 100);
    expect(rules.press(finger(11), 'pen', 200).role).toBe('ignore');
    rules.release(11, 210);
    expect(rules.press(finger(12, 80), 'pen', 2000).role).toBe('ignore');
    rules.release(12, 2010);
    expect(rules.press(finger(13), 'pen', 3000).role).toBe('pan');
  });

  test('a second finger drops a finger’s stroke and never marks', () => {
    const rules = new InputRules();
    expect(rules.press(finger(10), 'pen', 0).role).toBe('draw');
    expect(rules.press(finger(11), 'pen', 20)).toEqual({ role: 'ignore', drop: true });
    expect(rules.owns(10)).toBe(false);
    // Lifting one of the two leaves a finger down: the next press is still beside it.
    rules.release(10, 100);
    expect(rules.press(finger(12), 'pen', 120).role).toBe('ignore');
    rules.release(11, 200);
    rules.release(12, 200);
    expect(rules.press(finger(13), 'pen', 300).role).toBe('draw');
  });

  test('a second finger ends a finger’s scroll: the pinch takes both', () => {
    const rules = new InputRules();
    rules.see('pen');
    expect(rules.press(finger(10), 'pen', 1000).role).toBe('pan');
    expect(rules.press(finger(11), 'pen', 1020)).toEqual({ role: 'ignore', drop: true });
  });

  test('a finger that landed beside the pages counts for two', () => {
    const rules = new InputRules();
    rules.touchDown(10);
    expect(rules.press(finger(11), 'pen', 0).role).toBe('ignore');
  });

  test('a touch never drops the stroke of a stylus or a mouse', () => {
    const rules = new InputRules();
    expect(rules.press(mouse(), 'pen', 0).role).toBe('draw');
    expect(rules.press(finger(10), 'pen', 10)).toEqual({ role: 'ignore', drop: false });
    expect(rules.owns(1)).toBe(true);
  });

  test('a stylus landing on a finger’s stroke takes over and drops it', () => {
    const rules = new InputRules();
    // A palm rested before the first stylus was seen, and began to draw.
    expect(rules.press(finger(10, 60), 'pen', 0).role).toBe('draw');
    expect(rules.press(pen(), 'pen', 30)).toEqual({ role: 'draw', drop: true });
    expect(rules.owns(2)).toBe(true);
    // From now on the palm does nothing.
    rules.release(10, 40);
    expect(rules.press(finger(11, 60), 'pen', 50).role).toBe('ignore');
  });
});
