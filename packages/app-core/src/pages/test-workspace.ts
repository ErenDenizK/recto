/**
 * Test support: model workspaces without the engine. `open` adds one source per spec, each a
 * document whose pages have the given sizes and intrinsic rotations (US Letter upright by
 * default), with sequential ids, as the old app's `arrange-actions.test.ts` built them.
 */
import {
  addSource,
  createSequentialIdGenerator,
  createWorkspace,
  type DocumentId,
  type IdGenerator,
  type PageId,
  type Rotation,
  type Size,
  type SourceInput,
  type Workspace,
} from '@pdf-editor/document-model';

const LETTER: Size = { width: 612, height: 792 };

export type PageSpec = Size & { readonly rotation?: Rotation };

function input(name: string, pages: readonly PageSpec[]): SourceInput {
  return {
    name,
    byteLength: 1000,
    pageCount: pages.length,
    pages: pages.map(({ width, height, rotation }) => ({
      size: { width, height },
      rotation: rotation ?? 0,
    })),
    fingerprint: `fp-${name}`,
    flags: {
      encrypted: false,
      repaired: false,
      hasAcroForm: false,
      hasXfa: false,
      hasSignatures: false,
      tagged: false,
      linearized: false,
    },
    metadata: { policy: 'inherit-first-source' },
    outline: [],
  };
}

/** One document per spec: a name and a page count (Letter pages) or the pages' sizes. */
export function open(...specs: [string, number | readonly PageSpec[]][]): {
  ws: Workspace;
  ids: IdGenerator;
  docs: DocumentId[];
} {
  const ids = createSequentialIdGenerator('t');
  let ws = createWorkspace();
  const docs: DocumentId[] = [];
  for (const [name, pages] of specs) {
    const list = typeof pages === 'number' ? Array.from({ length: pages }, () => LETTER) : pages;
    const result = addSource(ws, input(name, list), ids);
    ws = result.workspace;
    docs.push(result.documentId);
  }
  return { ws, ids, docs };
}

export const pageIds = (ws: Workspace, doc: DocumentId | undefined): PageId[] =>
  doc === undefined ? [] : (ws.documents[doc]?.pages.map((p) => p.id) ?? []);
