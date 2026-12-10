/**
 * Find and replace across a document (roadmap phase 4). The old app had Find (viewer/search.ts,
 * the engine's `search`) but no replace, so this is new logic built on the run editor: a match
 * is found inside one located run, and every run holding matches gets one `text.edit` that
 * replaces them all (`editRange`: whole words), verified by read-back like a typed edit.
 *
 * - **Order.** A page's runs are read once and edited from the last to the first in text-page
 *   order: an edit splits only its own run's object, so the runs before it keep their
 *   references (a reference that went stale anyway is skipped as `stale-run`).
 * - **Font.** Replace-all never changes a font silently: a run whose verdict is `fallback`
 *   (a bundled face, or text moved out of its form) is skipped as `fallback`, and the rest are
 *   written in tier 2 only, unless the caller passes `allowFallback`, which the interface sets
 *   only after telling the user (the lead's decision on the replace-all review).
 * - **Fit.** Replace-all never asks: a run whose new text is wider than its free space is not
 *   touched (`does-not-fit`). Shrinking or running over is the line editor's choice to make
 *   with the user, one run at a time.
 * - **Limits.** A match across two runs (a word drawn by two text objects, or across a line
 *   break) is not found. Text that cannot be edited (Type3, invisible, vertical…) is skipped
 *   with its reason.
 */
import type { EngineEdit, SourceId } from '@pdf-editor/document-model';
import {
  type LocatedRun,
  type TextEditFailure,
  textEditFailureReason,
  type TextEditResult,
} from '@pdf-editor/engine/client';

import { applyRunEdit } from './apply';
import { blockerOfRun, editRange, fitStateOf, type TextRefusal, verdictOf } from './model';
import type { TextEditPages } from './pages';

/** As Find's options (viewer/search.ts in the old app). */
export interface FindOptions {
  readonly matchCase: boolean;
  readonly wholeWord: boolean;
}

export interface ReplaceOptions extends FindOptions {
  /** Also replace in runs whose new text needs a bundled face or leaves its form. */
  readonly allowFallback?: boolean;
}

/** A source page of the document, in the document's order. */
export interface PageTarget {
  readonly source: SourceId;
  readonly pageIndex: number;
}

/** UTF-16 offsets of a match in a run's text. */
export interface MatchSpan {
  readonly start: number;
  readonly end: number;
}

export interface TextMatch extends PageTarget, MatchSpan {
  readonly run: LocatedRun;
}

/** A text lower-cased two ways, for matching without case (`caseFold`). */
export interface CaseFold {
  /** Default lower-casing: I to i (English). */
  readonly plain: string;
  /** Turkish lower-casing: I to ı. */
  readonly turkish: string;
  /** For each UTF-16 index of the folds (and their end), the index in the original text. */
  readonly offsets: readonly number[];
}

const COMBINING_DOT_ABOVE = '̇';

/**
 * The fold Find and Replace match with when case is ignored: one text for Turkish and English
 * at once (the lead's decision on the replace-all review). Two texts match when they are equal
 * under the default lower-casing OR under the Turkish one, so "KIŞ" finds "kış", "İSTANBUL"
 * finds "istanbul" and "FILE" finds "file", while "kış" does not find "kiş". İ, and I or i
 * followed by the combining dot above (İ decomposed, or the default lower-casing of İ), fold
 * to plain i in both. Both folds have the same length, and `offsets` maps them to the text.
 */
export function caseFold(text: string): CaseFold {
  let plain = '';
  let turkish = '';
  const offsets: number[] = [];
  let at = 0;
  let markTaken = false;
  for (const ch of text) {
    if (markTaken) {
      // The dot above of an I or i, folded into it.
      markTaken = false;
      at += ch.length;
      continue;
    }
    const dotted = (ch === 'I' || ch === 'i') && text[at + ch.length] === COMBINING_DOT_ABOVE;
    let p: string;
    let t: string;
    if (ch === 'İ' || dotted) {
      p = 'i';
      t = 'i';
    } else {
      p = ch.toLowerCase();
      t = ch.toLocaleLowerCase('tr');
      // Keep every fold one-for-one with the text (ß, ligatures… stay as they are).
      if (p.length !== ch.length || t.length !== ch.length) {
        p = ch;
        t = ch;
      }
    }
    for (let i = 0; i < p.length; i++) offsets.push(at + i);
    plain += p;
    turkish += t;
    at += ch.length;
    markTaken = dotted;
  }
  offsets.push(text.length);
  return { plain, turkish, offsets };
}

/** A letter, digit or combining mark: part of a word for `wholeWord`. */
const WORD = /[\p{L}\p{N}\p{M}]/u;

