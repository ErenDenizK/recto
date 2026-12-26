/**
 * Replace, written (DSN-182, TXT-34): find's matches handed to the text core, and what is said of
 * it. It loads with the first press (`replacing.ts`), as only it needs the text core here.
 *
 * - **One.** The match in view is written and the ring goes on to the next, chosen by its order on
 *   the page and not by its place, as the line has moved. Success says nothing: the eye sees it.
 * - **All.** From the page being read to the end, then on from the first. A mark goes as its word is
 *   written, so find's own count is the progress; the reader stays where it is.
 * - **Said.** The offer's line (DSN-146): how many were replaced and how many were left, with Undo.
 *   What is left stays marked, and Replace on such a match says why.
 */
import { whenIdle } from '@pdf-editor/app-core/annotations';
import {
  type DocumentHit,
  dropHits,
  normalizeQuery,
  revealHit,
  runSearch,
  searchStore,
  selectHit,
} from '@pdf-editor/app-core/search';
import {
  type LeftHit,
  matchesIn,
  replaceHits,
  type ReplaceHit,
  type ReplaceOutcome,
} from '@pdf-editor/app-core/text-edit';
import { viewStore } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';

import { offers } from '../app/offer';
import { finishEditing, step, textPages } from '../edit/state';
import { noteWords } from '../edit/words';
import { getLocale, m } from '../i18n';
import { didNotLoad, sayMissing } from '../offline/missing';
import { type Job, keepCount } from './replacing';

interface Hit extends ReplaceHit {
  readonly of: DocumentHit;
}

const documentNow = () => activeDocument(workspaceStore.getState().workspace);
const presentNow = () => workspaceStore.getState().history.present;

/** Find's hits where they lie in their files. */
function placed(hits: readonly DocumentHit[]): Hit[] {
  const pages = new Map(documentNow()?.pages.map((page) => [page.id, page.ref]));
  return hits.flatMap((of) => {
    const ref = pages.get(of.pageId);
    return ref?.kind === 'source'
      ? [{ source: ref.source, pageIndex: ref.index, rects: of.rects, of }]
      : [];
  });
}

/** Resolves once the search has ended, or, for one match, once there is one; or once stopped. */
function searched(one: boolean, signal: AbortSignal): Promise<void> {
  const there = () => {
    const { status, current } = searchStore.getState();
    return signal.aborted || status !== 'searching' || (one && current >= 0);
  };
  return new Promise((resolve) => {
    if (there()) {
      resolve();
      return;
    }
    const look = () => {
      if (!there()) return;
      stop();
      signal.removeEventListener('abort', look);
      resolve();
    };
    const stop = searchStore.subscribe(look);
    signal.addEventListener('abort', look);
  });
}

/** Leaves what is open and waits for the pages and the search to say the same; false if it stays. */
async function ready(one: boolean, signal: AbortSignal): Promise<boolean> {
  offers.end();
  if (!(await finishEditing())) return false;
  await whenIdle();
  await searched(one, signal);
  if (signal.aborted) return false;
  if (!searchStore.getState().near) return true;
  say(m.replace_near());
  return false;
}

/** One line, for a moment. */
const say = (text: string) => offers.make({ text, end: () => undefined });

/** One line with the way back: this very step's undo, until another step is made or undone. */
function offerBack(text: string): void {
  const made = presentNow();
  const stop = workspaceStore.subscribe(({ history }) => {
    if (history.present !== made) offers.end();
  });
  offers.make({
    text,
    undo: () => {
      stop();
      void step('undo');
    },
    end: stop,
  });
}

/** The letters named in a line, at most. */
const NAMED = 5;

/** Why a match was left as it was. */
function why({ reason, missing }: LeftHit<Hit>): string {
  switch (reason) {
    case 'design':
      return m.replace_why_design();
    case 'scan':
      return m.replace_why_scan();
    case 'room':
      return m.replace_why_room();
    case 'letters':
      return m.replace_why_letters({
        chars: new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(
          missing.slice(0, NAMED),
        ),
      });
    case 'across':
      return m.replace_why_across();
    case 'fixed':
      return m.replace_why_fixed();
    case 'failed':
      return m.replace_why_failed();
  }
}

