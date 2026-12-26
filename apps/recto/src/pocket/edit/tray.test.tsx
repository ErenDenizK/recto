// The phone's shell with tools in it (DSN-174). The entries are the fakes', so the tray is proven
// without a tool of the app and without one made for a test in any build; the shell, its bar, its
// Back and the document are the real ones.
import '../../main.css';

import { resetWorkspace, workspaceStore } from '@pdf-editor/app-core/workspace';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import simpleTextUrl from '../../../../../test/fixtures/simple-text.pdf?url';
import { bootEngine } from '../../engine/boot';
import { openFiles } from '../../reader/open';
import { Pocket } from '../Pocket';
import { fake, tools } from './fake-tools';

vi.mock('../text/entry', () => ({ text: undefined }));
vi.mock('../marks/entry', async () => (await import('./fake-tools')).marks);
vi.mock('../pages/entry', async () => (await import('./fake-tools')).grid);

/** The bar's form now, by its name; the copy of one that is leaving is not it. */
const form = () => document.querySelector<HTMLElement>('[data-form]:not([inert])');
const bar = (name: string) => waitFor(() => expect(form()?.dataset.form).toBe(name));
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
/** What was asked for before now has come and was answered. */
const settled = () => act(() => new Promise((done) => setTimeout(done, 0)));
const reader = () => document.querySelector<HTMLElement>('[data-pocket-read]');

beforeAll(async () => {
  bootEngine();
  await page.viewport(390, 844);
});
beforeEach(async () => {
  resetWorkspace();
  fake.reset();
  render(<Pocket />);
  await bar('home');
  const bytes = await (await fetch(simpleTextUrl)).blob();
  await act(() => openFiles([new File([bytes], 'letter.pdf', { type: 'application/pdf' })]));
  await bar('reading');
});
afterEach(cleanup);

test('Edit opens the tools there are, Sign last, and the one taken takes the bar', async () => {
  expect(screen.queryByRole('button', { name: 'Sign' })).toBeNull();
  press('Edit');
  await bar('edit');
  const choices = [...(form()?.querySelectorAll('button') ?? [])];
  expect(choices.map(({ textContent }) => textContent)).toEqual(['draw', 'highlight', 'Sign']);
  // One row of three, each large enough for a thumb.
  expect(new Set(choices.map((el) => el.offsetTop)).size).toBe(1);
  for (const el of choices) expect(el.offsetHeight).toBeGreaterThanOrEqual(72);
  expect(reader()?.inert).toBe(true);
  expect(fake.loads).toEqual([]);

  press('draw');
  await bar('draw');
  expect(reader()?.inert).toBe(false);
  press('End draw');
  // Not the tray it was taken from.
  await bar('reading');
});

test('one tool is on as often as it is chosen, one time after the other', async () => {
  for (let time = 0; time < 3; time += 1) {
    press('Edit');
    await bar('edit');
    press('draw');
    await bar('draw');
    await settled();
    expect(form()?.dataset.form).toBe('draw');
    press('End draw');
    await bar('reading');
  }
});

test('a tool that comes after its tray was closed does not come on', async () => {
  let come: () => void = () => undefined;
  fake.slow = new Promise((done) => (come = done));
  press('Edit');
  await bar('edit');
  press('draw');
  fireEvent.keyDown(window, { key: 'Escape' });
  await bar('reading');
  press('Edit');
  await bar('edit');
  press('Sign');
  await bar('pad');
  come();
  await settled();
  expect(form()?.dataset.form).toBe('pad');
  expect(tools.draw.getState().depth).toBe(0);
});

test('nor does Sign, over the tool chosen after it', async () => {
  press('Edit');
  await bar('edit');
  press('Sign');
  fireEvent.keyDown(window, { key: 'Escape' });
  await bar('reading');
  press('Edit');
  await bar('edit');
  press('draw');
  await bar('draw');
  await act(() => import('../sign'));
  await settled();
  expect(form()?.dataset.form).toBe('draw');
});

test('a double tap on Edit opens the tray and chooses nothing', async () => {
  const time = vi.spyOn(Event.prototype, 'timeStamp', 'get').mockReturnValue(1000);
  let [x, y] = [0, 0];
  const down = (event: PointerEvent) => ([x, y] = [event.clientX, event.clientY]);
  window.addEventListener('pointerdown', down, { capture: true, once: true });
  // Pressed by the browser itself: only its own clicks fall on what lies there by then.
  await userEvent.click(button('Edit'));
  await bar('edit');
  // In a row of three the middle one arrives under the finger.
  const there = button('highlight');
  await waitFor(() => expect(document.elementFromPoint(x, y)?.closest('button')).toBe(there));
  const tap = () => {
    const { left, top } = there.getBoundingClientRect();
    return userEvent.click(there, { position: { x: x - left, y: y - top } });
  };
  time.mockReturnValue(1300);
  await tap();
  await settled();
  expect(there.dataset.taken).toBeUndefined();
  expect(form()?.dataset.form).toBe('edit');
  // Once the tray was read it is a choice.
  time.mockReturnValue(2000);
  await tap();
  await bar('highlight');
  time.mockRestore();
});

