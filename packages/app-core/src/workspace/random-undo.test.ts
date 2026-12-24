/**
 * Undo kept per document (DSN-137), against random work: documents opened, shown, left, marked,
 * turned, inserted into, extracted from and closed in any order. After every step of it, each
 * document's undo and redo are its own, and the session written at that moment restores whole.
 * Seeded, so a run that fails fails again; no engine, so thousands of steps take a few seconds.
 */
import {
  addSource,
  checkWorkspaceInvariants,
  closeDocument,
  deserializeHistoryTail,
  type DocumentId,
  type EngineEdit,
  type IdGenerator,
  insertBlankPage,
  movePages,
  type PageId,
  rotatePages,
  type SourceInput,
  type Workspace,
} from '@pdf-editor/document-model';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { deletePages, extractPages } from '../pages/operations';
import { parseSessionManifest } from '../session/format';
import { buildSessionManifest } from '../session/snapshot';
import { joinHistory, NO_ASIDE, ownHistory } from './own-history';
import { documentSources, resetWorkspace, workspaceStore } from './workspace-store';

const SEEDS = 400;
const STEPS = 25;

const model = () => workspaceStore.getState();
let made = 0;

/** A file of `pages` pages, as the engine describes one. */
function file(pages: number): SourceInput {
  made += 1;
  return {
    name: `${made}.pdf`,
    byteLength: 1000 + made,
    pageCount: pages,
    pages: Array.from({ length: pages }, () => ({
      size: { width: 100, height: 100 },
      rotation: 0 as const,
    })),
    fingerprint: `print-${made}`,
    flags: {
      encrypted: false,
      repaired: false,
      hasAcroForm: false,
      hasXfa: false,
      hasSignatures: false,
      tagged: false,
      linearized: false,
    },
    metadata: { policy: 'explicit' },
    outline: [],
  };
}

function open(): DocumentId {
  let id = '' as DocumentId;
  model().applyOperation((ws, ids) => {
    const added = addSource(ws, file(2), ids);
    id = added.documentId;
    return added.workspace;
  }, 'open');
  model().focusDocument(id);
  return id;
}

const pagesOf = (ws: Workspace, id: DocumentId): PageId[] =>
  (ws.documents[id]?.pages ?? []).map((page) => page.id);

/** The pages of another file put before the first one, as Insert from file does. */
function insert(id: DocumentId): void {
  model().applyOperation((ws: Workspace, ids: IdGenerator) => {
    const added = addSource(ws, file(1), ids);
    const moved = movePages(added.workspace, {
      pageIds: pagesOf(added.workspace, added.documentId),
      target: { document: id, index: 0 },
    });
    return { ...closeDocument(moved, added.documentId), activeDocument: id };
  }, 'insert');
}

/** A mark on one of the pages of `id`, unless that is a blank one. */
function mark(id: DocumentId, which: number): void {
  const pages = model().workspace.documents[id]?.pages ?? [];
  const ref = pages[which % pages.length]?.ref;
  if (ref?.kind !== 'source') return;
  made += 1;
  const edit = {
    id: `edit-${made}`,
    source: ref.source,
    pageIndex: ref.index,
    kind: 'annotation.create',
    payload: { mark: made },
  } as unknown as EngineEdit;
  model().applyEngineEdit(edit, `mark ${edit.id}`);
}

const turn = (id: DocumentId) =>
  model().applyOperation(
    (ws) => rotatePages(ws, pagesOf(ws, id).slice(0, 1), 90),
    `turn ${(made += 1)}`,
  );

/** What is drawn on a page. */
function marksOn(ws: Workspace, id: DocumentId, index: number): unknown[] {
  const ref = ws.documents[id]?.pages[index]?.ref;
  if (ref?.kind !== 'source') return [];
  return ws.engineEdits
    .filter((e) => e.source === ref.source && e.pageIndex === ref.index)
    .map((e) => e.payload);
}

/** The first page of `id` as a document of its own, with the marks it had. */
function extract(id: DocumentId, log: string): void {
  const before = model().workspace;
  const done = extractPages(pagesOf(before, id).slice(0, 1), { title: 'part', keep: true });
  if (!done.ok) throw new Error(done.code);
  expect(marksOn(model().workspace, done.documentId, 0), log).toEqual(marksOn(before, id, 0));
}

/** What a person sees of a document: its pages and its marks. */
function look(ws: Workspace, id: DocumentId): string {
  const doc = ws.documents[id];
  if (doc === undefined) return 'closed';
  return JSON.stringify([
    doc.pages.map((page) => [page.id, page.rotation]),
    documentSources(doc).map((source) =>
      ws.engineEdits.filter((e) => e.source === source).map((e) => e.id),
    ),
  ]);
}

/**
 * Every state a document's undo and redo reach, oldest first, by what is seen of it and of the
 * documents an undone Extract would make again. Right after Extract, Undo also takes back the
 * extract itself: its document's own line begins with it.
 */