/** The matches of `query` in `text`, not overlapping, left to right. */
export function matchesIn(text: string, query: string, options: FindOptions): MatchSpan[] {
  if (query === '') return [];
  const hay = options.matchCase
    ? { plain: text, turkish: text, offsets: [...Array(text.length + 1).keys()] }
    : caseFold(text);
  const needle = options.matchCase ? { plain: query, turkish: query } : caseFold(query);
  const out: MatchSpan[] = [];
  let from = 0;
  for (;;) {
    const a = hay.plain.indexOf(needle.plain, from);
    const b = hay.turkish.indexOf(needle.turkish, from);
    const at = a < 0 ? b : b < 0 ? a : Math.min(a, b);
    if (at < 0) return out;
    // `offsets` has an entry for every index of the fold and its end.
    const start = hay.offsets[at] ?? text.length;
    const end = hay.offsets[at + needle.plain.length] ?? text.length;
    const bounded = !WORD.test(text[start - 1] ?? ' ') && !WORD.test(text[end] ?? ' ');
    if (!options.wholeWord || bounded) {
      out.push({ start, end });
      from = at + needle.plain.length;
    } else from = at + 1;
  }
}

/** Every match of `query` on the given pages, in page order, then reading order. */
export async function findInDocument(
  pages: TextEditPages,
  targets: readonly PageTarget[],
  query: string,
  options: FindOptions,
): Promise<TextMatch[]> {
  const out: TextMatch[] = [];
  for (const { source, pageIndex } of targets) {
    for (const run of await pages.pageRuns(source, pageIndex)) {
      for (const m of matchesIn(run.text, query, options)) {
        out.push({ source, pageIndex, run, ...m });
      }
    }
  }
  return out;
}

/** Why a run's matches were left as they are. */
export type ReplaceSkipReason = TextRefusal | TextEditFailure | 'fallback' | 'failed';

export interface ReplaceSkip extends PageTarget {
  /** The run, as located before the page's first edit, and its index among the page's runs. */
  readonly run: LocatedRun;
  readonly runIndex: number;
  /** The matches the run holds that the replacement would have changed. */
  readonly matches: readonly MatchSpan[];
  readonly reason: ReplaceSkipReason;
}

export interface ReplaceReport {
  /** Matches replaced; a match already equal to the replacement is not counted. */
  readonly replaced: number;
  /** One record per edited run, in the order applied (for history and undo, as `apply.ts`). */
  readonly edits: readonly { readonly edit: EngineEdit; readonly result: TextEditResult }[];
  readonly skipped: readonly ReplaceSkip[];
  /** Matches left as they are, per reason. */
  readonly skippedMatches: Readonly<Partial<Record<ReplaceSkipReason, number>>>;
}

/**
 * Replaces every match of `query` on the given pages by `replacement`. A match already equal
 * to the replacement is not a change: a run with no other match is left alone and recorded
 * nowhere, neither edited nor skipped. Stops between runs when `signal` aborts (the edits made
 * so far are in the report). Rejects only when the engine cannot locate a page's runs.
 */
export async function replaceAll(
  pages: TextEditPages,
  targets: readonly PageTarget[],
  query: string,
  replacement: string,
  options: ReplaceOptions,
  signal?: AbortSignal,
): Promise<ReplaceReport> {
  let replaced = 0;
  const edits: { edit: EngineEdit; result: TextEditResult }[] = [];
  const skipped: ReplaceSkip[] = [];
  const skippedMatches: Partial<Record<ReplaceSkipReason, number>> = {};
  const report = (): ReplaceReport => ({ replaced, edits, skipped, skippedMatches });
  const editor = await pages.engine.textEditor();
  for (const { source, pageIndex } of targets) {
    const runs = await pages.pageRuns(source, pageIndex);
    const planned = runs
      .map((run, runIndex) => ({
        run,
        runIndex,
        matches: matchesIn(run.text, query, options).filter(
          (m) => run.text.slice(m.start, m.end) !== replacement,
        ),
      }))
      .filter((p) => p.matches.length > 0)
      .reverse();
    for (const { run, runIndex, matches } of planned) {
      if (signal?.aborted) return report();
      const skip = (reason: ReplaceSkipReason) => {
        skipped.push({ source, pageIndex, run, runIndex, matches, reason });
        skippedMatches[reason] = (skippedMatches[reason] ?? 0) + matches.length;
      };
      const blocker = blockerOfRun(run);
      if (blocker) {
        skip(blocker);
        continue;
      }
      let next = '';
      let at = 0;
      for (const m of matches) {
        next += run.text.slice(at, m.start) + replacement;
        at = m.end;
      }
      next += run.text.slice(at);
      const range = editRange(run, next);
      if (!range) continue;
      let check;
      try {
        check = await editor.checkEditability({ run, ...range });
      } catch (error) {
        skip(textEditFailureReason(error) ?? 'failed');
        continue;
      }
      const verdict = verdictOf(check);
      if (verdict.kind === 'refused') {
        skip(verdict.reason);
        continue;
      }
      if (verdict.kind === 'fallback' && !options.allowFallback) {
        skip('fallback');
        continue;
      }
      if (!fitStateOf(check)?.fits) {
        skip('does-not-fit');
        continue;
      }
      const tier = options.allowFallback ? 'auto' : 2;
      const applied = await applyRunEdit(pages.engine, run, range, 'keep', tier);
      if (!applied.ok) {
        skip(applied.reason ?? 'failed');
        continue;
      }
      replaced += matches.length;
      edits.push({ edit: applied.edit, result: applied.result });
    }
  }
  return report();
}
