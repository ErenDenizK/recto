/**
 * Arranging the pages on the phone (DSN-179): what is being done now, and what each control and
 * finger does. The operations and the chosen pages are the ones of the large screen's grid
 * (`pages/actions.ts`, the core's `pageSelectionStore`), so a step made here is undone there.
 *
 * A part of it is open at a time: the grid; pages chosen; those waiting for their new place; what
 * can be added; something said; a file being handed over. Back closes the innermost.
 */
import { whenIdle } from '@pdf-editor/app-core/annotations';
import { pickPdfFiles } from '@pdf-editor/app-core/files';
import {
  gridSelecting,
  movePagesBy,
  movePagesTo,
  type PageResult,
  pageSelectionStore,
  resetPageSelection,
  selectionSnapshot,
  toggleSelection,
} from '@pdf-editor/app-core/pages';
import { viewStore } from '@pdf-editor/app-core/viewer';
import {
  activeDocument,
  type DocumentId,
  type PageId,
  type VirtualDocument,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';

import { m } from '../../i18n';
import { insertBlank, insertFiles, targets } from '../../pages/actions';
import { returnPage } from '../../pages/input';
import { type PagesNotice, pagesUi } from '../../pages/ui';
import { OFF, type Tool, type ToolState, type View } from '../edit/tool';
import type { Sharing } from '../share';
import { Handing } from './handing';
import { losesPassword, partFile } from './part';

/** A file that takes longer than this to come in is said to be on its way. */
const SOON_MS = 350;

export interface Stand {
  readonly kind: 'off' | 'pages' | 'chosen' | 'none' | 'move' | 'add' | 'notice' | 'share';
  readonly notice: PagesNotice | undefined;
  readonly sharing: Sharing['kind'] | undefined;
  /** What is coming in, and whether it takes long enough to be said. */
  readonly adding: 'blank' | 'pdf' | undefined;
  readonly slow: boolean;
  /** Where the pages moved last have come to, from 1; said to a screen reader. */
  readonly moved: number | undefined;
  /** The page to bring into view: another object each time it is asked for. */
  readonly aim: { readonly page: PageId } | undefined;
}

/** A page goes back to full width, while the grid is still there. */
type Opening = (page: PageId, index: number, view: View) => void;

interface Own {
  readonly mode: 'look' | 'move' | 'add';
  readonly adding: Stand['adding'];
  readonly slow: boolean;
  readonly moved: number | undefined;
  readonly aim: Stand['aim'];
}
const FRESH: Own = {
  mode: 'look',
  adding: undefined,
  slow: false,
  moved: undefined,
  aim: undefined,
};
const NOWHERE: Stand = {
  kind: 'off',
  notice: undefined,
  sharing: undefined,
  adding: undefined,
  slow: false,
  moved: undefined,
  aim: undefined,
};

export class Arranging implements Tool {
  /** The document whose pages they are; undefined while off. */
  document: DocumentId | undefined;
  private view: View = { handle: null, top: 0, foot: 0 };
  readonly handing: Handing;

  private opening: Opening | undefined;
  private own: Own = FRESH;
  private stand: Stand = NOWHERE;
  private state: ToolState = OFF;
  /** The page that was read, and the order the pages had then. */
  private from: PageId | undefined;
  private was: readonly PageId[] = [];
  /** The document they were of the last time. */
  private before: DocumentId | undefined;
  /**
   * Opened again on one document, and no finger or key has come since. The shell then lets go of
   * the time before (the clean-up in `edit/use-tools.ts`), after this one has begun: that `leave`
   * is not for it. Every other one follows a press.
   */
  private untouched = false;
  private stops: readonly (() => void)[] = [];
  /** Bumped as it ends: what was on its way then is heard no more. */
  private run = 0;
  private timer = 0;
  private readonly heard = new Set<() => void>();

  constructor(private readonly draw: (own: Arranging, stand: Stand) => ToolState) {
    const chosen = () => pageSelectionStore.getState().selected;
    this.handing = new Handing(
      {
        make: (signal, lock) =>
          this.document === undefined
            ? Promise.resolve({ ok: false, code: 'closed' })
            : partFile(this.document, new Set(chosen()), signal, lock),
        losesPassword: () =>
          this.document !== undefined && losesPassword(this.document, new Set(chosen())),
      },
      () => this.look(),
    );
  }

  readonly getState = (): ToolState => this.state;
  readonly getStand = (): Stand => this.stand;
  readonly subscribe = (heard: () => void): (() => void) => {
    this.heard.add(heard);
    return () => this.heard.delete(heard);
  };

  private kind(): Stand['kind'] {
    if (this.document === undefined) return 'off';
    if (pagesUi.get().notice !== undefined) return 'notice';
    if (this.handing.now !== undefined) return 'share';
    if (this.own.mode !== 'look') return this.own.mode;
    const selection = pageSelectionStore.getState();
    if (!gridSelecting(selection)) return 'pages';
    return selection.selected.size > 0 ? 'chosen' : 'none';
  }

  /** Tells the shell and the grid, when what is open is not what it was. */
  private look(): void {
    const { adding, slow, moved, aim } = this.own;
    const next: Stand = {
      kind: this.kind(),
      notice: pagesUi.get().notice,
      sharing: this.handing.now?.kind,
      adding,
      slow: slow || this.handing.slow,
      moved,
      aim,
    };
    const was = this.stand;
    if ((Object.keys(next) as (keyof Stand)[]).every((key) => next[key] === was[key])) return;
    this.stand = next;
    this.state = next.kind === 'off' ? OFF : this.draw(this, next);
    for (const heard of this.heard) heard();
  }
  private set(next: Partial<Own>): void {
    this.own = { ...this.own, ...next };
    this.look();
  }

  see(view: View): void {
    this.view = view;
  }

  start(): void {
    const doc = activeDocument(workspaceStore.getState().workspace);
    if (doc === undefined) return;
    this.end();
    resetPageSelection();
    pagesUi.reset();
    this.untouched = this.before === doc.id;
    if (this.untouched) {
      const touched = () => {
        this.untouched = false;
      };
      window.addEventListener('pointerdown', touched, { once: true, capture: true });
      window.addEventListener('keydown', touched, { once: true, capture: true });
    }
    this.document = this.before = doc.id;
    this.was = doc.pages.map(({ id }) => id);
    this.from = this.was[viewStore.getState().currentPage] ?? this.was[0];
    pageSelectionStore.getState().setFocused(this.from ?? null);
    const look = () => this.look();
    this.stops = [pageSelectionStore.subscribe(look), pagesUi.subscribe(look)];
    this.look();
  }

  private end(): void {
    if (this.document === undefined) return;
    this.run += 1;
    window.clearTimeout(this.timer);
    for (const stop of this.stops) stop();
    this.document = undefined;
    this.own = FRESH;
    this.handing.close();
    resetPageSelection();
    pagesUi.reset();
    this.look();
  }

  async leave(): Promise<boolean> {
    if (this.untouched) {
      this.untouched = false;
      return true;
    }
    await whenIdle();
    this.end();
    return true;
  }

  back(): void {
    const { kind } = this.stand;
    if (kind === 'notice') pagesUi.reset();
    else if (kind === 'share') this.handing.close();
    else if (kind === 'move' || kind === 'add') this.set({ mode: 'look' });
    else if (kind === 'chosen' || kind === 'none') pageSelectionStore.getState().endSelecting();
    else this.done();
  }

  /** The page that was read, or the one now in its place in `doc`. */
  reading(doc = this.doc()): PageId | undefined {
    const now = doc?.pages.map(({ id }) => id) ?? [];
    return (this.from && returnPage(this.from, this.was, now)) ?? now[0];
  }
  private doc(): VirtualDocument | undefined {
    return this.document && workspaceStore.getState().workspace.documents[this.document];
  }
  private pages(): readonly PageId[] {
    return this.doc()?.pages.map(({ id }) => id) ?? [];
  }

  readonly done = (): void => {
    const page = this.reading();
    if (page !== undefined) this.open(page);
    else this.end();
  };
  /** The grid says how a page goes back, until the returned function. */
  onOpen(opening: Opening): () => void {
    this.opening = opening;
    return () => {
      this.opening = undefined;
    };
  }
  private open(page: PageId): void {
    this.opening?.(page, this.pages().indexOf(page), this.view);
    this.end();
  }

  /** A tap, or its key, on a page: what it does depends on what is open. */
  press(page: PageId): void {
    const { kind } = this.stand;
    if (kind === 'move') this.place(this.pages().indexOf(page));
    else if (kind === 'chosen' || kind === 'none') this.toggle(page);
    else if (kind === 'pages') this.open(page);
  }

  /** Into choosing with none chosen yet. */
  readonly choose = (): void => pageSelectionStore.getState().setSelecting(true);
  toggle(page: PageId): void {
    this.set({ moved: undefined });
    const { apply, setSelecting } = pageSelectionStore.getState();
    apply(toggleSelection(selectionSnapshot(), page));
    setSelecting(true);
  }
  /** Held and let go where it is. */
  hold(page: PageId): void {
    if (!pageSelectionStore.getState().selected.has(page)) this.toggle(page);
  }

  readonly move = (): void => this.set({ mode: 'move', moved: undefined });
  /** The chosen pages go to the gap before page `index`; they stay chosen. */
  place(index: number): void {
    this.set({ ...this.moved(this.to(targets(), index)), mode: 'look' });
  }
  /** Pages carried there: a drop chooses nothing. */
  drop(pages: readonly PageId[], index: number): void {
    this.set(this.moved(this.to(pages, index, { select: false })));
  }
  /** By the keys, `by` places on or back. */
  step(by: number): void {
    this.set(this.moved(movePagesBy(targets(), by)));
  }
  private to(pages: readonly PageId[], index: number, options?: { readonly select: boolean }) {
    if (this.document === undefined) return undefined;
    return movePagesTo(pages, { document: this.document, index }, options);
  }
  private moved(result: PageResult<{ readonly position: number }> | undefined): Partial<Own> {
    return { moved: result?.ok === true ? result.position : undefined };
  }

  readonly add = (): void => this.set({ mode: 'add' });
  readonly addBlank = (): void => {
    void this.bring('blank', (place) => insertBlank(place));
  };
  readonly addPdf = async (): Promise<void> => {
    if (this.own.adding !== undefined) return;
    const { run } = this;
    // The one place where what comes in is chosen.
    const files = await pickPdfFiles(m.reader_file_type());
    if (files.length > 0 && run === this.run) {
      await this.bring('pdf', (place) => insertFiles(files, place));
    }
  };
  /** At the document's end, chosen and in view; with Move they go anywhere. */
  private async bring(
    adding: 'blank' | 'pdf',
    insert: (place: { readonly document: DocumentId; readonly index: number }) => Promise<void>,
  ): Promise<void> {
    const { document, run } = this;
    if (document === undefined || this.own.adding !== undefined) return;
    this.set({ adding });
    this.timer = window.setTimeout(() => this.set({ slow: true }), SOON_MS);
    const before = new Set(this.pages());
    await insert({ document, index: before.size });
    if (run !== this.run) return;
    window.clearTimeout(this.timer);
    const first = this.pages().find((page) => !before.has(page));
    if (first !== undefined) pageSelectionStore.getState().setSelecting(true);
    this.set({
      adding: undefined,
      slow: false,
      mode: 'look',
      ...(first === undefined ? {} : { aim: { page: first }, moved: undefined }),
    });
  }
}
