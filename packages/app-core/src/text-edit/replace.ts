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
 * - **Whose button.** Find's own Replace is `replace-hits.ts`: from Find's matches, by paragraph,
 *   another face allowed and said (TXT-34). This one goes run by run and flows nothing.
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
import { applyRunEdit } from './apply';
import { type FindOptions, matchesIn, type MatchSpan } from './matches';
import {
  blockerOfRun,
  editRange,
  fitStateOf,
  type TextRefusal,
  type TextVerdict,
  verdictOf,
} from './model';
import type { TextEditPages } from './pages';

// The fold lives in the core's shared module; text-edit keeps exporting it for its callers.
export { type CaseFold, caseFold } from '../case-fold';
export { type FindOptions, matchesIn, type MatchSpan } from './matches';

export interface ReplaceOptions extends FindOptions {
  /** Also replace in runs whose new text needs a bundled face or leaves its form. */
  readonly allowFallback?: boolean;
}

/** A source page of the document, in the document's order. */
export interface PageTarget {
  readonly source: SourceId;
  readonly pageIndex: number;
}

export interface TextMatch extends PageTarget, MatchSpan {
  readonly run: LocatedRun;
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

/** What replacing in one run gave: the edit as applied, or why nothing was written. */
export type RunReplaced =
  | {
      readonly ok: true;
      readonly edit: EngineEdit;
      readonly result: TextEditResult;
      readonly verdict: TextVerdict;
    }
  | {
      readonly ok: false;
      readonly reason: ReplaceSkipReason;
      readonly missing: readonly string[];
      readonly error?: unknown;
    };

/**
 * Replaces the `matches` of one located run by `replacement` in one edit, where the run can be
 * edited, its new text fits its line and, without `allowFallback`, its own font takes it; undefined
 * when that changes nothing. Inside a running action only: its caller notes the edit
 * (`noteExecuted`).
 */
export async function replaceInRun(
  pages: TextEditPages,
  run: LocatedRun,
  matches: readonly MatchSpan[],
  replacement: string,
  allowFallback: boolean,
): Promise<RunReplaced | undefined> {
  const no = (reason: ReplaceSkipReason, missing: readonly string[] = [], error?: unknown) =>
    ({ ok: false, reason, missing, error }) as const;
  const blocker = blockerOfRun(run);
  if (blocker) return no(blocker);
  let next = '';
  let at = 0;
  for (const m of matches) {
    next += run.text.slice(at, m.start) + replacement;
    at = m.end;
  }
  next += run.text.slice(at);
  const range = editRange(run, next);
  if (!range) return undefined;
  let check;
  try {
    check = await (await pages.engine.textEditor()).checkEditability({ run, ...range });
  } catch (error) {
    return no(textEditFailureReason(error) ?? 'failed', [], error);
  }
  const verdict = verdictOf(check);
  if (verdict.kind === 'refused') return no(verdict.reason, verdict.missing);
  if (verdict.kind === 'fallback' && !allowFallback) return no('fallback');
  if (!fitStateOf(check)?.fits) return no('does-not-fit');
  const tier = allowFallback ? 'auto' : 2;
  const applied = await applyRunEdit(pages.engine, run, range, 'keep', tier);
  if (!applied.ok) return no(applied.reason ?? 'failed', [], applied.error);
  return { ok: true, edit: applied.edit, result: applied.result, verdict };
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
        const applied = await replaceInRun(
          pages,
          run,
          matches,
          replacement,
          options.allowFallback === true,
        );
        if (applied === undefined) continue;
        if (!applied.ok) {
          skip(applied.reason);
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
