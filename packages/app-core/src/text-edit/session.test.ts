/**
 * Edit sessions without their interface: the line editor's text, selection and fit choice and
 * what leaving does; the paragraph editor opened from a layout analysis, relaid per key, its
 * verdict and the overflow policy at the commit. Synthetic paragraphs (paragraph-fixtures.ts).
 */
import {
  decideOverflow,
  layoutParagraph,
  type LocatedRun,
  type ParagraphEditResult,
  type ParagraphLayoutAnalysis,
  type PdfTextEditor,
  type TextEditability,
} from '@pdf-editor/engine';
import { describe, expect, it, vi } from 'vitest';

import type { TextEditPages } from './pages';
import { ADVANCE, FONT, LEFT, paragraph, TOP } from './paragraph-fixtures';
import { insertText, moveTo } from './paragraph-model';
import {
  checkParagraph,
  chooseFit,
  openParagraphSession,
  openRunSession,
  paragraphCommitPlan,
  paragraphDraft,
  paragraphVerdict,
  runCommitPlan,
  runQuery,
  setRunText,
  typeInRun,
  updateParagraph,
} from './session';

const LINE = 'The quick brown fox';

function run(text = LINE): LocatedRun {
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
    font: FONT,
    renderMode: 0,
    inForm: false,
    vertical: false,
  };
}

function check(width: number, patch: Partial<TextEditability> = {}): TextEditability {
  const fits = width <= 30;
  const shrink = fits ? 1 : 30 / width;
  return {
    tier2: { ok: true },
    tier1: { ok: true, substitute: 'Inter-Regular', family: 'Inter' },
    tier: 2,
    honesty: 'same-font',
    fit: {
      available: 30,
      boundedByGlyph: true,
      replaced: 30,
      tier2: { width, shrink, fits, canShrink: shrink >= 0.75 },
    },
    ...patch,
  };
}

describe('the line editor session', () => {
  it('types over the selection on one line, the caret after it', () => {
    const fox = LINE.indexOf('fox');
    let session = openRunSession(run(), 0, { start: fox, end: fox + 3 });
    session = typeInRun(session, 'cat\nkin');
    expect(session.text).toBe('The quick brown cat kin');
    expect(session.selection).toEqual({ start: 23, end: 23 });
    expect(setRunText(session, 'a\tb', { start: 9, end: 9 }).selection).toEqual({
      start: 3,
      end: 3,
    });
  });

  it('checks the whole line before typing and the replaced words after', () => {
    const session = openRunSession(run(), 0);
    expect(runQuery(session)).toMatchObject({ start: 0, end: LINE.length, replacement: LINE });
    expect(runQuery(setRunText(session, 'The quick brown cat'))).toMatchObject({
      start: 16,
      end: 19,
      replacement: 'cat',
    });
  });

  it('plans the commit: nothing changed, refused, a fit to choose, then the edit', () => {
    const session = openRunSession(run(), 0);
    expect(runCommitPlan(session, check(20))).toEqual({ kind: 'unchanged' });
    const typed = setRunText(session, 'The quick brown wolf');
    const refused = check(20, {
      honesty: 'not-editable',
      tier1: { ok: false, reason: 'unsupported-chars', missing: ['ğ'] },
    });
    expect(runCommitPlan(typed, refused)).toMatchObject({
      kind: 'refused',
      verdict: { kind: 'refused', reason: 'unsupported-chars', missing: ['ğ'] },
    });
    expect(runCommitPlan(typed, check(36))).toMatchObject({
      kind: 'choose-fit',
      fit: { fits: false, canShrink: true },
    });
    expect(runCommitPlan(chooseFit(typed, 'shrink'), check(36))).toEqual({
      kind: 'commit',
      range: { start: 16, end: 19, replacement: 'wolf' },
      fit: 'shrink',
    });
    expect(runCommitPlan(typed, check(28))).toMatchObject({ kind: 'commit', fit: 'keep' });
  });

  it('refuses as "does not fit" an editable check with no fit report', () => {
    const typed = setRunText(openRunSession(run(), 0), 'The quick brown wolf');
    const noFit = check(36, { fit: { available: 30, boundedByGlyph: true, replaced: 30 } });
    expect(runCommitPlan(typed, noFit)).toEqual({
      kind: 'refused',
      verdict: { kind: 'refused', reason: 'does-not-fit', missing: [] },
    });
  });
});

/** A paragraph's layout analysis as the engine gives it, for the fixtures' paragraph. */
function pagesFor(
  setup: ReturnType<typeof paragraph>,
  patch: Partial<ParagraphLayoutAnalysis> = {},
) {
  const analysis = {
    ref: setup.block.ref,
    text: setup.block.text,
    input: setup.input,
    styles: { s0: { font: FONT } },
    gapBelow: setup.gapBelow,
    paragraphGap: setup.paragraphGap,
    pageRoom: 1000,
    ...patch,
  } as unknown as ParagraphLayoutAnalysis;
  return {
    paragraphLayout: () => Promise.resolve(analysis),
    pageParagraphs: () => Promise.resolve([setup.block]),
    engine: { paragraphLayout: () => Promise.resolve({ layoutParagraph, decideOverflow }) },
  } as unknown as TextEditPages;
}

const LINES = ['The first line of the', 'paragraph ends here.'];

