/**
 * State of the annotation tools without their interface: the annotations of loaded pages (read
 * from the engine, with the ids the edit log uses), the selected annotations, the styles new
 * marks get, and the author stamped on what the person writes.
 *
 * Content lives in the engine; this is a cache. Pages reload after every engine edit that
 * touches them (edit runner `onPagesChanged`), except where the edit told the store what it
 * wrote (`patchAfterEdit`, a pen burst append: craft spec §5.3 item 8): the annotation is then
 * replaced in place, without listing the page again.
 *
 * Tool styles follow one rule (experience-redesign spec §6.3): `applyStyle` (actions.ts) edits
 * the selection when there is one, else the armed tool's style (`setStyle`), which persists per
 * device (`TOOL_STYLES_STORAGE_KEY`, cleared by `forgetToolStyles`). Recolouring a selection
 * never changes a tool. The pen's style is its armed preset, in the ink core's pen store.
 *
 * Ported from the old app's `annotations/annotation-store.ts` without the lasso's path
 * selection and the pending stamp (both Later), the pen presets (the ink core's `createPenStore`)
 * and the in-place editors' drafts (the interface's). The author is given by the app
 * (`setAuthor`); the store does not keep it on the device.
 */
import type { EngineEdit, PageId, SourceId } from '@pdf-editor/document-model';
import type { Annotation } from '@pdf-editor/engine';
import { createStore } from 'zustand/vanilla';

import { type EngineService, getEngineService } from '../engine';
import { STORAGE_PREFIX } from '../index';
import { INK, TINT } from '../ink/palette';
import { readJson, removeKey, writeJson } from '../viewer/safe-storage';
import { appliedEdits, onPagesChanged, readAnnotations } from './edit-runner';

/** Tool styles, per device (spec §6.3, §9), with the version of their shape. */
export const TOOL_STYLES_STORAGE_KEY = `${STORAGE_PREFIX}ui:tool-styles:v2`;

/** The tools with a remembered style; the pen and the Highlighter draw with their preset. */
export type StyleGroup = 'highlight' | 'underline' | 'strikeout' | 'shape' | 'text' | 'note';

export interface ToolStyle {
  readonly color: string;
  readonly opacity: number;
  readonly strokeWidth: number;
  readonly fontSize: number;
}

const base: ToolStyle = { color: INK.red, opacity: 1, strokeWidth: 2, fontSize: 12 };

/** Colours from the one palette (craft spec §6). */
export const DEFAULT_STYLES: Readonly<Record<StyleGroup, ToolStyle>> = {
  highlight: { ...base, color: TINT.yellow },
  underline: { ...base, color: INK.blue },
  strikeout: { ...base, color: INK.red },
  shape: { ...base, color: INK.red },
  text: { ...base, color: INK.black },
  note: { ...base, color: TINT.yellow },
};

/** Accepted ranges of stored style values (the pen's range of spec §6.2 for widths). */
export const STYLE_LIMITS = {
  opacity: { min: 0.1, max: 1 },
  strokeWidth: { min: 0.25, max: 24 },
  fontSize: { min: 4, max: 144 },
} as const;

const STYLE_GROUPS = Object.keys(DEFAULT_STYLES) as StyleGroup[];

/** The style with only valid fields of `patch` applied (colours as #RRGGBB, numbers clamped). */
function validStyle(current: ToolStyle, patch: unknown): ToolStyle {
  if (typeof patch !== 'object' || patch === null) return current;
  const p = patch as Record<string, unknown>;
  const number = (x: unknown, range: { min: number; max: number }, fallback: number) =>
    typeof x === 'number' && Number.isFinite(x)
      ? Math.min(range.max, Math.max(range.min, x))
      : fallback;
  return {
    color:
      typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color)
        ? p.color.toUpperCase()
        : current.color,
    opacity: number(p.opacity, STYLE_LIMITS.opacity, current.opacity),
    strokeWidth: number(p.strokeWidth, STYLE_LIMITS.strokeWidth, current.strokeWidth),
    fontSize: number(p.fontSize, STYLE_LIMITS.fontSize, current.fontSize),
  };
}

/**
 * Reads stored tool styles field by field: an unknown version, group or value keeps the
 * default for that field only.
 */
export function parseToolStyles(value: unknown): Readonly<Record<StyleGroup, ToolStyle>> {
  if (typeof value !== 'object' || value === null) return DEFAULT_STYLES;
  const v = value as { v?: unknown; styles?: unknown };
  if (v.v !== 2 || typeof v.styles !== 'object' || v.styles === null) return DEFAULT_STYLES;
  const stored = v.styles as Record<string, unknown>;
  return Object.fromEntries(
    STYLE_GROUPS.map((group) => [group, validStyle(DEFAULT_STYLES[group], stored[group])]),
  ) as Record<StyleGroup, ToolStyle>;
}