function line(id: DocumentId): string[] {
  const { history } = model();
  const all = [...history.past, history.present, ...history.future];
  const from = all.findLastIndex((entry) => entry.workspace.documents[id] === undefined) + 1;
  return all.slice(from).map(({ workspace }) => {
    const again = workspace.documentOrder.filter((d) => !model().workspace.documents[d]);
    return [id, ...again].map((d) => look(workspace, d)).join(' ');
  });
}

function random(seed: number): () => number {
  let state = seed * 7919;
  const next = () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
  // The first numbers of near seeds are near each other.
  for (let i = 0; i < 5; i++) next();
  return next;
}

/** The session written now and read again: every document whole, and nothing left out. */
function restoresWhole(log: string): void {
  const { history, aside, files, workspace } = model();
  const manifest = buildSessionManifest(
    {
      history: joinHistory(history, aside, 20),
      files,
      page: () => 0,
      changed: () => true,
      facts: () => ({ origin: null, writtenOver: false }),
    },
    'tab',
    0,
  );
  if (manifest === undefined) {
    expect(workspace.documentOrder, log).toEqual([]);
    return;
  }
  const kept = parseSessionManifest(JSON.stringify(manifest)).history;
  // It refuses a history with anything amiss in any of its entries.
  expect(() => deserializeHistoryTail(kept), log).not.toThrow();
  const back = deserializeHistoryTail(kept);
  const ws = back.present.workspace;
  expect(ws.documentOrder, log).toEqual(workspace.documentOrder);
  for (const id of ws.documentOrder) expect(look(ws, id), log).toBe(look(workspace, id));
  // The steps that were on screen come back to it.
  if (workspace.activeDocument === undefined) return;
  const own = ownHistory(back, NO_ASIDE, workspace.activeDocument).history;
  if (history.past.length + aside.past.length <= 20) {
    expect(own.future.length, log).toBeGreaterThanOrEqual(history.future.length);
  }
}

beforeEach(() => resetWorkspace());
afterEach(() => resetWorkspace());

it('each document keeps its own undo and redo through random work, and any session restores', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    resetWorkspace();
    const next = random(seed);
    const did: string[] = [`seed ${seed}:`, 'open'];
    open();
    for (let step = 0; step < STEPS; step++) {
      const before = model().workspace;
      const shown = before.activeDocument;
      const roll = next();
      const pick = before.documentOrder[Math.floor(next() * before.documentOrder.length)];
      const name = pick === undefined ? '' : `D${before.documentOrder.indexOf(pick)}`;
      // Only what changes a document may change it; `changing` is that one.
      let changing: DocumentId | undefined = shown;
      if (shown === undefined || pick === undefined) {
        changing = undefined;
        if (roll < 0.2 || pick === undefined) {
          did.push('open');
          open();
        } else if (roll < 0.4) {
          did.push(`close ${name}`);
          model().closeDocument(pick);
          changing = pick;
        } else {
          did.push(`show ${name}`);
          model().focusDocument(pick);
        }
      } else if (roll < 0.15) {
        did.push('mark');
        mark(shown, Math.floor(next() * 3));
      } else if (roll < 0.25) {
        did.push('turn');
        turn(shown);
      } else if (roll < 0.31) {
        did.push('insert');
        insert(shown);
      } else if (roll < 0.33) {
        did.push('insert blank');
        model().applyOperation(
          (ws, ids) => insertBlankPage(ws, { document: shown, index: 0 }, ids),
          'blank',
        );
      } else if (roll < 0.4) {
        did.push('delete');
        deletePages(pagesOf(before, shown).slice(0, 1));
      } else if (roll < 0.45) {
        // The pages go to a new document, which is shown.
        did.push('extract');
        extract(shown, did.join(' '));
      } else if (roll < 0.65) {
        // An extract taken back closes the document it made: the only step that closes one.
        did.push('undo');
        model().undo();
      } else if (roll < 0.75) {
        did.push('redo');
        model().redo();
      } else if (roll < 0.8) {
        did.push('open beside');
        open();
        changing = undefined;
      } else {
        // Home and back, or home and on: no step of the one that was shown is lost.
        const was = line(shown);
        model().focusDocument(null);
        did.push('home');
        changing = undefined;
        if (next() < 0.5) {
          did.push('back');
          model().focusDocument(shown);
          expect(line(shown), did.join(' ')).toEqual(was);
        }
      }
      const log = did.join(' ');
      const after = model().workspace;
      for (const id of before.documentOrder) {
        if (id === changing) continue;
        expect(look(after, id), log).toBe(look(before, id));
      }
      const { history } = model();
      for (const entry of [...history.past, history.present, ...history.future]) {
        expect(checkWorkspaceInvariants(entry.workspace), log).toEqual([]);
      }
      restoresWhole(log);
    }
  }
});