describe('the paragraph editor session', () => {
  it('opens with the caret at the offset or nearest the point', async () => {
    const setup = paragraph(LINES);
    const at = await openParagraphSession(pagesFor(setup), setup.block, 3, { caret: 4 });
    if (!at.ok) throw new Error('refused');
    expect(at.session.state.focus).toBe(4);
    expect(at.session.revision).toBe(3);
    // The second line, after its fourth character ("para|graph").
    const point = { x: LEFT + 4 * ADVANCE + 1, y: TOP - 12 + 2 };
    const near = await openParagraphSession(pagesFor(setup), setup.block, 3, { point });
    if (!near.ok) throw new Error('refused');
    expect(near.session.state.focus).toBe(LINES[0]!.length + 1 + 4);
  });

  it('reports a refused paragraph', async () => {
    const setup = paragraph(LINES);
    const open = await openParagraphSession(
      pagesFor(setup, { refusal: 'in-form' }),
      setup.block,
      0,
      {
        caret: 0,
      },
    );
    expect(open).toEqual({ ok: false, refusal: 'in-form' });
  });

  it('relays the text per key, keeps the layout for caret moves, and drafts one edit', async () => {
    const setup = paragraph(LINES);
    const open = await openParagraphSession(pagesFor(setup), setup.block, 0, { caret: 3 });
    if (!open.ok) throw new Error('refused');
    const opened = open.session;
    expect(paragraphDraft(opened)).toBeUndefined();
    expect(paragraphCommitPlan(opened)).toEqual({ kind: 'unchanged' });
    expect(paragraphVerdict(opened)).toEqual({ kind: 'same-font', embedded: true });
    const moved = updateParagraph(opened, (s) => moveTo(s, 9, false));
    expect(moved.laid).toBe(opened.laid);
    const typed = updateParagraph(moved, (s) => insertText(s, ' very'));
    expect(typed.state.text).toBe(`The first very line of the paragraph ends here.`);
    expect(typed.laid).not.toBe(opened.laid);
    const plan = paragraphCommitPlan(typed);
    expect(plan).toMatchObject({
      kind: 'commit',
      edit: {
        ref: setup.block.ref,
        text: typed.state.text,
        caretSpan: { start: 10, end: 10 },
        layout: typed.laid.layout,
      },
    });
  });

  it('refuses a character no font has', async () => {
    const setup = paragraph(LINES);
    const open = await openParagraphSession(pagesFor(setup), setup.block, 0, { caret: 3 });
    if (!open.ok) throw new Error('refused');
    const typed = updateParagraph(open.session, (s) => insertText(s, 'ğ'));
    expect(paragraphVerdict(typed)).toEqual({
      kind: 'refused',
      reason: 'unsupported-chars',
      missing: ['ğ'],
    });
  });

  it('asks before running into the content below, and never writes off the page', async () => {
    const setup = paragraph(LINES, { gapBelow: 0 });
    const long = ' and then a good deal more text that needs another line or two';
    const open = await openParagraphSession(pagesFor(setup), setup.block, 0, { caret: 0 });
    if (!open.ok) throw new Error('refused');
    const typed = updateParagraph(open.session, (s) =>
      insertText(moveTo(s, s.text.length, false), long),
    );
    expect(typed.laid.decision.kind).toBe('overflow');
    expect(paragraphCommitPlan(typed).kind).toBe('choose-overflow');
    expect(paragraphCommitPlan(typed, 'overlap')).toMatchObject({
      kind: 'commit',
      edit: { layout: typed.laid.layout },
    });

    const edge = await openParagraphSession(pagesFor(setup, { pageRoom: 0 }), setup.block, 0, {
      caret: 0,
    });
    if (!edge.ok) throw new Error('refused');
    const off = updateParagraph(edge.session, (s) =>
      insertText(moveTo(s, s.text.length, false), long),
    );
    expect(paragraphCommitPlan(off, 'overlap')).toEqual({ kind: 'off-page' });
    // Known without the engine.
    const never = new AbortController().signal;
    expect(await checkParagraph(pagesFor(setup), off, never)).toBe('off-page');
  });

  it('asks the engine whether the text can be written, and what it answers', async () => {
    const setup = paragraph(LINES);
    const open = await openParagraphSession(pagesFor(setup), setup.block, 0, { caret: 3 });
    if (!open.ok) throw new Error('refused');
    const typed = updateParagraph(open.session, (s) => insertText(s, 'n'));
    const applyParagraphEdit = vi.fn<PdfTextEditor['applyParagraphEdit']>();
    const pages = {
      engine: { textEditor: () => Promise.resolve({ applyParagraphEdit }) },
    } as unknown as TextEditPages;
    const key = new AbortController();
    const { signal } = key;

    // Unchanged: nothing to ask.
    expect(await checkParagraph(pages, open.session, signal)).toBe('writable');
    expect(applyParagraphEdit).not.toHaveBeenCalled();

    const answer = (changedPixelsOutside?: number) =>
      applyParagraphEdit.mockResolvedValueOnce({
        verification: { changedPixelsOutside },
      } as ParagraphEditResult);
    answer(0);
    expect(await checkParagraph(pages, typed, signal)).toBe('writable');
    const { source, pageIndex } = setup.block.ref;
    expect(applyParagraphEdit).toHaveBeenCalledWith(source, pageIndex, paragraphDraft(typed), {
      commit: false,
      background: true,
      signal,
    });
    answer();
    expect(await checkParagraph(pages, typed, signal)).toBe('unchecked');

    applyParagraphEdit.mockRejectedValueOnce(new Error('[text-edit:verification-failed]'));
    expect(await checkParagraph(pages, typed, signal)).toBe('refused');

    // Given up is no answer.
    applyParagraphEdit.mockImplementationOnce(() => {
      key.abort();
      return Promise.reject(new Error('aborted'));
    });
    await expect(checkParagraph(pages, typed, signal)).rejects.toThrow('aborted');
  });
});