/** What is said when nothing was replaced; false when something was. */
function saidNothingDone(outcome: ReplaceOutcome<Hit>): boolean {
  if (outcome.interrupted) say(m.replace_interrupted());
  else if (outcome.replaced > 0) return false;
  else if (outcome.error !== undefined && didNotLoad(outcome.error)) sayMissing(outcome.error);
  else if (outcome.left.length > 1)
    say(m.replace_done_left({ count: 0, left: outcome.left.length }));
  else if (outcome.left[0]) say(m.replace_refused({ reason: why(outcome.left[0]) }));
  else if (outcome.already > 0) say(m.replace_same());
  return true;
}

/** Searches again for `query`, exactly, unless find has closed or asks for something else. */
function searchAgain(query: string, from?: number): boolean {
  const { query: asked, status, hits, current } = searchStore.getState();
  if (asked !== query || status === 'idle') return false;
  keepCount({ current, count: hits.length }, () => runSearch(from, true));
  return true;
}

/** Replaces the match in view, then shows the next; whether it did. */
export async function one({ words, signal, writing }: Job): Promise<boolean> {
  if (!(await ready(true, signal))) return false;
  const { query, matchCase, wholeWord, hits, current } = searchStore.getState();
  const was = hits[current];
  const target = was && placed([was])[0];
  if (!target) return false;
  revealHit(selectHit(current));
  const before = hits.slice(0, current).filter((hit) => hit.pageId === was.pageId).length;
  writing();
  const options = { matchCase, wholeWord };
  const outcome = await replaceHits(textPages(), [target], query, words, options, {
    label: m.replace_history(),
  });
  if (saidNothingDone(outcome)) return false;
  // The words may hold the query themselves ("Acme" in "Acme Ltd"): those are passed.
  const passed = before + matchesIn(words, normalizeQuery(query), options).length;
  if (searchAgain(query, was.pageIndex)) showNext(was, passed);
  const [face] = outcome.set;
  if (face) offerBack(noteWords({ kind: 'fallback', ...face }).message);
  return true;
}

/** Once the search has it, shows the match `passed` further on `was`'s page, else the next after. */
function showNext(was: DocumentHit, passed: number): void {
  const look = () => {
    const { hits, status } = searchStore.getState();
    // The search reads that page first, so its matches come together, before any other's.
    const own = hits.flatMap((hit, i) => (hit.pageId === was.pageId ? [i] : []));
    const later = hits.findIndex((hit) => hit.pageIndex > was.pageIndex);
    const next = own[passed] ?? (later >= 0 ? later : status === 'searching' ? -1 : 0);
    if (next < 0) return;
    stop();
    revealHit(selectHit(next));
  };
  const stop = searchStore.subscribe(look);
}

/** Replaces every match, and says how it went; whether it replaced any. */
export async function all({ words, signal, writing }: Job): Promise<boolean> {
  if (!(await ready(false, signal))) return false;
  const { query, matchCase, wholeWord, hits } = searchStore.getState();
  const reading = viewStore.getState().currentPage;
  const doc = documentNow()?.id;
  const targets = placed([
    ...hits.filter((hit) => hit.pageIndex >= reading),
    ...hits.filter((hit) => hit.pageIndex < reading),
  ]);
  if (targets.length === 0) return false;
  writing();
  // An undo pressed meanwhile takes it all back: nothing more is written for it to take.
  const stopped = new AbortController();
  const from = presentNow();
  const watch = workspaceStore.subscribe(({ history }) => {
    if (history.present !== from) stopped.abort();
  });
  const outcome = await replaceHits(
    textPages(),
    targets,
    query,
    words,
    { matchCase, wholeWord },
    {
      label: m.replace_history(),
      signal: AbortSignal.any([signal, stopped.signal]),
      written: (those) => dropHits(those.map((hit) => hit.of)),
    },
  ).finally(watch);
  searchAgain(query);
  if (documentNow()?.id !== doc) return false;
  if (saidNothingDone(outcome)) return false;
  const { replaced: count, left, set } = outcome;
  const how = outcome.stopped
    ? m.replace_stopped({ count })
    : left.length > 0
      ? m.replace_done_left({ count, left: left.length })
      : m.replace_done({ count });
  offerBack(set.length > 0 ? `${how} ${m.replace_other_font()}` : how);
  return true;
}
