// The outline as a list to jump from (DSN-163).
import {
  type Destination,
  type OutlineNode,
  pageId,
  type VirtualDocument,
} from '@pdf-editor/document-model';
import { describe, expect, test } from 'vitest';

import { outlineRows, rowInView } from './outline';

const to = (id: string, view?: { top?: number; left?: number }): Destination => ({
  kind: 'page',
  page: pageId(id),
  ...(view ? { view: { fit: 'xyz', ...view } } : {}),
});
const gone: Destination = { kind: 'unresolved', reason: 'gone' };
const node = (
  title: string,
  destination?: Destination,
  children: readonly OutlineNode[] = [],
): OutlineNode => ({ title, open: true, children, ...(destination ? { destination } : {}) });
const rowsOf = (outline: readonly OutlineNode[]) =>
  outlineRows({
    pages: ['a', 'b', 'c', 'd'].map((id) => ({ id: pageId(id) })),
    outline,
  } as unknown as VirtualDocument);

describe('outlineRows', () => {
  test('lists headings with their depth, page and point', () => {
    const rows = rowsOf([
      node('Giriş\n  ve özet', to('a')),
      node('Bölüm 1', to('b', { top: 700, left: 72 }), [node('1.1', to('b', { top: 0 }))]),
      node('Site', { kind: 'uri', uri: 'https://example.org' }),
    ]);
    expect(rows).toEqual([
      { title: 'Giriş ve özet', level: 0, page: 0, target: { kind: 'page', pageId: 'a' } },
      {
        title: 'Bölüm 1',
        level: 0,
        page: 1,
        target: { kind: 'page', pageId: 'b', at: { x: 72, y: 700 } },
      },
      { title: '1.1', level: 1, page: 1, target: { kind: 'page', pageId: 'b' } },
      { title: 'Site', level: 0, target: { kind: 'web', href: 'https://example.org/' } },
    ]);
  });

  test('a heading that goes nowhere stays only over others that go somewhere', () => {
    const rows = rowsOf([
      node('Part', undefined, [node('Deleted', gone), node('Kept', to('c'))]),
      node('Empty part', gone, [node('Script', { kind: 'uri', uri: 'javascript:alert(1)' })]),
      node('Not in this document', to('z')),
    ]);
    expect(rows.map((row) => [row.title, row.level, row.page])).toEqual([
      ['Part', 0, undefined],
      ['Kept', 1, 2],
    ]);
  });
});

test('the row in view is the section the page lies in', () => {
  const rows = rowsOf([
    node('Two', to('b')),
    node('Three', to('c'), [node('3.1', to('c')), node('3.2', to('c'))]),
  ]);
  expect([0, 1, 2, 3].map((page) => rowInView(rows, page))).toEqual([-1, 0, 1, 3]);
});
