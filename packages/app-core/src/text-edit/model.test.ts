/**
 * The run editor's pure logic (spec §2.2, §2.5): editability → verdict, the fit choice, the
 * edited range, blockers, caret placement and the applied edit's outcome. Moved from the old
 * app's model.test.ts; its assertions on the badge and history wording assert the codes the
 * words were chosen from.
 */
import type {
  LocatedRun,
  TextEditability,
  TextEditResult,
  TextFitOption,
  TextRunAnalysis,
} from '@pdf-editor/engine';
import { describe, expect, it } from 'vitest';

import {
  blockerOfRun,
  caretOffset,
  editRange,
  estimateEditability,
  familyOfFace,
  fitOverflow,
  fitStateOf,
  focusReturnRun,
  fontFacts,
  glyphIndexAt,
  glyphSelection,
  outcomeOf,
  resolveFit,
  runAtPoint,
  singleLine,
  verdictOf,
  wordAt,
} from './model';

const LINE = 'The quick brown fox jumps';

/** A located run of `text` with one glyph per character, 10 pt apart on y = 100. */
function run(text = LINE, patch: Partial<LocatedRun> = {}): LocatedRun {
  return {
    source: 's1' as LocatedRun['source'],
    pageIndex: 0,
    objectPath: [0],
    charStart: 0,
    charCount: text.length,
    text,
    lineBox: { x: 10, y: 98, width: text.length * 10, height: 12 },
    glyphs: Array.from(text, (c, i) => ({
      text: c,
      rect: { x: 10 + i * 10, y: 98, width: 9, height: 12 },
      charIndex: i,
      origin: { x: 10 + i * 10, y: 100 },
    })) as unknown as LocatedRun['glyphs'],
    fontSize: 12,
    matrix: [1, 0, 0, 1, 10, 100],
    direction: { x: 1, y: 0 },
    font: {
      baseName: 'Helvetica',
      embedded: false,
      kind: 'standard14',
      flags: 32,
      bold: false,
      italic: false,
      monospace: false,
      serif: false,
    },
    renderMode: 0,
    inForm: false,
    vertical: false,
    ...patch,
  };
}

function option(width: number, available: number): TextFitOption {
  const fits = width <= available;
  const shrink = fits ? 1 : available / width;
  return { width, shrink, fits, canShrink: shrink >= 0.75 };
}

function check(patch: Partial<TextEditability> = {}): TextEditability {
  return {
    tier2: { ok: true },
    tier1: { ok: true, substitute: 'Inter-Regular', family: 'Inter' },
    tier: 2,
    honesty: 'same-font',
    fit: { available: 30, boundedByGlyph: true, replaced: 20, tier2: option(20, 30) },
    ...patch,
  };
}

/** A report for a run that cannot be edited (no `tier`). */
function blocked(
  tier2: TextEditability['tier2'],
  tier1: TextEditability['tier1'],
): TextEditability {
  const { tier: _tier, ...rest } = check();
  return { ...rest, honesty: 'not-editable', tier2, tier1 };
}

