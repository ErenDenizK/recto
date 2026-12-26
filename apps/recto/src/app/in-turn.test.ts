import { expect, it, vi } from 'vitest';

import { inTurn } from './in-turn';

it('puts a question once the one before it is answered, and one yes is for all like it', async () => {
  const ask = inTurn();
  const shown: { name: string; answer: (yes: boolean) => void }[] = [];
  const put = (name: string) => (answer: (yes: boolean) => void) => {
    shown.push({ name, answer });
  };
  const names = () => shown.map(({ name }) => name);
  const save = ask(put('save'), 'password');
  const close = ask(put('close'));
  const copy = ask(put('copy'), 'password');
  const third = ask(put('third'), 'password');
  await vi.waitFor(() => expect(names()).toEqual(['save']));
  shown[0]?.answer(false);
  expect(await save).toBe(false);
  await vi.waitFor(() => expect(names()).toEqual(['save', 'close']));
  shown[1]?.answer(true);
  expect(await close).toBe(true);
  await vi.waitFor(() => expect(names()).toEqual(['save', 'close', 'copy']));
  shown[2]?.answer(true);
  expect(await copy).toBe(true);
  expect(await third).toBe(true);
  expect(names()).toHaveLength(3);
});