/** Where an annotation lives: the source page, and the document page showing it. */
export interface PageTarget {
  readonly source: SourceId;
  readonly pageIndex: number;
  readonly pageId: PageId;
  /** 1-based position in the active document (history labels). */
  readonly position: number;
}

export interface AnnotationSelection extends PageTarget {
  readonly ids: readonly string[];
}

export interface PageEntry {
  readonly annotations: readonly Annotation[];
  readonly loaded: boolean;
}

export interface AnnotationState {
  readonly pages: Readonly<Record<string, PageEntry>>;
  readonly selection: AnnotationSelection | null;
  readonly styles: Readonly<Record<StyleGroup, ToolStyle>>;
  /** The person picked a text colour this session (TXT-23): the page never overrides it. */
  readonly textColorChosen: boolean;
  /** Stamped on every mark the person makes or changes; empty: none. */
  readonly author: string;

  /** Loads a page's annotations unless they are loaded or loading. */
  ensurePage: (source: SourceId, pageIndex: number) => void;
  reloadPage: (source: SourceId, pageIndex: number) => Promise<void>;
  select: (selection: AnnotationSelection | null) => void;
  /** Changes the style new marks of `group` get, and remembers it on this device. */
  setStyle: (group: StyleGroup, patch: Partial<ToolStyle>) => void;
  /** The name stamped on marks (the app's setting), at most 200 characters. */
  setAuthor: (author: string) => void;
  /** Forgets the stored tool styles on this device: the defaults again. */
  forgetToolStyles: () => void;
}

export function pageKey(source: SourceId, pageIndex: number): string {
  return `${source}:${pageIndex}`;
}

/** Load tokens: a slower, older load never overwrites a newer one. */
const loads = new Map<string, number>();
/** Pages whose load is running: the token of that load. */
const running = new Map<string, number>();
/**
 * What edits wrote while a page's load was running (`patchAfterEdit`), laid over that load's
 * result by id: the load may have been sent before the edit ran.
 */
const overlays = new Map<
  string,
  { readonly token: number; readonly byId: Map<string, Annotation> }
>();
/** The engine's edits of the source each page's list was read with, or patched up to (PF-39). */
const readWith = new Map<string, readonly EngineEdit[]>();
/** Per page: the annotation the next change notification puts in place (`patchAfterEdit`). */
const patches = new Map<string, { readonly annotation: Annotation; readonly editId: string }>();

/**
 * Tells the store what an edit wrote (craft spec §5.3 item 8): when the page's change
 * notification for it comes, `annotation` (with the id the interface uses) replaces the one
 * with its id in the page's list instead of a reload, provided the edit `editId` was committed
 * (it is among the engine's applied edits). A reverted edit, or a page that does not list the
 * annotation, reloads as usual. Call it inside the queued action, after the edit ran.
 */
export function patchAfterEdit(
  source: SourceId,
  pageIndex: number,
  annotation: Annotation,
  editId: string,
): void {
  patches.set(pageKey(source, pageIndex), { annotation, editId });
}

function committed(source: SourceId, editId: string): boolean {
  const edits = appliedEdits(source);
  for (let i = edits.length - 1; i >= 0; i--) if (edits[i]?.id === editId) return true;
  return false;
}

/** Puts a committed edit's annotation in place; false when the page must reload instead. */
function applyPatch(
  source: SourceId,
  pageIndex: number,
  patch: { readonly annotation: Annotation; readonly editId: string },
): boolean {
  if (!committed(source, patch.editId)) return false;
  const key = pageKey(source, pageIndex);
  const { annotation } = patch;
  const token = running.get(key);
  if (token !== undefined) {
    const overlay = overlays.get(key);
    const byId = overlay?.token === token ? overlay.byId : new Map<string, Annotation>();
    byId.set(annotation.id, annotation);
    overlays.set(key, { token, byId });
  }
  const entry = annotationStore.getState().pages[key];
  if (!entry?.annotations.some((a) => a.id === annotation.id)) return token !== undefined;
  annotationStore.setState((s) => {
    const current = s.pages[key];
    if (!current) return s;
    const annotations = current.annotations.map((a) => (a.id === annotation.id ? annotation : a));
    return { pages: { ...s.pages, [key]: { ...current, annotations } } };
  });
  // While it is read again the list may still show what came before: that load says what it holds.
  if (token === undefined) readWith.set(key, appliedEdits(source));
  return true;
}

/** The edits the page's list holds, oldest first, whatever the engine has done since. */
export function listedEdits(source: SourceId, pageIndex: number): readonly EngineEdit[] {
  return readWith.get(pageKey(source, pageIndex)) ?? [];
}

const watched = new WeakSet<EngineService>();

