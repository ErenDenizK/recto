/**
 * Page navigation helpers: relative and absolute page moves (composing while a scroll is in
 * flight), go-to input parsing (numbers and page labels) and the remembered reading position
 * (page and zoom) per document fingerprint. Moves write the view store (`view-store.ts`); the
 * document they move in defaults to the reader's active one (`reader.ts`).
 */
import { effectiveLabel, type VirtualDocument, type Workspace } from '@pdf-editor/document-model';

import { STORAGE_PREFIX } from '../index';
import { documentReader } from './reader';
import { readJson, removeKey, writeJson } from './safe-storage';
import { type FitMode, type ScrollMotion, viewStore } from './view-store';

// ---------------------------------------------------------------------------
// Moving between pages
// ---------------------------------------------------------------------------

const activeDocument = () => documentReader().activeDocument();

/**
 * The page relative moves start from: where a programmatic scroll in flight is heading
 * (`navTarget`, cleared by ReadView when the scroll settles or the user scrolls), else the
 * page in view. Two quick presses of `[` therefore compose even before the first scroll has
 * produced a scroll event (Firefox, WebKit).
 */
export function navigationBase(): number {
  const { navTarget, currentPage } = viewStore.getState();
  return navTarget ?? currentPage;
}

/**
 * Scrolls to page `index` (clamped) and records it as the navigation target. Returns the
 * index targeted, or undefined without pages. `motion` is how the page view gets there
 * (`ScrollRequest.motion`): a jump highlights the page it lands on, a step does not.
 */
export function goToPageIndex(
  index: number,
  doc: VirtualDocument | undefined = activeDocument(),
  motion: ScrollMotion = 'jump',
): number | undefined {
  if (!doc || doc.pages.length === 0) return undefined;
  const target = Math.min(doc.pages.length - 1, Math.max(0, Math.trunc(index)));
  const page = doc.pages[target];
  if (!page) return undefined;
  const view = viewStore.getState();
  view.setNavTarget(target);
  view.scrollToPage(page.id, { motion });
  return target;
}

/** Next (+1) or previous (-1) page, or spread in two-up, from `navigationBase()`. */
export function stepPage(
  direction: 1 | -1,
  doc: VirtualDocument | undefined = activeDocument(),
): number | undefined {
  const { layout } = viewStore.getState();
  const base = navigationBase();
  const step = layout === 'two-up' ? 2 : 1;
  const start = layout === 'two-up' ? base - (base % 2) : base;
  return goToPageIndex(start + direction * step, doc, 'step');
}

export function previousPage(doc?: VirtualDocument): number | undefined {
  return stepPage(-1, doc);
}

export function nextPage(doc?: VirtualDocument): number | undefined {
  return stepPage(1, doc);
}

// ---------------------------------------------------------------------------
// Go to page
// ---------------------------------------------------------------------------

export type GoToTarget =
  | { readonly kind: 'page'; readonly index: number; readonly via: 'label' | 'number' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'empty' };

/**
 * Resolves what the user typed in "Go to page" against the document's effective labels.
 *
 * - An exact label wins ("iv", "A-1", and "1" when the body is labelled 1, 2, …), then a
 *   case-insensitive label match.
 * - Otherwise a positive integer is the physical page number.
 * - A leading `#` forces the physical number ("#1" is always the first sheet).
 */
export function parseGoTo(input: string, labels: readonly string[]): GoToTarget {
  const text = input.trim();
  if (text === '') return { kind: 'empty' };
  const count = labels.length;
  const physical = (raw: string): GoToTarget => {
    if (!/^\d+$/.test(raw)) return { kind: 'invalid' };
    const n = Number(raw);
    return n >= 1 && n <= count
      ? { kind: 'page', index: n - 1, via: 'number' }
      : { kind: 'invalid' };
  };
  if (text.startsWith('#')) return physical(text.slice(1).trim());
  const exact = labels.indexOf(text);
  if (exact >= 0) return { kind: 'page', index: exact, via: 'label' };
  const lower = text.toLocaleLowerCase();
  const loose = labels.findIndex((label) => label.toLocaleLowerCase() === lower);
  if (loose >= 0) return { kind: 'page', index: loose, via: 'label' };
  return physical(text);
}

/** Effective label of every page (model rules: explicit ranges, authored, position). */
export function documentLabels(ws: Workspace, doc: VirtualDocument): string[] {
  return doc.pages.map((_, index) => {
    try {
      return effectiveLabel(ws, doc, index);
    } catch {
      return String(index + 1);
    }
  });
}

