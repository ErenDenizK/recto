/**
 * Find and replace across a document (roadmap phase 4). The old app had Find (viewer/search.ts,
 * the engine's `search`) but no replace, so this is new logic built on the run editor: a match
 * is found inside one located run, and every run holding matches gets one `text.edit` that
 * replaces them all (`editRange`: whole words, tier `auto`), verified by read-back like a
 * typed edit.
 *
 * - **Order.** A page's runs are read once and edited from the last to the first in text-page
 *   order: an edit splits only its own run's object, so the runs before it keep their
 *   references (a reference that went stale anyway is skipped as `stale-run`).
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

/** A source page of the document, in the document's order. */
export interface PageTarget {
  readonly source: SourceId;
  readonly pageIndex: number;
}

export interface TextMatch extends PageTarget {
  readonly run: LocatedRun;
  /** UTF-16 offsets in `run.text`. */
  readonly start: number;
  readonly end: number;
}

/**
 * Lower-cases without changing the length, so an index in the folded text is an index in the
 * original (the old app's `fold`, viewer/search.ts): `toLocaleLowerCase` turns the Turkish İ
 * into "i" and a combining dot. İ folds to plain i, as Find matches it; the dotless ı does not
 * match I.
 */
function fold(text: string): string {
  let out = '';
  for (const ch of text) {
    const lower = ch === 'İ' ? 'i' : ch.toLowerCase();
    out += lower.length === ch.length ? lower : ch;
  }
  return out;
}

const WORD = /[\p{L}\p{N}]/u;

/** The matches of `query` in `text`, not overlapping, left to right. */
export function matchesIn(
  text: string,
  query: string,
  options: FindOptions,
): { start: number; end: number }[] {
  if (query === '') return [];
  const haystack = options.matchCase ? text : fold(text);
  const needle = options.matchCase ? query : fold(query);
  const out: { start: number; end: number }[] = [];
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return out;
    const end = at + needle.length;
    const bounded = !WORD.test(text[at - 1] ?? ' ') && !WORD.test(text[end] ?? ' ');
    if (!options.wholeWord || bounded) {
      out.push({ start: at, end });
      from = end;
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
export type ReplaceSkipReason = TextRefusal | TextEditFailure | 'does-not-fit' | 'failed';

export interface ReplaceSkip extends PageTarget {
  /** The run's text, and how many matches it holds. */
  readonly text: string;
  readonly count: number;
  readonly reason: ReplaceSkipReason;
}

export interface ReplaceReport {
  /** Matches replaced. */
  readonly replaced: number;
  /** One record per edited run, in the order applied (for history and undo, as `apply.ts`). */
  readonly edits: readonly { readonly edit: EngineEdit; readonly result: TextEditResult }[];
  readonly skipped: readonly ReplaceSkip[];
}

/**
 * Replaces every match of `query` on the given pages by `replacement`. Stops between runs
 * when `signal` aborts (the edits made so far are in the report). Rejects only when the
 * engine cannot locate a page's runs.
 */
export async function replaceAll(
  pages: TextEditPages,
  targets: readonly PageTarget[],
  query: string,
  replacement: string,
  options: FindOptions,
  signal?: AbortSignal,
): Promise<ReplaceReport> {
  let replaced = 0;
  const edits: { edit: EngineEdit; result: TextEditResult }[] = [];
  const skipped: ReplaceSkip[] = [];
  const editor = await pages.engine.textEditor();
  for (const { source, pageIndex } of targets) {
    const runs = await pages.pageRuns(source, pageIndex);
    const planned = runs
      .map((run) => ({ run, matches: matchesIn(run.text, query, options) }))
      .filter((p) => p.matches.length > 0)
      .reverse();
    for (const { run, matches } of planned) {
      if (signal?.aborted) return { replaced, edits, skipped };
      const skip = (reason: ReplaceSkipReason) =>
        skipped.push({ source, pageIndex, text: run.text, count: matches.length, reason });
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
      if (!fitStateOf(check)?.fits) {
        skip('does-not-fit');
        continue;
      }
      const applied = await applyRunEdit(pages.engine, run, range, 'keep');
      if (!applied.ok) {
        skip(applied.reason ?? 'failed');
        continue;
      }
      replaced += matches.length;
      edits.push({ edit: applied.edit, result: applied.result });
    }
  }
  return { replaced, edits, skipped };
}
