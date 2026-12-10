/**
 * The zoom a document was last read at, per document fingerprint, beside the page that
 * app-core's navigation remembers (`rememberPosition`, which keeps the page only): coming back
 * to a file brings back both. A stand-in until the core's remembered position carries the zoom;
 * it lives under its own `recto2:` key and is cleared with `forgetZooms`.
 */
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import type { FitMode } from '@pdf-editor/app-core/viewer';

export const ZOOMS_KEY = `${STORAGE_PREFIX}reader:zooms:v1`;
const MAX_ZOOMS = 50;

/** A remembered zoom: a fit that follows the window, or a fixed zoom. */
export interface RememberedZoom {
  readonly zoom: number;
  readonly fit: FitMode | null;
}

interface Stored extends RememberedZoom {
  readonly at: number;
}

function read(): Record<string, Stored> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(ZOOMS_KEY) ?? '{}');
    if (typeof raw !== 'object' || raw === null) return {};
    const out: Record<string, Stored> = {};
    for (const [key, value] of Object.entries(raw as Record<string, Partial<Stored>>)) {
      if (
        typeof value?.zoom === 'number' &&
        Number.isFinite(value.zoom) &&
        value.zoom > 0 &&
        (value.fit === null || value.fit === 'width' || value.fit === 'page') &&
        typeof value.at === 'number'
      ) {
        out[key] = { zoom: value.zoom, fit: value.fit, at: value.at };
      }
    }
    return out;
  } catch {
    // Unavailable or damaged storage: nothing remembered.
    return {};
  }
}

/** The zoom the document with this fingerprint was last read at, if remembered. */
export function recallZoom(fingerprint: string): RememberedZoom | undefined {
  const stored = read()[fingerprint];
  return stored === undefined ? undefined : { zoom: stored.zoom, fit: stored.fit };
}

/** Remembers the zoom (keeps the most recent `MAX_ZOOMS` documents). */
export function rememberZoom(fingerprint: string, zoom: RememberedZoom, now = Date.now()): void {
  const zooms = read();
  const known = zooms[fingerprint];
  if (known?.zoom === zoom.zoom && known.fit === zoom.fit) return;
  zooms[fingerprint] = { ...zoom, at: now };
  const kept = Object.entries(zooms)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_ZOOMS);
  try {
    localStorage.setItem(ZOOMS_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Not remembered; reading goes on.
  }
}

/** Forgets every remembered zoom (the person clears what the app keeps about their files). */
export function forgetZooms(): void {
  try {
    localStorage.removeItem(ZOOMS_KEY);
  } catch {
    // Unavailable storage holds nothing of ours.
  }
}