describe('editability → verdict', () => {
  it('maps every honesty state to its verdict', () => {
    expect(verdictOf(check())).toEqual({ kind: 'same-font', embedded: true });
    expect(verdictOf(check({ honesty: 'same-font-not-embedded' }))).toEqual({
      kind: 'same-font',
      embedded: false,
    });
    const substituted = verdictOf(
      check({
        tier: 1,
        honesty: 'font-substituted',
        tier2: { ok: false, reason: 'missing-glyphs', missing: ['Q'] },
      }),
    );
    expect(substituted).toEqual({
      kind: 'fallback',
      family: 'Inter',
      movedOutOfForm: false,
      fellBack: { reason: 'missing-glyphs', missing: ['Q'] },
    });
    const form = verdictOf(
      check({
        tier: 1,
        honesty: 'moved-out-of-form',
        tier2: { ok: false, reason: 'in-form', missing: [] },
      }),
    );
    // Always tier 1 in a form: that is not a fallback.
    expect(form).toEqual({ kind: 'fallback', family: 'Inter', movedOutOfForm: true });
  });

  it('says why a run is not editable', () => {
    const type3 = verdictOf(
      blocked({ ok: false, reason: 'blocked', missing: [] }, { ok: false, reason: 'type3' }),
    );
    expect(type3).toEqual({ kind: 'refused', reason: 'type3', missing: [] });
    const unsupported = verdictOf(
      blocked(
        { ok: false, reason: 'outside-winansi', missing: ['中'] },
        { ok: false, reason: 'unsupported-chars', missing: ['中'] },
      ),
    );
    expect(unsupported).toEqual({ kind: 'refused', reason: 'unsupported-chars', missing: ['中'] });
  });

  it('reports the tier-2 refusal reason when tier 1 is used', () => {
    const readback = verdictOf(
      check({
        tier: 1,
        honesty: 'font-substituted',
        tier2: { ok: false, reason: 'readback', missing: ['ÿ'] },
      }),
    );
    expect(readback).toMatchObject({ fellBack: { reason: 'readback', missing: ['ÿ'] } });
    const notEmbedded = verdictOf(
      check({
        tier: 1,
        honesty: 'font-substituted',
        tier2: { ok: false, reason: 'not-embedded', missing: [] },
      }),
    );
    // The font line already says "not embedded": the verdict does not repeat it.
    expect(notEmbedded).not.toHaveProperty('fellBack');
  });

  it('describes the font and the substitute family', () => {
    expect(fontFacts({ baseName: 'Helvetica', embedded: false })).toEqual({
      name: 'Helvetica',
      baseName: 'Helvetica',
      embedded: false,
    });
    expect(fontFacts({ baseName: 'FXTAAA+Inter-Regular', embedded: true })).toMatchObject({
      name: 'Inter Regular',
      embedded: true,
    });
    expect(fontFacts({ baseName: 'TimesNewRomanPSMT', embedded: false }).name).toBe(
      'Times New Roman',
    );
    expect(familyOfFace('Inter-Regular')).toBe('Inter');
    expect(familyOfFace('JetBrainsMono-Regular')).toBe('JetBrains Mono');
    expect(familyOfFace('NotoSerif-Bold')).toBe('Noto Serif');
    expect(familyOfFace(undefined)).toBe('?');
  });
});

describe('fit choice', () => {
  it('keeps the size when the text fits, whatever was chosen', () => {
    const state = fitStateOf(check());
    expect(state).toEqual({ available: 30, needed: 20, fits: true, shrink: 1, canShrink: true });
    expect(resolveFit(state, null)).toBe('keep');
    expect(resolveFit(state, 'overflow')).toBe('keep');
  });

  it('asks for a choice when it does not fit; shrink only above the 75% floor', () => {
    const wide = fitStateOf(check({ fit: { ...check().fit, tier2: option(36, 30) } }));
    expect(wide).toMatchObject({ fits: false, canShrink: true });
    expect(wide?.shrink).toBeCloseTo(30 / 36);
    expect(resolveFit(wide, null)).toBeNull();
    expect(resolveFit(wide, 'shrink')).toBe('shrink');
    expect(resolveFit(wide, 'overflow')).toBe('overflow');
    const wider = fitStateOf(check({ fit: { ...check().fit, tier2: option(60, 30) } }));
    expect(wider).toMatchObject({ fits: false, canShrink: false, shrink: 0.5 });
    // A shrink chosen earlier no longer applies once the text needs more than the floor.
    expect(resolveFit(wider, 'shrink')).toBeNull();
    expect(resolveFit(wider, 'overflow')).toBe('overflow');
  });

  it('says how much too wide the text is', () => {
    const wide = fitStateOf(check({ fit: { ...check().fit, tier2: option(36, 30) } }));
    expect(wide && fitOverflow(wide)).toBeCloseTo(0.2);
    const barely = fitStateOf(check({ fit: { ...check().fit, tier2: option(30.03, 30) } }));
    // Never "0% too wide": a text that does not fit is at least 1% over.
    expect(barely && fitOverflow(barely)).toBe(0.01);
  });

  it('measures the tier the edit will use, and nothing when not editable', () => {
    const tier1 = check({
      tier: 1,
      honesty: 'font-substituted',
      tier2: { ok: false, reason: 'missing-glyphs', missing: ['Q'] },
      fit: { available: 30, boundedByGlyph: true, replaced: 20, tier1: option(33, 30) },
    });
    expect(fitStateOf(tier1)).toMatchObject({ needed: 33, fits: false });
    expect(
      fitStateOf(
        blocked({ ok: false, reason: 'blocked', missing: [] }, { ok: false, reason: 'vertical' }),
      ),
    ).toBeUndefined();
    expect(resolveFit(undefined, 'overflow')).toBeNull();
  });
});

