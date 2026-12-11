// Which links are followed while reading, and where to (DSN-113).
import {
  type PageId,
  pageId,
  sourceId,
  type VirtualDocument,
  type VirtualPage,
} from '@pdf-editor/document-model';
import type { LinkAnnotation } from '@pdf-editor/engine';
import { describe, expect, test } from 'vitest';

import { followedLinks, linkTarget, openableUrl } from './links';

const A = sourceId('a');
const B = sourceId('b');

const page = (id: string, source: typeof A, index: number): VirtualPage => ({
  id: pageId(id),
  ref: { kind: 'source', source, index },
  rotation: 0,
  overlays: [],
});

// Page 3 of A was deleted; page 2 of A comes twice.
const doc = {
  pages: [page('p0', A, 0), page('p1', A, 1), page('p2', A, 2), page('p2-copy', A, 2)],
} as unknown as VirtualDocument;

let n = 0;
const link = (fields: Partial<LinkAnnotation>, y = 700, x = 72): LinkAnnotation => ({
  id: `l${n++}`,
  kind: 'link',
  pageIndex: 0,
  rect: { x, y, width: 100, height: 14 },
  ...fields,
});

describe('openableUrl', () => {
  test('opens absolute http, https and mailto addresses only', () => {
    expect(openableUrl('https://example.org/a b')).toBe('https://example.org/a%20b');
    expect(openableUrl(' http://example.org ')).toBe('http://example.org/');
    expect(openableUrl('mailto:someone@example.org')).toBe('mailto:someone@example.org');
    for (const refused of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'file:///etc/passwd',
      'data:text/html,hi',
      'ftp://example.org',
      'www.example.org',
      '/relative',
      '',
    ]) {
      expect(openableUrl(refused), refused).toBeUndefined();
    }
  });
});

describe('linkTarget', () => {
  test('an inside link goes to the first page that shows its target, at the point it names', () => {
    expect(linkTarget(link({ targetPageIndex: 1 }), A, doc)).toEqual({
      kind: 'page',
      pageId: 'p1' as PageId,
    });
    expect(
      linkTarget(link({ targetPageIndex: 2, targetPoint: { x: 72, y: 500 } }), A, doc),
    ).toEqual({ kind: 'page', pageId: 'p2', reveal: { x: 72, y: 499, width: 1, height: 1 } });
  });

  test('a link to a deleted page, or one of another source, is not followed', () => {
    expect(linkTarget(link({ targetPageIndex: 3 }), A, doc)).toBeUndefined();
    expect(linkTarget(link({ targetPageIndex: 0 }), B, doc)).toBeUndefined();
  });

  test('a web link opens only an allowed address; a link with no target does nothing', () => {
    expect(linkTarget(link({ uri: 'https://example.org/' }), A, doc)).toEqual({
      kind: 'web',
      href: 'https://example.org/',
    });
    expect(linkTarget(link({ uri: 'javascript:alert(1)' }), A, doc)).toBeUndefined();
    expect(linkTarget(link({}), A, doc)).toBeUndefined();
  });
});

test('followed links come in reading order, without hidden or dead ones', () => {
  const second = link({ uri: 'https://example.org/2' }, 600, 300);
  const first = link({ targetPageIndex: 1 }, 700);
  const sameLineLeft = link({ uri: 'mailto:x@example.org' }, 600, 72);
  const hidden = link({ uri: 'https://example.org/h', flags: { hidden: true } }, 800);
  const dead = link({ uri: 'file:///x' }, 650);
  const followed = followedLinks([second, dead, hidden, sameLineLeft, first], A, doc);
  expect(followed.map((l) => l.id)).toEqual([first.id, sameLineLeft.id, second.id]);
});