/** True when some label differs from the plain page number (show labels in the UI). */
export function hasCustomLabels(labels: readonly string[]): boolean {
  return labels.some((label, i) => label !== String(i + 1));
}

// ---------------------------------------------------------------------------
// Remembered position
// ---------------------------------------------------------------------------

/**
 * Remembered reading positions, per document fingerprint (see `rememberPosition`). The zoom
 * joined the page here from the reader's own key (`OLD_ZOOMS_KEY`, a preview build's), which
 * is not read: a zoom kept there is simply not brought back, and forgetting removes it.
 */
export const POSITIONS_KEY = `${STORAGE_PREFIX}viewer:positions:v1`;
/** The reader's zooms of a preview build, before they joined the positions; only ever removed. */
export const OLD_ZOOMS_KEY = `${STORAGE_PREFIX}reader:zooms:v1`;
const MAX_POSITIONS = 50;

/** The zoom a document was read at: a fit that follows the window, or a zoom of its own. */
export interface RememberedZoom {
  readonly zoom: number;
  readonly fit: FitMode | null;
}

/** Where a document was left: its page, and the zoom once a view noted one. */
export interface RememberedPosition {
  readonly page: number;
  readonly zoom?: RememberedZoom;
}

interface StoredPosition extends RememberedPosition {
  readonly at: number;
}

/** Identity of a document's content across sessions: its sources' fingerprints. */
export function documentFingerprint(ws: Workspace, doc: VirtualDocument): string | undefined {
  const prints = new Set<string>();
  for (const page of doc.pages) {
    if (page.ref.kind !== 'source') continue;
    const print = ws.sources[page.ref.source]?.fingerprint;
    if (print) prints.add(print);
  }
  if (prints.size === 0) return undefined;
  return [...prints].sort().join('+');
}

function zoomOf(value: unknown): RememberedZoom | undefined {
  const v = value as Partial<RememberedZoom> | null | undefined;
  if (
    typeof v?.zoom !== 'number' ||
    !Number.isFinite(v.zoom) ||
    v.zoom <= 0 ||
    !(v.fit === null || v.fit === 'width' || v.fit === 'page')
  ) {
    return undefined;
  }
  return { zoom: v.zoom, fit: v.fit };
}

function readPositions(): Record<string, StoredPosition> {
  const raw = readJson(POSITIONS_KEY);
  if (typeof raw !== 'object' || raw === null) return {};
  const out: Record<string, StoredPosition> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const v = value as Partial<StoredPosition> | null;
    if (
      v &&
      typeof v.page === 'number' &&
      Number.isInteger(v.page) &&
      v.page >= 0 &&
      typeof v.at === 'number'
    ) {
      const zoom = zoomOf(v.zoom);
      out[key] = { page: v.page, ...(zoom === undefined ? {} : { zoom }), at: v.at };
    }
  }
  return out;
}

/** Where the document with this fingerprint was left, if remembered. */
export function recallPosition(fingerprint: string): RememberedPosition | undefined {
  const stored = readPositions()[fingerprint];
  if (stored === undefined) return undefined;
  return stored.zoom === undefined
    ? { page: stored.page }
    : { page: stored.page, zoom: stored.zoom };
}

/**
 * Remembers where a document was left (keeps the most recent MAX_POSITIONS documents). Without
 * a zoom (a session restore knows the page only), the zoom remembered before is kept.
 */
export function rememberPosition(
  fingerprint: string,
  position: RememberedPosition,
  now = Date.now(),
): void {
  const positions = readPositions();
  const known = positions[fingerprint];
  const zoom = position.zoom ?? known?.zoom;
  if (
    known?.page === position.page &&
    known.zoom?.zoom === zoom?.zoom &&
    known.zoom?.fit === zoom?.fit
  ) {
    return;
  }
  positions[fingerprint] = {
    page: position.page,
    ...(zoom === undefined ? {} : { zoom }),
    at: now,
  };
  const kept = Object.entries(positions)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_POSITIONS);
  writeJson(POSITIONS_KEY, Object.fromEntries(kept));
}

/** Forgets every remembered position (the person clears what the app keeps about their files). */
export function forgetPositions(): void {
  removeKey(POSITIONS_KEY);
  removeKey(OLD_ZOOMS_KEY);
}
