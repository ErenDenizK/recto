// The pages grid's key map and scroll rule (DSN-108), the page Escape goes back to (DSN-125),
// and the undo guard its controls share.
import { workspaceStore } from '@pdf-editor/app-core/workspace';
import { expect, test } from 'vitest';

import { canUndo } from './actions';
import { gridAction, returnPage, scrollToShow } from './input';

const key = (k: string, mods: { shift?: boolean; mod?: boolean; alt?: boolean } = {}) =>
  gridAction({ key: k, shift: false, mod: false, alt: false, ...mods });

test('arrows, Home and End move the focus; Shift grows the selection, Ctrl leaves it', () => {
  expect(key('ArrowRight')).toEqual({ kind: 'focus', key: 'ArrowRight', how: 'move' });
  expect(key('End', { shift: true })).toEqual({ kind: 'focus', key: 'End', how: 'extend' });
  expect(key('Home', { mod: true })).toEqual({ kind: 'focus', key: 'Home', how: 'keep' });
  expect(key('End', { mod: true, shift: true })).toBeUndefined();
});

test('Alt and an arrow move the pages: one place across, one row up or down', () => {
  expect(key('ArrowLeft', { alt: true })).toEqual({ kind: 'move', by: 'one', forward: false });
  expect(key('ArrowDown', { alt: true })).toEqual({ kind: 'move', by: 'row', forward: true });
  expect(key('ArrowUp', { alt: true, mod: true })).toBeUndefined();
});

test('the commands keep to their keys and leave the rest alone', () => {
  expect(key('a', { mod: true })?.kind).toBe('all');
  expect(key('D', { mod: true })?.kind).toBe('duplicate');
  expect(key('z', { mod: true })?.kind).toBe('undo');
  expect(key('Z', { mod: true, shift: true })?.kind).toBe('redo');
  expect(key('y', { mod: true })?.kind).toBe('redo');
  expect(key(' ')?.kind).toBe('toggle');
  expect(key('Enter')?.kind).toBe('open');
  expect(key('Delete')?.kind).toBe('delete');
  expect(key('Backspace')?.kind).toBe('delete');
  expect(key('r')?.kind).toBe('rotate');
  expect(key('Escape')?.kind).toBe('escape');
  // Ctrl+R reloads, Shift+R and Alt+R are someone else's; plain letters do nothing.
  expect(key('r', { mod: true })).toBeUndefined();
  expect(key('R', { shift: true })).toBeUndefined();
  expect(key('r', { alt: true })).toBeUndefined();
  expect(key('x')).toBeUndefined();
});

test('a row already clear of the pieces keeps the scroll; one under them scrolls the least', () => {
  // Viewport 800 tall, 100 covered at each end: rows from 100 to 700 of the view show.
  expect(scrollToShow(300, 500, 0, 800, 100)).toBe(0);
  expect(scrollToShow(50, 250, 0, 800, 100)).toBe(0);
  expect(scrollToShow(1000, 1200, 0, 800, 100)).toBe(500);
  expect(scrollToShow(400, 600, 500, 800, 100)).toBe(300);
});

test('undo stops before the step that opened the last document', () => {
  const history = workspaceStore.getState().history;
  const empty = history.present;
  const open = { ...empty, workspace: { ...empty.workspace, documentOrder: ['d1'] } };
  expect(canUndo({ ...history, past: [] })).toBe(false);
  expect(canUndo({ ...history, past: [empty] })).toBe(false);
  expect(canUndo({ ...history, past: [empty, open] as typeof history.past })).toBe(true);
});

test('Escape goes back to the page it came from, wherever it now stands', () => {
  expect(returnPage('c', ['a', 'b', 'c', 'd'], ['d', 'c', 'a', 'b'])).toBe('c');
});

test('a deleted page sends Escape to its nearest neighbour still here, the next one first', () => {
  const was = ['a', 'b', 'c', 'd', 'e'];
  expect(returnPage('c', was, ['a', 'b', 'd', 'e'])).toBe('d');
  expect(returnPage('c', was, ['a', 'b', 'e'])).toBe('b');
  expect(returnPage('e', was, ['a', 'b'])).toBe('b');
  expect(returnPage('c', was, ['x'])).toBeUndefined();
});