describe('edited range', () => {
  it('is undefined when nothing changed', () => {
    expect(editRange(run(), LINE)).toBeUndefined();
  });

  it('writes typed text composed (NFC): a decomposed ğ becomes the one letter (TXT-18)', () => {
    const decomposed = `The quick brown dog${String.fromCharCode(0x306)}an jumps`;
    expect(editRange(run(), decomposed)).toEqual({
      start: 16,
      end: 19,
      replacement: 'doğan',
    });
  });

  it('replaces whole words around the change', () => {
    expect(editRange(run(), 'The quick brown cat jumps')).toEqual({
      start: 16,
      end: 19,
      replacement: 'cat',
    });
    // One letter changed: the word is replaced (a substitute never starts mid-word).
    expect(editRange(run(), 'The quick brown Fox jumps')).toEqual({
      start: 16,
      end: 19,
      replacement: 'Fox',
    });
    expect(editRange(run(), 'The quick brown foxes jumps')).toEqual({
      start: 16,
      end: 19,
      replacement: 'foxes',
    });
    expect(editRange(run(), 'The quick fox jumps')).toEqual({
      start: 10,
      end: 19,
      replacement: 'fox',
    });
    expect(editRange(run(), 'A quick brown fox jumps')).toEqual({
      start: 0,
      end: 3,
      replacement: 'A',
    });
  });

  it('stays on glyph boundaries (ligatures)', () => {
    const lig = run('office work');
    const glyphs = [...lig.glyphs];
    // "ffi" is one glyph.
    const merged = { ...glyphs[1]!, text: 'ffi' } as LocatedRun['glyphs'][number];
    const ligated = { ...lig, glyphs: [glyphs[0]!, merged, ...glyphs.slice(4)] };
    expect(editRange(ligated, 'offices work')).toEqual({
      start: 0,
      end: 6,
      replacement: 'offices',
    });
  });

  it('keeps edits on one line', () => {
    expect(singleLine('a\nb\r\nc\td')).toBe('a b c d');
  });
});

describe('runs', () => {
  it('tells editable runs from blocked ones', () => {
    expect(blockerOfRun(run())).toBeUndefined();
    expect(blockerOfRun(run(LINE, { objectPath: [3, 1] }))).toBeUndefined();
    expect(blockerOfRun(run(LINE, { font: { ...run().font, kind: 'type3' } }))).toBe('type3');
    expect(blockerOfRun(run(LINE, { renderMode: 3 }))).toBe('invisible');
    expect(blockerOfRun(run(LINE, { vertical: true }))).toBe('vertical');
    expect(blockerOfRun(run(LINE, { objectPath: [3, 1, 0] }))).toBe('nested-form');
    expect(blockerOfRun(run(LINE, { textClip: true }))).toBe('text-clip');
  });

  it('selects the clicked glyph', () => {
    const r = run();
    expect(glyphIndexAt(r, { x: 175, y: 104 })).toBe(16);
    // Past the end: the nearest glyph.
    expect(glyphIndexAt(r, { x: 1000, y: 104 })).toBe(LINE.length - 1);
    expect(glyphSelection(r, 16)).toEqual({ start: 16, end: 17 });
    expect(glyphSelection(r, -1)).toEqual({ start: LINE.length, end: LINE.length });
  });

  it('puts the caret at the click: before the glyph on its first half, after it on its second', () => {
    const r = run();
    // Glyph 16 ("f" of "fox") spans x 170–179, its middle at 174.5.
    expect(caretOffset(r, { x: 172, y: 104 })).toBe(16);
    expect(caretOffset(r, { x: 177, y: 104 })).toBe(17);
    // Past the end of the line: after the last glyph; before the start: before the first.
    expect(caretOffset(r, { x: 1000, y: 104 })).toBe(LINE.length);
    expect(caretOffset(r, { x: 0, y: 104 })).toBe(0);
    // A line running right to left on the page (direction -x): "after" is to the left.
    const back = run(LINE, {
      direction: { x: -1, y: 0 },
      glyphs: r.glyphs.map((g, i) => ({
        ...g,
        rect: { ...g.rect, x: 300 - i * 10 },
        origin: { x: 309 - i * 10, y: 100 },
      })),
    });
    expect(caretOffset(back, { x: 300 - 16 * 10 + 1, y: 104 })).toBe(17);
    expect(caretOffset(back, { x: 300 - 16 * 10 + 8, y: 104 })).toBe(16);
  });

  it('selects the word around the caret on double-click', () => {
    expect(wordAt(LINE, 17)).toEqual({ start: 16, end: 19 }); // inside "fox"
    expect(wordAt(LINE, 16)).toEqual({ start: 16, end: 19 }); // at its start
    expect(wordAt(LINE, 19)).toEqual({ start: 16, end: 19 }); // at its end
    expect(wordAt(LINE, 0)).toEqual({ start: 0, end: 3 });
    expect(wordAt(LINE, LINE.length)).toEqual({ start: 20, end: 25 });
    expect(wordAt('a   b', 2)).toEqual({ start: 1, end: 4 }); // between spaces: the spaces
  });

  it('takes the run under a point, or the nearest within 2 pt', () => {
    const line = run();
    const below = run('Below', { lineBox: { x: 10, y: 80, width: 50, height: 12 } });
    expect(runAtPoint([below, line], { x: 50, y: 104 })).toBe(line);
    // 1.5 pt above the line box: still the line; 3 pt away: nothing.
    expect(runAtPoint([below, line], { x: 50, y: 111.5 })).toBe(line);
    expect(runAtPoint([below, line], { x: 50, y: 113 })).toBeUndefined();
  });
});