/** A closed source's pages go, and the selection on them. */
function watchEngine(): void {
  const service = getEngineService();
  if (watched.has(service)) return;
  watched.add(service);
  service.onSourceClosed((source) => {
    const prefix = `${source}:`;
    for (const map of [loads, running, overlays, patches, readWith]) {
      for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
    }
    annotationStore.setState((s) => {
      const keys = Object.keys(s.pages).filter((key) => key.startsWith(prefix));
      const selectionGone = s.selection?.source === source;
      if (keys.length === 0 && !selectionGone) return s;
      const gone = new Set(keys);
      const pages = Object.fromEntries(Object.entries(s.pages).filter(([key]) => !gone.has(key)));
      return { pages, ...(selectionGone ? { selection: null } : {}) };
    });
  });
}

export const annotationStore = createStore<AnnotationState>()((set, get) => ({
  pages: {},
  selection: null,
  styles: parseToolStyles(readJson(TOOL_STYLES_STORAGE_KEY)),
  textColorChosen: false,
  author: '',

  ensurePage: (source, pageIndex) => {
    const key = pageKey(source, pageIndex);
    if (get().pages[key] !== undefined || loads.has(key)) return;
    void get().reloadPage(source, pageIndex);
  },

  reloadPage: async (source, pageIndex) => {
    const key = pageKey(source, pageIndex);
    const token = (loads.get(key) ?? 0) + 1;
    loads.set(key, token);
    running.set(key, token);
    let annotations: readonly Annotation[];
    let edits = appliedEdits(source);
    try {
      watchEngine();
      annotations = await readAnnotations(source, pageIndex);
    } catch (error) {
      console.warn('Reading annotations failed', error);
      annotations = [];
    }
    if (loads.get(key) !== token) return;
    running.delete(key);
    const overlay = overlays.get(key);
    overlays.delete(key);
    if (overlay?.token === token) {
      annotations = annotations.map((a) => overlay.byId.get(a.id) ?? a);
      edits = appliedEdits(source);
    }
    readWith.set(key, edits);
    set((s) => {
      const pages = { ...s.pages, [key]: { annotations, loaded: true } };
      // Drop selected ids that no longer exist on that page (undo of a create).
      const sel = s.selection;
      if (sel && pageKey(sel.source, sel.pageIndex) === key) {
        const ids = sel.ids.filter((id) =>
          annotations.some((a) => a.id === id && !a.flags?.hidden),
        );
        return { pages, selection: ids.length === 0 ? null : { ...sel, ids } };
      }
      return { pages };
    });
  },

  select: (selection) =>
    set({ selection: selection && selection.ids.length > 0 ? selection : null }),

  setStyle: (group, patch) => {
    const current = get().styles;
    const next = validStyle(current[group], { ...current[group], ...patch });
    const styles = { ...current, [group]: next };
    writeJson(TOOL_STYLES_STORAGE_KEY, { v: 2, styles });
    const chosen = group === 'text' && patch.color !== undefined;
    set({ styles, ...(chosen ? { textColorChosen: true } : {}) });
  },

  setAuthor: (author) => set({ author: author.slice(0, 200) }),

  forgetToolStyles: () => {
    removeKey(TOOL_STYLES_STORAGE_KEY);
    set({ styles: DEFAULT_STYLES, textColorChosen: false });
  },
}));

/** Visible annotations of a page (hidden ones and links are not shown or listed). */
export function visibleAnnotations(entry: PageEntry | undefined): readonly Annotation[] {
  return (entry?.annotations ?? []).filter((a) => !a.flags?.hidden && a.kind !== 'link');
}

/** The selected annotations, resolved from the page cache. */
export function selectedAnnotations(
  state: Pick<AnnotationState, 'pages' | 'selection'>,
): Annotation[] {
  const sel = state.selection;
  if (!sel) return [];
  const list = state.pages[pageKey(sel.source, sel.pageIndex)]?.annotations ?? [];
  return sel.ids.flatMap((id) => list.filter((a) => a.id === id));
}

/**
 * Tests: forget cached pages, the selection and the author. Tool styles are read again from
 * storage, as a reload would.
 */
export function resetAnnotationStore(): void {
  loads.clear();
  running.clear();
  overlays.clear();
  patches.clear();
  readWith.clear();
  annotationStore.setState({
    pages: {},
    selection: null,
    styles: parseToolStyles(readJson(TOOL_STYLES_STORAGE_KEY)),
    textColorChosen: false,
    author: '',
  });
}

// Pages touched by engine edits (created, undone, redone) reload when they are cached, or take
// what a committed edit wrote (`patchAfterEdit`).
onPagesChanged((pages) => {
  const state = annotationStore.getState();
  for (const { source, pageIndex } of pages) {
    const key = pageKey(source, pageIndex);
    const patch = patches.get(key);
    patches.delete(key);
    if (state.pages[key] === undefined && !loads.has(key)) continue;
    if (patch && applyPatch(source, pageIndex, patch)) continue;
    void state.reloadPage(source, pageIndex);
  }
});
