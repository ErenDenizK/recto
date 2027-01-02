/**
 * The tools that change the document, as the shell knows them (DSN-174): which can be chosen, which
 * one is on and what it asks of the shell. All of a tool's own is in its folder, loaded as the
 * finger lands on its choice and not before (`tool.ts`); one loaded once is kept.
 *
 * One is on at a time. Filling a form has no button: it is there while a document with fields is
 * read, and its form is the bar's only while no chosen tool is on.
 */
import type { DocumentId } from '@pdf-editor/app-core/workspace';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { sayMissing } from '../../offline/missing';
import type { Form } from '../bar/Bar';
import { forms } from '../forms/entry';
import { draw, highlight } from '../marks/entry';
import { pages } from '../pages/entry';
import { text } from '../text/entry';
import { type Entry, OFF, type Resident, type Tool, type ToolState, type View } from './tool';

export type ChoiceName = 'draw' | 'highlight' | 'text';
export type ToolName = ChoiceName | 'pages';
export interface ChoiceOf {
  readonly name: ChoiceName;
  readonly entry: Entry;
}

const ENTRIES: Readonly<Record<ToolName, Entry | undefined>> = { draw, highlight, text, pages };
/** Those that are built, in the tray's order; Sign is added by the tray itself. */
const CHOICES: readonly ChoiceOf[] = (['draw', 'highlight', 'text'] as const).flatMap((name) => {
  const entry = ENTRIES[name];
  return entry === undefined ? [] : [{ name, entry }];
});

type Loaded = Map<Entry, Promise<Tool>>;
function fetched<T extends Tool>(entry: Entry<T>, loaded: Loaded): Promise<T> {
  const was = loaded.get(entry) as Promise<T> | undefined;
  if (was !== undefined) return was;
  const own = entry.load();
  loaded.set(entry, own);
  // One that did not come is asked for again at the next press.
  own.catch(() => loaded.delete(entry));
  return own;
}

const never = () => () => undefined;
const off = () => OFF;
const useToolState = (tool: Tool | undefined): ToolState =>
  useSyncExternalStore(tool?.subscribe ?? never, tool?.getState ?? off);

export interface Tools {
  /** A tool is on, or a field of a form is open. */
  readonly on: boolean;
  readonly form: Form | undefined;
  readonly depth: ToolState['depth'];
  readonly holds: boolean;
  readonly writing: boolean;
  readonly offers: boolean;
  readonly screen: ReactNode;
  readonly choices: readonly ChoiceOf[];
  readonly hasPages: boolean;
  readonly load: (name: ToolName) => void;
  readonly start: (name: ToolName) => void;
  /** Closes the innermost thing of the tool that is on. */
  readonly back: () => void;
  /** Ends the tool that is on; false when it stays open because something cannot be written. */
  readonly leave: () => Promise<boolean>;
  /** Whether a tool took a tap the page did not use. */
  readonly tap: (at: { readonly x: number; readonly y: number }) => boolean;
}

export function useTools({
  document,
  hasForm,
  allowed,
  from,
  view,
}: {
  readonly document: DocumentId | undefined;
  /** The document has fields. */
  readonly hasForm: boolean;
  /** Nothing else is on: a field can be pressed. */
  readonly allowed: boolean;
  /** What stands in the bar's place now; a choice still loading is dropped as that closes. */
  readonly from: string | undefined;
  readonly view: () => View;
}): Tools {
  const [last, setLast] = useState<
    { readonly tool: Tool; readonly document: DocumentId | undefined } | undefined
  >(undefined);
  const [resident, setResident] = useState<Resident | undefined>(undefined);
  /** One chosen for the document before is nothing of this one. */
  const chosen = last?.document === document ? last : undefined;
  const own = useToolState(chosen?.tool);
  const filling = useToolState(resident);
  const [active, state] =
    own.depth > 0
      ? [chosen?.tool, own]
      : filling.depth > 0
        ? [resident, filling]
        : [undefined, OFF];

  const loaded = useRef<Loaded>(new Map());
  /** Bumped by whatever makes an unfinished start stale. */
  const run = useRef(0);
  useEffect(() => {
    run.current += 1;
  }, [document, from]);
  useEffect(() => {
    if (chosen === undefined) return;
    return () => {
      if (chosen.tool.getState().depth > 0) void chosen.tool.leave();
    };
  }, [chosen]);
  useEffect(() => {
    const now = view();
    chosen?.tool.see(now);
    resident?.see(now);
  });

  useEffect(() => {
    if (!hasForm || forms === undefined || resident !== undefined) return;
    let live = true;
    fetched(forms, loaded.current).then((tool) => {
      if (live) setResident(tool);
    }, sayMissing);
    return () => {
      live = false;
    };
  }, [hasForm, resident]);
  const filled = hasForm ? document : undefined;
  const free = allowed && own.depth === 0;
  useEffect(() => {
    resident?.follow(filled, free);
  }, [resident, filled, free]);

  return {
    on: state.depth > 0,
    form: state.form,
    depth: state.depth,
    holds: state.holds,
    writing: own.writing || filling.writing,
    offers: state.offers,
    screen: state.screen,
    choices: CHOICES,
    hasPages: pages !== undefined,
    load: (name) => {
      const entry = ENTRIES[name];
      if (entry !== undefined) void fetched(entry, loaded.current).catch(() => undefined);
    },
    start: (name) => {
      const entry = ENTRIES[name];
      if (entry === undefined) return;
      const mine = ++run.current;
      fetched(entry, loaded.current).then((tool) => {
        if (mine !== run.current) return;
        tool.see(view());
        tool.start();
        // The same one again is no change: a new object would end what has just begun.
        setLast((was) =>
          was?.tool === tool && was.document === document ? was : { tool, document },
        );
      }, sayMissing);
    },
    back: () => active?.back(),
    leave: () => active?.leave() ?? Promise.resolve(true),
    tap: (at) => (own.depth > 0 ? chosen?.tool : free ? resident : undefined)?.tap?.(at) ?? false,
  };
}