test('one movement: pressed, slid and lifted', async () => {
  const at = (el: Element) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return { clientX: left + width / 2, clientY: top + height / 2, pointerId: 7, isPrimary: true };
  };
  const down = async () => {
    const edit = button('Edit');
    const from = at(edit);
    fireEvent.pointerDown(edit, from);
    await bar('edit');
    return from;
  };
  const chosen = async (name: string) => {
    const choice = button(name);
    // It has come to rest in the bar.
    await waitFor(() =>
      expect(
        document.elementFromPoint(at(choice).clientX, at(choice).clientY)?.closest('button'),
      ).toBe(choice),
    );
    return choice;
  };

  // A tap: the tray stays, though a choice lies where the finger lifts.
  fireEvent.pointerUp(window, await down());
  await chosen('draw');
  expect(form()?.dataset.form).toBe('edit');
  fireEvent.keyDown(window, { key: 'Escape' });
  await bar('reading');

  // An untidy tap: lifted before the tray can be read, though it went far enough to be a slide.
  const from = await down();
  const near = { ...from, clientY: from.clientY - 20 };
  fireEvent.pointerMove(window, near);
  fireEvent.pointerUp(window, near);
  await settled();
  expect(form()?.dataset.form).toBe('edit');
  fireEvent.keyDown(window, { key: 'Escape' });
  await bar('reading');

  // Lifted beside the choices, after one was under it.
  await down();
  fireEvent.pointerMove(window, at(await chosen('highlight')));
  await waitFor(() => expect(button('highlight').dataset.under).toBe(''));
  fireEvent.pointerMove(window, { clientX: 100, clientY: 200, pointerId: 7 });
  fireEvent.pointerUp(window, { clientX: 100, clientY: 200, pointerId: 7 });
  await bar('reading');

  await down();
  const draw = await chosen('draw');
  const other = at(await chosen('highlight'));
  fireEvent.pointerMove(window, other);
  await waitFor(() => expect(button('highlight').dataset.under).toBe(''));
  fireEvent.pointerMove(window, at(draw));
  expect(button('highlight').dataset.under).toBeUndefined();
  fireEvent.pointerUp(window, at(draw));
  await bar('draw');
  expect(fake.loads).toEqual(['draw']);
});

test('a tap outside, Escape and Back each close the tray and nothing else', async () => {
  const ways = [
    () => fireEvent.click(document.elementFromPoint(195, 200) ?? document.body),
    () => fireEvent.keyDown(window, { key: 'Escape' }),
    () => history.back(),
  ];
  for (const close of ways) {
    press('Edit');
    await bar('edit');
    await waitFor(() => expect(history.state).toEqual({ 'recto2:depth': 2 }));
    close();
    await bar('reading');
    await waitFor(() => expect(history.state).toEqual({ 'recto2:depth': 1 }));
    expect(reader()).not.toBeNull();
  }
});

test('Back closes what is open inside a tool, the tool, and then the document', async () => {
  press('Edit');
  await bar('edit');
  press('highlight');
  await bar('highlight');
  act(() => tools.highlight.set({ depth: 2 }));
  const depth = (n: number) => waitFor(() => expect(history.state).toEqual({ 'recto2:depth': n }));
  await depth(3);
  history.back();
  await waitFor(() => expect(tools.highlight.getState().depth).toBe(1));
  history.back();
  await bar('reading');
  await depth(1);
  history.back();
  await bar('home');
});

test('the document stays while its tool cannot end', async () => {
  press('Edit');
  await bar('edit');
  press('draw');
  await bar('draw');
  tools.draw.ends = false;
  await waitFor(() => expect(history.state).toEqual({ 'recto2:depth': 2 }));
  history.go(-2);
  await waitFor(() => expect(history.state).toEqual({ 'recto2:depth': 0 }));
  await act(async () => Promise.resolve());
  expect(form()?.dataset.form).toBe('draw');
  expect(document.querySelector('[data-pocket]')).toHaveProperty('dataset.pocket', 'reading');
});

test('the pages open from under the ruler, over the reader', async () => {
  press('Page 1 of 3, go to a page');
  await bar('ruler');
  expect(form()?.getAttribute('role')).toBe('toolbar');
  expect(form()?.offsetHeight).toBe(112);
  // The page beside it can be pressed.
  expect(reader()?.inert).toBe(false);
  press('All pages');
  await bar('pages');
  expect(screen.getByTestId('grid')).toBeTruthy();
  expect(reader()?.inert).toBe(true);
  press('End pages');
  await bar('reading');
  expect(screen.queryByTestId('grid')).toBeNull();
  expect(reader()?.inert).toBe(false);
});

test('Undo stands in the bar while this reading has a step to take back', async () => {
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  const first = () => {
    const { documents, activeDocument } = workspaceStore.getState().workspace;
    const page = activeDocument && documents[activeDocument]?.pages[0];
    if (!page) throw new Error('no page');
    return page;
  };
  const was = first();
  act(() => void workspaceStore.getState().rotatePages([was.id], 90));
  expect(first().rotation).not.toBe(was.rotation);
  press('Undo');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
  expect(first().rotation).toBe(was.rotation);
});
