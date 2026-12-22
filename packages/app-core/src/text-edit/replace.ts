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
 * - **History.** The whole replacement is one action of the edit runner and one history entry
 *   (`replace:<matches>`, worded by the app): one undo takes every run back, and a closed
 *   document brought back or a restored session replays them all. When the history moves while
 *   it runs (an undo meanwhile), every run it wrote is taken back and reported as `failed`.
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

import { noteExecuted, runAction } from '../annotations/edit-runner';
import { caseFold } from '../case-fold';
import { applyRunEdit } from './apply';
import { blockerOfRun, editRange, fitStateOf, type TextRefusal, verdictOf } from './model';
import type { TextEditPages } from './pages';

// The fold lives in the core's shared module; text-edit keeps exporting it for its callers.
export { type CaseFold, caseFold } from '../case-fold';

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

/** A letter, digit or combining mark: part of a word for `wholeWord`. */
const WORD = /[\p{L}\p{N}\p{M}]/u;

/** The matches of `query` in `text`, not overlapping, left to right. */
export function matchesIn(text: string, query: string, options: FindOptions): MatchSpan[] {
  if (query === '') return [];
  const hay = caseFold(text, options.matchCase);
  const needle = caseFold(query, options.matchCase);
  const { offsets } = hay;
  const out: MatchSpan[] = [];
  let from = 0;
  for (;;) {
    const a = hay.plain.indexOf(needle.plain, from);
    const b = hay.turkish.indexOf(needle.turkish, from);
    const at = a < 0 ? b : b < 0 ? a : Math.min(a, b);
    if (at < 0) return out;
    // `offsets` has an entry for every index of the fold and its end. A match that ends inside
    // a letter the fold composed takes the rest of it, so no mark is left behind.
    let stop = at + needle.plain.length;
    while (stop < offsets.length - 1 && offsets[stop] === offsets[stop - 1]) stop += 1;
    const start = offsets[at] ?? text.length;
    const end = offsets[stop] ?? text.length;
    const bounded = !WORD.test(text[start - 1] ?? ' ') && !WORD.test(text[end] ?? ' ');
    if (!options.wholeWord || bounded) {
      out.push({ start, end });
      from = stop;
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
  /** One record per edited run, in the order applied: the history entry's edits. */
  readonly edits: readonly { readonly edit: EngineEdit; readonly result: TextEditResult }[];
  readonly skipped: readonly ReplaceSkip[];
  /** Matches left as they are, per reason. */
  readonly skippedMatches: Readonly<Partial<Record<ReplaceSkipReason, number>>>;
}

/**
 * Replaces every match of `query` on the given pages by `replacement`. A match already equal
 * to the replacement is not a change: a run with no other match is left alone and recorded
 * nowhere, neither edited nor skipped. Stops between runs when `signal` aborts (the edits made
 * so far are in the report and the history). Rejects only when the engine cannot locate a
 * page's runs; what was written by then is taken back.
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
  const written: Omit<ReplaceSkip, 'reason'>[] = [];
  const committed = await runAction(async () => {
    const editor = await pages.engine.textEditor();
    pages: for (const { source, pageIndex } of targets) {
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
        if (signal?.aborted) break pages;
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
        noteExecuted(applied.edit);
        replaced += matches.length;
        edits.push({ edit: applied.edit, result: applied.result });
        written.push({ source, pageIndex, run, runIndex, matches });
      }
    }
    return { edits: edits.map((e) => e.edit), label: `replace:${String(replaced)}`, value: true };
    // What each run becomes is known only as the engine takes it.
  }, 'untold');
  if (committed === true || edits.length === 0) return { replaced, edits, skipped, skippedMatches };
  // The history moved while it ran: the runner took every run back.
  for (const run of written) skipped.push({ ...run, reason: 'failed' });
  skippedMatches.failed = (skippedMatches.failed ?? 0) + replaced;
  return { replaced: 0, edits: [], skipped, skippedMatches };
}