describe('outcome of an applied edit', () => {
  const result = (patch: Partial<TextEditResult>): TextEditResult => ({
    tier: 2,
    honesty: 'same-font',
    fontSize: 12,
    fellBack: false,
    verification: { readback: 'cat', maxDrift: 0, insideLineBox: true },
    ...patch,
  });

  it('names the honesty state of the applied edit', () => {
    expect(outcomeOf(result({}))).toEqual({ kind: 'same-font', embedded: true });
    expect(outcomeOf(result({ honesty: 'same-font-not-embedded' }))).toEqual({
      kind: 'same-font',
      embedded: false,
    });
    expect(
      outcomeOf(result({ tier: 1, honesty: 'font-substituted', substitute: 'NotoSerif-Bold' })),
    ).toEqual({ kind: 'substituted', family: 'Noto Serif', fellBack: false });
    expect(
      outcomeOf(
        result({
          tier: 1,
          honesty: 'font-substituted',
          substitute: 'Inter-Regular',
          fellBack: true,
          tier2Refusal: 'readback',
        }),
      ),
    ).toEqual({ kind: 'substituted', family: 'Inter', fellBack: true });
    expect(outcomeOf(result({ tier: 1, honesty: 'moved-out-of-form' }))).toEqual({
      kind: 'moved-out-of-form',
    });
  });

  it('says "fell back" by the same rule as the check before the edit', () => {
    const substituted = (tier2Refusal: TextEditResult['tier2Refusal']) =>
      outcomeOf(
        result({
          tier: 1,
          honesty: 'font-substituted',
          substitute: 'Inter-Regular',
          fellBack: false,
          ...(tier2Refusal ? { tier2Refusal } : {}),
        }),
      );
    // The subset lacks a typed glyph: the engine never tried tier 2, but it fell back.
    expect(substituted('missing-glyphs')).toMatchObject({ fellBack: true });
    // A font that is not embedded is said by the font line, as `verdictOf` does.
    expect(substituted('not-embedded')).toMatchObject({ fellBack: false });
    expect(substituted('blocked')).toMatchObject({ fellBack: false });
  });
});

describe('focus after the editor closes', () => {
  /** A run of `text` starting at (x, y), 10 pt per character, as object `path` from `charStart`. */
  function at(text: string, x: number, y: number, path: number, charStart: number): LocatedRun {
    const base = run(text);
    return {
      ...base,
      objectPath: [path],
      charStart,
      lineBox: { x, y: y - 2, width: text.length * 10, height: 12 },
      glyphs: base.glyphs.map((g, i) => ({
        ...g,
        rect: { ...g.rect, x: x + i * 10, y: y - 2 },
        origin: { x: x + i * 10, y },
      })),
    };
  }

  it('returns to the same run while it is still there (Esc)', () => {
    const line = at(LINE, 10, 100, 0, 0);
    const below = at('Second line', 10, 80, 1, 25);
    expect(focusReturnRun([below, line], line)).toBe(line);
  });

  it('after a commit, the run of the same line nearest to where the edited one started', () => {
    const before = at(LINE, 10, 100, 0, 0);
    // The edit split the line into new objects with new indices.
    const head = at('The quick brown ', 10, 100, 3, 0);
    const word = at('cat', 170, 100, 4, 16);
    const tail = at(' jumps', 200, 100, 5, 19);
    const other = at('Another line', 10, 60, 0, 30);
    expect(focusReturnRun([other, tail, word, head], before)).toBe(head);
    // Only a run further along is left on the line: that one.
    expect(focusReturnRun([other, tail], before)).toBe(tail);
  });

  it('never returns a run of another line, nor one that cannot be edited', () => {
    const before = at(LINE, 10, 100, 0, 0);
    const other = at('Another line', 10, 60, 1, 30);
    const invisible = { ...at('OCR', 10, 100, 2, 40), renderMode: 3 };
    // Same key but on another line (object indices shifted): not the edited line.
    const shifted = at('Moved', 10, 40, 0, 0);
    expect(focusReturnRun([other, invisible, shifted], before)).toBeUndefined();
  });
});

