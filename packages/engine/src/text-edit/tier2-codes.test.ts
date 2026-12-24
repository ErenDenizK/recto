/**
 * Tier-2 code choice (review M3; tier2-codes.ts): one code per character, ambiguity refused,
 * and the space written as the font's code 32 when other codes also read as a space.
 */
import { describe, expect, test } from 'vitest';

import type { ObjectAnalysis } from './analysis';
import type { CodeProbe, CodeProbes } from './probe';
import { chooseTier2Codes, tier2Candidates } from './tier2-codes';

const SIMPLE = { type0: false } as ObjectAnalysis;

function probes(list: readonly CodeProbe[], same = (a: number, b: number) => a === b): CodeProbes {
  return {
    results: new Map(list.map((p) => [p.code, p])),
    sameRendering: same,
    dispose: () => undefined,
  };
}

const probe = (code: number, text: string, width: number, advance = 10): CodeProbe => ({
  code,
  text,
  mapError: false,
  advance,
  box: { x: 0, y: 0, width, height: 10 },
});

describe('chooseTier2Codes', () => {
  test('two different glyphs reading as one letter are ambiguous', () => {
    const choice = chooseTier2Codes(probes([probe(65, 'A', 7), probe(200, 'A', 9)]), SIMPLE, 'A');
    expect(choice).toEqual({ ok: false, reason: 'ambiguous-encoding', chars: ['A'] });
  });

  test('a subset whose no-break space (160) has no glyph still writes its space as 32', () => {
    // WinAnsi 160 reads as a space on the text page; in a subset without it, it draws nothing
    // and its box differs from the space glyph's (as in Word's and Inter subset exports).
    const list = [
      probe(32, ' ', 6.7, Number.NaN),
      probe(160, ' ', 0, Number.NaN),
      probe(97, 'a', 5),
    ];
    const choice = chooseTier2Codes(
      probes(list, () => false),
      SIMPLE,
      'a a',
    );
    expect(choice).toEqual({ ok: true, codes: [97, 32, 97] });
  });

  test('a code the page draws goes before another that only reads the same (TXT-30)', () => {
    const list = [probe(65, 'A', 7), probe(200, 'A', 9)];
    const used = { type0: false, used: new Set([200]) } as unknown as ObjectAnalysis;
    expect(chooseTier2Codes(probes(list), used, 'A')).toEqual({ ok: true, codes: [200] });
  });

  test('a code without an advance, or drawn as the missing-glyph box, writes nothing (TXT-30)', () => {
    const box = Array.from({ length: 9 }, (_, i) => probe(100 + i, String(i), 12, 10 + i));
    const missing = { ok: false, reason: 'missing-glyphs', chars: ['x'] };
    expect(chooseTier2Codes(probes([probe(120, 'x', 5, 0)]), SIMPLE, 'x')).toEqual(missing);
    expect(chooseTier2Codes(probes([...box, probe(120, 'x', 12, 7)]), SIMPLE, 'x')).toEqual(
      missing,
    );
    expect(chooseTier2Codes(probes([...box, probe(120, 'x', 5, 7)]), SIMPLE, 'x')).toEqual({
      ok: true,
      codes: [120],
    });
  });

  test('a Type0 code drawn as code 0 is, which stands for no glyph, writes nothing (TXT-30)', () => {
    const TYPE0 = { type0: true, identity: true, toUnicode: new Map([[91, 'x']]) };
    const list = tier2Candidates(TYPE0, 'x')?.map((code) => probe(code, code ? 'x' : '\0', 12));
    const choice = chooseTier2Codes(probes(list ?? []), TYPE0 as unknown as ObjectAnalysis, 'x');
    expect(choice).toEqual({ ok: false, reason: 'missing-glyphs', chars: ['x'] });
  });
});
