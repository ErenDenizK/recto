// What the text editor says: the core's verdicts as notes, and each note's line and choices.
import { describe, expect, test } from 'vitest';

import { getLocale, m } from '../i18n';
import { imageRefusalWords, type Note, noteOfRefusal, noteOfVerdict, noteWords } from './words';

describe('noteOfVerdict', () => {
  test('says nothing when the document font writes the text', () => {
    expect(noteOfVerdict({ kind: 'same-font', embedded: true })).toBeNull();
  });

  test('names the characters no font has', () => {
    expect(
      noteOfVerdict({ kind: 'refused', reason: 'unsupported-chars', missing: ['漢'] }),
    ).toEqual({ kind: 'refused', missing: ['漢'] });
    expect(noteOfVerdict({ kind: 'refused', reason: 'not-editable', missing: ['x'] })).toEqual({
      kind: 'refused',
      missing: [],
    });
  });

  test('says a page keeps its design rather than "cannot be edited" for a text clip (PF-29)', () => {
    expect(noteOfVerdict({ kind: 'refused', reason: 'text-clip', missing: [] })).toEqual({
      kind: 'keeps-design',
    });
    expect(noteOfRefusal('text-clip')).toEqual({ kind: 'keeps-design' });
    expect(noteOfRefusal('type3')).toEqual({ kind: 'refused', missing: [] });
    expect(noteWords({ kind: 'keeps-design' })).toEqual({
      message: m.edit_refused_design(),
      choices: [],
    });
  });

  test('names each substituted character once, with the face it is set in', () => {
    expect(
      noteOfVerdict({
        kind: 'fallback',
        family: 'Inter',
        movedOutOfForm: false,
        substitutions: [
          { char: 'ğ', family: 'Inter' },
          { char: 'ş', family: 'Inter' },
          { char: 'ğ', family: 'Inter' },
        ],
      }),
    ).toEqual({ kind: 'fallback', chars: ['ğ', 'ş'], family: 'Inter' });
  });
});

describe('noteWords', () => {
  test('names a few of many letters, so what can be pressed beside them stays in sight', () => {
    expect(noteWords({ kind: 'refused', missing: Array.from('東京都千代田区') }).message).toBe(
      'This font cannot write 東, 京, 都, 千, and 代.',
    );
  });

  test('a refusal is one line with no choice', () => {
    const words = noteWords({ kind: 'refused', missing: ['漢'] });
    expect(words.message).toBe(m.edit_refused_chars({ chars: '漢' }));
    expect(words.choices).toEqual([]);
    expect(noteWords({ kind: 'refused', missing: [] }).message).toBe(m.edit_refused());
  });

  test('a fallback lists the characters in the interface language', () => {
    const words = noteWords({ kind: 'fallback', chars: ['ğ', 'ş'], family: 'Inter' });
    const chars = new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(['ğ', 'ş']);
    expect(words.message).toBe(m.edit_fallback_chars({ chars, family: 'Inter' }));
    expect(noteWords({ kind: 'fallback', chars: [], family: 'Inter' }).message).toBe(
      m.edit_fallback({ family: 'Inter' }),
    );
  });

  test('an overflow offers tighten only when it fits, a line too wide shrink', () => {
    const offered = (note: Note) => noteWords(note).choices.map((c) => c.id);
    expect(offered({ kind: 'overflow', tighten: true })).toEqual(['tighten']);
    expect(offered({ kind: 'overflow', tighten: false })).toEqual([]);
    expect(offered({ kind: 'too-wide', shrink: true })).toEqual(['shrink']);
    expect(offered({ kind: 'too-wide', shrink: false })).toEqual([]);
  });
});

describe('imageRefusalWords', () => {
  test('says each refusal of an image change in one sentence', () => {
    const said = (
      [
        'unsupported-format',
        'too-large',
        'not-editable',
        'stale',
        'interrupted',
        'shared-form',
        'nested',
        'drawing',
      ] as const
    ).map(imageRefusalWords);
    expect(said).toEqual([
      m.edit_image_unsupported(),
      m.edit_image_too_large(),
      m.edit_image_not_editable(),
      m.edit_image_stale(),
      m.edit_image_interrupted(),
      m.edit_image_shared(),
      m.edit_image_nested(),
      m.edit_image_drawing(),
    ]);
    expect(new Set(said).size).toBe(said.length);
    for (const sentence of said) expect(sentence.match(/[.!?]/g)).toHaveLength(1);
  });
});