describe('estimate from the analysis (no engine call)', () => {
  const r = run();
  /** Every glyph 10 pt: the run ends at 250 pt from its origin; the line at 400. */
  function analysis(patch: Partial<TextRunAnalysis> = {}): TextRunAnalysis {
    const letters = 'abcdefghijklmnopqrstuvwxyzT ';
    return {
      run: r,
      honesty: { tier2: 'same-font-not-embedded', tier1: 'font-substituted' },
      tier2: {
        advances: Object.fromEntries(
          Array.from(letters, (c) => [
            c,
            { spaced: c === ' ' ? 6 : 10, plain: c === ' ' ? 4 : 10 },
          ]),
        ),
        refused: { ğ: 'outside-winansi', '\u2603': 'missing-glyphs' },
      },
      tier1: {
        substitute: 'Inter-Regular',
        family: 'Inter',
        advances: Object.fromEntries(Array.from(`${letters}ğ`, (c) => [c, 12])),
      },
      runEnd: 250,
      lineEnd: 400,
      lineBound: 'column',
      ...patch,
    };
  }

  it('a word inside the line: free space is the replaced word, widths from the advances', () => {
    const estimate = estimateEditability(analysis(), r, LINE.replace('fox', 'wolf'));
    expect(estimate).toMatchObject({
      tier: 2,
      honesty: 'same-font-not-embedded',
      tier2: { ok: true },
      fit: {
        available: 30,
        replaced: 30,
        boundedByGlyph: true,
        tier2: { width: 40, fits: false, canShrink: true, shrink: 0.75 },
        tier1: { width: 48, fits: false },
      },
    });
    const state = fitStateOf(estimate!);
    expect(resolveFit(state, null)).toBeNull();
    expect(resolveFit(state, 'shrink')).toBe('shrink');
  });

  it('the end of the line: free space to the analysed line end (the column)', () => {
    const estimate = estimateEditability(analysis(), r, `${LINE} over`);
    // "jumps" (from x 200) is replaced by "jumps over": 50 + 6 + 40 wide, 400 − 200 free.
    expect(estimate?.fit).toMatchObject({
      available: 200,
      replaced: 50,
      boundedByGlyph: false,
      boundedBy: 'column',
      tier2: { width: 96, fits: true },
    });
    // Spacing (Tc/Tw) does not shrink with the size.
    const tight = estimateEditability(analysis({ lineEnd: 260 }), r, `${LINE} over`);
    expect(tight?.fit.tier2?.shrink).toBeCloseTo((60 - 2) / (96 - 2), 6);
  });

  it('characters the font refuses: tier 1 with the reason; unknown characters wait for the engine', () => {
    const estimate = estimateEditability(analysis(), r, LINE.replace('fox', 'ğox'));
    expect(estimate).toMatchObject({
      tier: 1,
      honesty: 'font-substituted',
      tier2: { ok: false, reason: 'outside-winansi', missing: ['ğ'] },
      tier1: { ok: true, family: 'Inter' },
    });
    expect(verdictOf(estimate!)).toHaveProperty('fellBack');
    // "€" is in neither table: unknown until the engine checks.
    expect(estimateEditability(analysis(), r, LINE.replace('fox', '€'))).toBeUndefined();
    // Refused by the original font and not in the substitute either: unknown too.
    expect(estimateEditability(analysis(), r, LINE.replace('fox', '\u2603'))).toBeUndefined();
  });

  it('a blocked run is not editable, whatever the text', () => {
    const { tier1: _tier1, ...unblocked } = analysis();
    const estimate = estimateEditability(
      { ...unblocked, blocker: 'invisible' },
      r,
      LINE.replace('fox', 'cat'),
    );
    expect(estimate).toMatchObject({
      honesty: 'not-editable',
      tier1: { ok: false, reason: 'invisible' },
    });
    expect(estimate?.tier).toBeUndefined();
  });

  it('a font that takes no replacement at all: the substitute', () => {
    const estimate = estimateEditability(
      analysis({ tier2: { refusal: 'in-form', advances: {}, refused: {} } }),
      r,
      LINE.replace('fox', 'cat'),
    );
    expect(estimate).toMatchObject({ tier: 1, tier2: { ok: false, reason: 'in-form' } });
    expect(estimate?.fit.tier1?.width).toBe(36);
  });

  it('the unchanged line estimates the whole line in place', () => {
    const estimate = estimateEditability(analysis(), r, LINE);
    expect(estimate?.fit).toMatchObject({ available: 400, replaced: 250 });
    expect(estimate?.tier).toBe(2);
  });
});
