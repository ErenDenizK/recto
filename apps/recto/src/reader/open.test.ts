// What a file that did not open is called: skipped, not a PDF, or damaged.
import { expect, test } from 'vitest';

import { failureOf, hasPdfHeader } from './open';

const bytes = (text: string) => new TextEncoder().encode(text);

test('a PDF header is found at the start or after up to 1024 bytes of junk', () => {
  expect(hasPdfHeader(bytes('%PDF-1.7\n'))).toBe(true);
  expect(hasPdfHeader(bytes(`${'x'.repeat(1024)}%PDF-1.4`))).toBe(true);
  expect(hasPdfHeader(bytes(`${'x'.repeat(1025)}%PDF-1.4`))).toBe(false);
  expect(hasPdfHeader(bytes('Hello, world'))).toBe(false);
  expect(hasPdfHeader(new Uint8Array())).toBe(false);
});

test('a damaged PDF, a file that is not one, and a skipped password', async () => {
  const damaged = new File([bytes('%PDF-1.7\n1 0 obj garbage')], 'report.pdf');
  const text = new File([bytes('Just some notes')], 'notes.pdf');
  const corrupt = { code: 'corrupt', message: 'bad' } as const;
  expect(await failureOf(damaged, corrupt)).toEqual({ kind: 'broken', name: 'report.pdf' });
  expect(await failureOf(text, corrupt)).toEqual({ kind: 'not-pdf', name: 'notes.pdf' });
  expect(
    await failureOf(damaged, { code: 'password-cancelled', message: 'skipped' }),
  ).toBeUndefined();
  // Any other failure of a file with a header is a damaged file.
  expect(await failureOf(damaged, { code: 'unsupported', message: 'x' })).toEqual({
    kind: 'broken',
    name: 'report.pdf',
  });
});

test('a file without a page is named for that, not as a damaged one (DSN-157)', async () => {
  const empty = new File([bytes('%PDF-1.7\n')], 'empty.pdf');
  expect(await failureOf(empty, { code: 'no-pages', message: 'none' })).toEqual({
    kind: 'empty',
    name: 'empty.pdf',
  });
});

test("the engine's own failure is ours, not the file's, and keeps the file to try again", async () => {
  const good = new File([bytes('%PDF-1.7\n')], 'report.pdf');
  const notes = new File([bytes('Just some notes')], 'notes.pdf');
  const internal = { code: 'internal', message: 'the worker did not start' } as const;
  expect(await failureOf(good, internal)).toEqual({ kind: 'engine', file: good });
  expect(await failureOf(notes, internal)).toEqual({ kind: 'engine', file: notes });
});
