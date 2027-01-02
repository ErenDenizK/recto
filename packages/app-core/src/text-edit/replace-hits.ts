/**
 * Replace in Find's matches (TXT-34): the matches Find shows, each written into the paragraph it is
 * in, which flows again, in the match's own font, size and colour.
 *
 * - **Find's own hits.** It starts from what is marked on the pages and from nothing else, so what
 *   is replaced, what already says it and what is left add up to what the person saw, and a page
 *   without a hit is never read. A hit is placed by its glyphs: the first one under its first row
 *   names the run and the offset, that the paragraph and the offset in its text.
 * - **By paragraph.** All the matches of a paragraph are one edit, laid out as typing lays it out
 *   (`openParagraphSession`), so a longer word flows on and a match over a line's break is one word.
 *   A line outside paragraphs, or in one that refuses, takes the line's edit (`replaceInRun`).
 * - **Another face.** Letters the font lacks are set in the bundled face, as they are when typed,
 *   and the outcome names them (`set`): the interface says so beside Undo. The run-by-run
 *   `replaceAll` skipped such text, which left names behind for one missing letter.
 * - **Never over what is below.** Nobody looks at the page as it is written, so a paragraph that
 *   would leave the page or run into the text below, even tightened, is left (`room`). One that
 *   only takes of the gap above the next is written: evenly set paragraphs have no more to give.
 * - **A line of its own** (a form's value, a cell, a title) stays one line where the page is free
 *   beside it (`inFreeLine`): the paragraph's own measure is the old word's width.
 * - **Never twice.** A match inside the replacement's own words ("Acme" in "Acme Ltd") is left as
 *   it is and counted `already`.
 * - **One step.** The whole is one action of the edit runner and one history entry. When the
 *   history moves while it runs, the runner takes every edit back (`interrupted`).
 */
import type { EngineEdit, Rect, SourceId } from '@pdf-editor/document-model';
import type { LocatedRun, ParagraphBlock } from '@pdf-editor/engine/client';

import { noteExecuted, runAction } from '../annotations/edit-runner';
import { normalizeQuery } from '../search/match';
import { workspaceStore } from '../workspace/workspace-store';
import { applyParagraphEdit } from './apply';
import { type FindOptions, matchesInProse, type MatchSpan } from './matches';
import { blockerOfRun, glyphBoundaries, singleLine, type TextVerdict } from './model';
import type { TextEditPages } from './pages';
import { type ParagraphState, paragraphOfRun, replaceRange } from './paragraph-model';
import { replaceInRun } from './replace';
import {
  openParagraphSession,
  paragraphCommitPlan,
  type ParagraphSession,
  paragraphVerdict,
  updateParagraph,
} from './session';

/** Why a match was left as it was; the interface has a sentence for each. */
export type LeftReason = 'design' | 'scan' | 'room' | 'letters' | 'across' | 'fixed' | 'failed';

/** A match as Find has it: its source page and its rows there, unrotated user space. */
export interface ReplaceHit {
  readonly source: SourceId;
  readonly pageIndex: number;
  readonly rects: readonly Rect[];
}

export interface LeftHit<H> {
  readonly hit: H;
  readonly reason: LeftReason;
  /** The characters no font has (`letters`). */
  readonly missing: readonly string[];
}

export interface ReplaceOutcome<H> {
  /** Matches written over; with `already` and `left` all of the hits, unless it was stopped. */
  readonly replaced: number;
  /** Matches that lie in the replacement's own words. */
  readonly already: number;
  readonly left: readonly LeftHit<H>[];
  /** The bundled faces it needed, and the letters each was needed for (none: all of the text). */
  readonly set: readonly { readonly family: string; readonly chars: readonly string[] }[];
  /** `signal` ended it before the last match; what was written stays, one step. */
  readonly stopped: boolean;
  /** The history moved meanwhile: everything was taken back. */
  readonly interrupted: boolean;
  /** The first error behind a `failed`, for a part of the app that did not load. */
  readonly error?: unknown;
}

export interface ReplaceRunOptions<H> {
  /** The history entry's words. */
  readonly label: string;
  /** Asked after each paragraph. */
  readonly signal?: AbortSignal;
  /** Told the matches each write has replaced, as it is written. */
  readonly written?: (hits: readonly H[]) => void;
}

/** A match on the page: its run, and where in it, and its span in the paragraph's or run's text. */
interface Placed<H> {
  readonly hit: H;
  readonly run: LocatedRun;
  readonly offset: number;
  readonly span: MatchSpan;
}

/** How far a match may start from the glyph found under its mark: boxes are whole points. */
const SLACK = 1;
/** A glyph whose centre is this far outside a mark's row still counts, once none is inside. */
const GROWN = 0.5;
/** A line that was here before another was written stands here still, points. */
const SAME_PLACE = 0.5;

