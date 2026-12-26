// What is on its way while the person goes on: pages coming in as the grid is left, a file being
// made of the chosen pages; and what a drop asks of the grid.
import { whenIdle } from '@pdf-editor/app-core/annotations';
import { pageSelectionStore } from '@pdf-editor/app-core/pages';
import { type DocumentId, type PageId, workspaceStore } from '@pdf-editor/app-core/workspace';
import { afterEach, beforeAll, beforeEach, expect, test } from 'vitest';

import simpleTextUrl from '../../../../../test/fixtures/simple-text.pdf?url';
import { bootEngine } from '../../engine/boot';
import { arranging } from './index';

const model = () => workspaceStore.getState();
const active = () => model().workspace.activeDocument;
const pagesOf = (id: DocumentId): PageId[] =>
  model().workspace.documents[id]?.pages.map((page) => page.id) ?? [];
const chosen = () => [...pageSelectionStore.getState().selected];

async function open(): Promise<DocumentId> {
  const bytes = await (await fetch(simpleTextUrl)).arrayBuffer();
  await model().openFiles([new File([bytes], 'simple-text.pdf', { type: 'application/pdf' })]);
  const id = active();
  if (id === undefined) throw new Error('nothing opened');
  return id;
}

let id: DocumentId;
let pages: [PageId, PageId, PageId];
// The engine's start is the slow part on a busy machine, and no test's own time.
beforeAll(async () => {
  bootEngine();
  await open();
}, 60_000);
beforeEach(async () => {
  id = await open();
  const [one, two, three] = pagesOf(id);
  if (!one || !two || !three) throw new Error('three pages');
  pages = [one, two, three];
  arranging.start();
});
afterEach(async () => {
  window.dispatchEvent(new KeyboardEvent('keydown'));
  await arranging.leave();
});

test('left while a page is coming in, it stays away with its document', async () => {
  arranging.add();
  const coming = arranging.addBlank();
  arranging.back();
  arranging.back();
  expect(arranging.getState().depth).toBe(0);
  // Home, as the shell goes there.
  await whenIdle();
  model().focusDocument(null);
  await coming;
  expect(model().opening).toBe(0);
  expect(active()).toBeUndefined();
  expect(pagesOf(id)).toEqual(pages);
});

test('Back in the tray gives up what is coming in; asked for again it comes', async () => {
  arranging.add();
  const coming = arranging.addBlank();
  expect(arranging.getStand().adding).toBe('blank');
  arranging.back();
  expect(arranging.getStand()).toMatchObject({ kind: 'pages', adding: undefined });
  await coming;
  expect(pagesOf(id)).toEqual(pages);
  arranging.add();
  await arranging.addBlank();
  expect(pagesOf(id)).toHaveLength(4);
  expect(arranging.getStand().kind).toBe('chosen');
});

test('while a file of the chosen pages is made they stay the chosen ones, in their order', () => {
  const [one, two, three] = pages;
  arranging.toggle(one);
  arranging.handing.press();
  expect(arranging.getStand().kind).toBe('share');
  arranging.hold(two);
  arranging.toggle(three);
  arranging.drop([one], 3);
  arranging.step(1);
  arranging.turn();
  arranging.move();
  arranging.remove();
  expect(chosen()).toEqual([one]);
  expect(pagesOf(id)).toEqual(pages);
  arranging.back();
  expect(arranging.getStand().kind).toBe('chosen');
  arranging.hold(two);
  expect(chosen()).toEqual([one, two]);
});

test('a page that has another place is brought into view', () => {
  const [one, two, three] = pages;
  arranging.drop([one], 3);
  expect(pagesOf(id)).toEqual([two, three, one]);
  expect(arranging.getStand()).toMatchObject({ kind: 'pages', moved: 3, aim: { page: one } });
});

test('choosing with none chosen, the one in focus is deleted with the way back', () => {
  const [one, ...rest] = pages;
  arranging.choose();
  expect(arranging.getStand().kind).toBe('none');
  pageSelectionStore.getState().setFocused(one);
  arranging.remove();
  expect(pagesOf(id)).toEqual(rest);
  // The shell shows the offer only where the tool says so.
  expect(arranging.getState().offers).toBe(true);
});