const LETTERS: FindOptions = { matchCase: true, wholeWord: false };

/** The first glyph under `rect`: its run and its UTF-16 offset there. */
export function glyphUnder(
  runs: readonly LocatedRun[],
  rect: Rect,
): { readonly run: LocatedRun; readonly offset: number } | undefined {
  for (const by of [0, GROWN]) {
    for (const run of runs) {
      const g = run.glyphs.findIndex(({ text, rect: box }) => {
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        return (
          text.trim() !== '' &&
          x >= rect.x - by &&
          x <= rect.x + rect.width + by &&
          y >= rect.y - by &&
          y <= rect.y + rect.height + by
        );
      });
      if (g >= 0) return { run, offset: glyphBoundaries(run)[g] ?? 0 };
    }
  }
  return undefined;
}

/**
 * The match of `query` in `text` that starts at `offset`, or beside it, and is not `taken`. A match
 * over a line's end (`broken`) may have lost its hyphen: the paragraph has closed the word.
 */
export function spanAt(
  text: string,
  offset: number,
  query: string,
  options: FindOptions,
  broken: boolean,
  taken: readonly MatchSpan[],
): MatchSpan | undefined {
  const spelled = [query];
  if (broken) {
    for (let i = query.indexOf('-'); i >= 0; i = query.indexOf('-', i + 1)) {
      spelled.push(query.slice(0, i) + query.slice(i + 1));
    }
  }
  const far = (span: MatchSpan) => Math.abs(span.start - offset);
  for (const words of spelled) {
    const [nearest] = matchesInProse(text, words, options)
      .filter((span) => far(span) <= SLACK && !taken.some((t) => t.start === span.start))
      .sort((a, b) => far(a) - far(b));
    if (nearest) return nearest;
  }
  return undefined;
}

/** The reason to give for what the engine or the editor's core refused a text for. */
export function leftReason(refusal: string | undefined): LeftReason {
  switch (refusal) {
    case 'text-clip':
      return 'design';
    case 'invisible':
      return 'scan';
    case 'clipped':
    case 'off-page':
    case 'does-not-fit':
      return 'room';
    case 'unsupported-chars':
      return 'letters';
    case undefined:
    case 'failed':
    case 'stale-run':
    case 'verification-failed':
    case 'invalid-range':
    case 'replay-required':
      return 'failed';
    default:
      return 'fixed';
  }
}

/** `run` as the page has it now: the same words in the same place. */
function sameLine(runs: readonly LocatedRun[], run: LocatedRun): LocatedRun | undefined {
  const at = run.glyphs[0]?.origin;
  return runs.find(({ text, glyphs: [first] }) => {
    if (text !== run.text) return false;
    if (!at || !first) return at === first;
    return Math.hypot(first.origin.x - at.x, first.origin.y - at.y) <= SAME_PLACE;
  });
}

/** `block` as the page has it now: the same words, nearest its old place among the paragraphs. */
function sameParagraph(
  blocks: readonly ParagraphBlock[],
  block: ParagraphBlock,
): ParagraphBlock | undefined {
  const far = (b: ParagraphBlock) => Math.abs(b.ref.index - block.ref.index);
  return blocks.filter((b) => b.text === block.text).sort((a, b) => far(a) - far(b))[0];
}

/**
 * `state` laid out on one line with the free space beside a one-line paragraph, or undefined where
 * it does not come out so. The space ends one size short of the block or graphic beside it, and at
 * the page's margin, taken as wide on the right as the leftmost text leaves it on the left. A line
 * among wrapped paragraphs that start where it does has their column, and wraps in it as they do.
 */
function inFreeLine(
  session: ParagraphSession,
  blocks: readonly ParagraphBlock[],
  state: ParagraphState,
): ParagraphSession | undefined {
  const { block, setup, analysis } = session;
  const { direction: d, measure, size, align } = block;
  const inColumn = blocks.some(
    (b) =>
      b.lines.length > 1 &&
      Math.abs(b.measure.left - measure.left) <= SAME_PLACE &&
      Math.abs(b.size - size) <= SAME_PLACE &&
      b.direction.x === d.x &&
      b.direction.y === d.y,
  );
  if (block.lines.length !== 1 || (align === 'left' && inColumn)) return undefined;
  const page =
    workspaceStore.getState().workspace.sources[block.ref.source]?.pages[block.ref.pageIndex]?.size;
  if (!page) return undefined;
  // The page's edges along the line.
  const start = Math.min(0, d.x) * page.width + Math.min(0, d.y) * page.height;
  const end = Math.max(0, d.x) * page.width + Math.max(0, d.y) * page.height;
  const same = blocks.filter((b) => b.direction.x === d.x && b.direction.y === d.y);
  const margin = Math.max(0, Math.min(...same.map((b) => b.measure.left)) - start);
  const from = measure.left - (analysis.roomLeft ?? 0) + size;
  const to = (block.wrapRight ?? measure.right) + (analysis.roomRight ?? 0) - size;
  const before = Math.max(0, measure.left - Math.max(from, start + margin));
  const after = Math.max(0, Math.min(to, end - margin) - measure.right);
  // A centred line grows as much to either side, and stays in its place.
  const both = Math.min(before, after);
  const [left, right] =
    align === 'center' ? [both, both] : align === 'right' ? [before, 0] : [0, after];
  const own = setup.input.measure;
  const free = {
    left: Math.min(own.left, measure.left - left),
    right: Math.max(own.right, measure.right + right),
  };
  const wide = updateParagraph(
    { ...session, setup: { ...setup, input: { ...setup.input, measure: free } } },
    state,
  );
  return wide.laid.layout.lines.length === 1 ? wide : undefined;
}

/**
 * Replaces `hits`, matches of `query` that Find found with `options`, by `replacement`, in the order
 * their pages are given. Resolves with what became of each. Never rejects for a page or a paragraph:
 * that one is left and the rest goes on.
 */
export async function replaceHits<H extends ReplaceHit>(
  pages: TextEditPages,
  hits: readonly H[],
  query: string,
  replacement: string,
  options: FindOptions,
  { label, signal, written }: ReplaceRunOptions<H>,
): Promise<ReplaceOutcome<H>> {
  const needle = normalizeQuery(query);
  const words = singleLine(replacement).normalize('NFC');
  const edits: EngineEdit[] = [];
  const left: LeftHit<H>[] = [];
  const faces = new Map<string, Set<string>>();
  let replaced = 0;
  let already = 0;
  let stopped = false;
  let failure: unknown;

  const leave = (
    these: readonly { readonly hit: H }[],
    why?: string,
    missing?: readonly string[],
  ) =>
    left.push(
      ...these.map(({ hit }) => ({ hit, reason: leftReason(why), missing: missing ?? [] })),
    );
  const failed = (these: readonly { readonly hit: H }[], error: unknown) => {
    failure ??= error;
    leave(these);
  };
  const done = (these: readonly { readonly hit: H }[], edit: EngineEdit, verdict: TextVerdict) => {
    noteExecuted(edit);
    edits.push(edit);
    replaced += these.length;
    if (verdict.kind === 'fallback') {
      const own = verdict.substitutions?.map(({ char, family }) => [family, char] as const);
      const lacked = verdict.fellBack?.missing.map((char) => [verdict.family, char] as const);
      const set = faces.get(verdict.family) ?? new Set();
      faces.set(verdict.family, set);
      for (const [family, char] of own ?? lacked ?? []) {
        faces.set(family, (faces.get(family) ?? new Set()).add(char));
      }
    }
    written?.(these.map(({ hit }) => hit));
  };
  /** The page has been given back to the person: nothing more is written. */
  const ended = () => {
    stopped ||= signal?.aborted === true;
    return stopped;
  };

  /** All of a paragraph's matches in one edit; false when it can be edited by its lines only. */
  const inParagraph = async (
    source: SourceId,
    pageIndex: number,
    was: ParagraphBlock,
    placed: readonly Placed<H>[],
  ): Promise<boolean> => {
    const revision = pages.revision(source, pageIndex);
    const blocks = await pages.pageParagraphs(source, pageIndex);
    const block = sameParagraph(blocks, was);
    if (block === undefined) {
      leave(placed);
      return true;
    }
    const opened = await openParagraphSession(pages, block, revision, { caret: 0 });
    if (!opened.ok) return false;
    let state = opened.session.state;
    for (const { span } of [...placed].sort((a, b) => b.span.start - a.span.start)) {
      state = replaceRange(state, span, words, state.styles[span.start]);
    }
    let session = updateParagraph(opened.session, state);
    if (session.laid.layout.lines.length > 1) {
      session = inFreeLine(opened.session, blocks, state) ?? session;
    }
    const verdict = paragraphVerdict(session);
    const { decision } = session.laid;
    // Nothing below is touched: only the usual gap to it is not kept.
    const clear = decision.kind === 'overflow' && decision.overlap === 0;
    const plan = paragraphCommitPlan(session, clear ? 'overlap' : 'tighten');
    if (verdict.kind === 'refused') leave(placed, verdict.reason, verdict.missing);
    else if (plan.kind === 'unchanged') already += placed.length;
    else if (plan.kind !== 'commit') leave(placed, 'off-page');
    else {
      const applied = await applyParagraphEdit(pages.engine, plan.edit);
      if (applied.ok) done(placed, applied.edit, verdict);
      else {
        failure ??= applied.error;
        leave(placed, applied.refusal ?? applied.reason);
      }
    }
    return true;
  };

  const inLine = async (
    source: SourceId,
    pageIndex: number,
    was: LocatedRun,
    placed: readonly Placed<H>[],
  ): Promise<void> => {
    const run = sameLine(await pages.pageRuns(source, pageIndex), was);
    if (run === undefined) {
      leave(placed);
      return;
    }
    const spans = placed.map(({ span }) => span).sort((a, b) => a.start - b.start);
    const applied = await replaceInRun(pages, run, spans, words, true);
    if (applied === undefined) already += placed.length;
    else if (applied.ok) done(placed, applied.edit, applied.verdict);
    else {
      failure ??= applied.error;
      leave(placed, applied.reason, applied.missing);
    }
  };

  const onPage = async (source: SourceId, pageIndex: number, own: readonly H[]) => {
    const [runs, blocks] = await Promise.all([
      pages.pageRuns(source, pageIndex),
      // Without its paragraphs the page is still edited by the line, as in the editor.
      pages.pageParagraphs(source, pageIndex).catch((): readonly ParagraphBlock[] => []),
    ]);
    const paragraphs = new Map<ParagraphBlock, Placed<H>[]>();
    const lines = new Map<LocatedRun, Placed<H>[]>();
    /** Puts a match with the others of its text; false where the text does not hold it. */
    const put = <T extends ParagraphBlock | LocatedRun>(
      into: Map<T, Placed<H>[]>,
      text: T,
      offset: number,
      place: Pick<Placed<H>, 'hit' | 'run' | 'offset'>,
    ): boolean => {
      const those = into.get(text) ?? [];
      const broken = place.hit.rects.length > 1;
      const span = spanAt(
        text.text,
        offset,
        needle,
        options,
        broken,
        those.map((p) => p.span),
      );
      if (span === undefined) return false;
      into.set(text, [...those, { ...place, span }]);
      return true;
    };
    const intoLine = (place: Pick<Placed<H>, 'hit' | 'run' | 'offset'>) => {
      if (!put(lines, place.run, place.offset, place)) {
        left.push({ hit: place.hit, reason: 'across', missing: [] });
      }
    };
    for (const hit of own) {
      const at = hit.rects[0] && glyphUnder(runs, hit.rects[0]);
      if (!at) {
        leave([{ hit }]);
        continue;
      }
      const blocker = blockerOfRun(at.run);
      if (blocker) {
        leave([{ hit }], blocker);
        continue;
      }
      const place = { hit, ...at };
      const found = paragraphOfRun(blocks, at.run, at.offset);
      if (found && !found.block.refusal && put(paragraphs, found.block, found.offset, place)) {
        continue;
      }
      intoLine(place);
    }
    /** Without the matches that lie in the replacement's own words. */
    const unsaid = (text: string, placed: readonly Placed<H>[]) => {
      const said = matchesInProse(text, normalizeQuery(words), LETTERS);
      const others = placed.filter(
        ({ span }) => !said.some((s) => s.start <= span.start && span.end <= s.end),
      );
      already += placed.length - others.length;
      return others;
    };

    // From the last to the first, so what is still to do stands where it was read.
    const last = [...paragraphs].sort(([a], [b]) => b.ref.index - a.ref.index);
    for (const [block, all] of last) {
      if (ended()) return;
      const placed = unsaid(block.text, all);
      if (placed.length === 0) continue;
      try {
        if (!(await inParagraph(source, pageIndex, block, placed))) placed.forEach(intoLine);
      } catch (error) {
        failed(placed, error);
      }
    }
    for (const [run, all] of lines) {
      if (ended()) return;
      const placed = unsaid(run.text, all);
      if (placed.length === 0) continue;
      try {
        await inLine(source, pageIndex, run, placed);
      } catch (error) {
        failed(placed, error);
      }
    }
  };

  const byPage = new Map<string, H[]>();
  for (const hit of hits) {
    const page = `${hit.source}:${hit.pageIndex}`;
    byPage.set(page, [...(byPage.get(page) ?? []), hit]);
  }
  const committed = await runAction(async () => {
    for (const own of byPage.values()) {
      const [first] = own;
      if (first === undefined) continue;
      if (ended()) break;
      try {
        await onPage(first.source, first.pageIndex, own);
      } catch (error) {
        // The page could not be read: nothing of it was placed yet.
        failed(
          own.map((hit) => ({ hit })),
          error,
        );
      }
    }
    return { edits, label, value: true };
    // What each paragraph becomes is known only as the engine takes it.
  }, 'untold');
  if (committed !== true && edits.length > 0) {
    return { replaced: 0, already: 0, left: [], set: [], stopped: false, interrupted: true };
  }
  return {
    replaced,
    already,
    left,
    set: [...faces].map(([family, chars]) => ({ family, chars: [...chars] })),
    stopped,
    interrupted: false,
    ...(failure === undefined ? {} : { error: failure }),
  };
}
