/**
 * A file of some of a document's pages (DSN-179), for another app: the document stays as it is, and
 * is not in a file for it (never `markShared`). It is written and checked as any save is, from the
 * document cut to those pages, in the document's order.
 */
import { withoutPages } from '@pdf-editor/app-core/pages';
import {
  defaultExportDependencies,
  exportFileName,
  type ExportDependencies,
  prepareExport,
  readyFile,
  type ReadyResult,
  sharesWithoutPassword,
} from '@pdf-editor/app-core/save';
import {
  type DocumentId,
  documentSources,
  type PageId,
  type Workspace,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';

import { m } from '../../i18n';

/** The workspace with document `id` cut to `pages`, and its bookmarks with them. */
function cut(ws: Workspace, id: DocumentId, pages: ReadonlySet<PageId>): Workspace {
  const others = ws.documents[id]?.pages.filter((page) => !pages.has(page.id)) ?? [];
  return withoutPages(
    ws,
    others.map((page) => page.id),
  );
}

const now = () => workspaceStore.getState().workspace;
const isAll = (id: DocumentId, pages: ReadonlySet<PageId>) =>
  now().documents[id]?.pages.every((page) => pages.has(page.id)) === true;

/** Whether the file would open without the password one of the pages had. */
export function losesPassword(id: DocumentId, pages: ReadonlySet<PageId>): boolean {
  if (isAll(id, pages)) return sharesWithoutPassword(id);
  const ws = cut(now(), id, pages);
  const doc = ws.documents[id];
  return (doc === undefined ? [] : documentSources(doc)).some((source) => {
    const flags = ws.sources[source]?.flags;
    return flags?.encrypted === true && flags.passwordProtected !== false;
  });
}

/** Never rejects; `aborted` once `signal` has given it up. */
export async function partFile(
  id: DocumentId,
  pages: ReadonlySet<PageId>,
  signal: AbortSignal,
  deps: ExportDependencies = defaultExportDependencies(),
): Promise<ReadyResult> {
  if (isAll(id, pages)) return readyFile(id);
  const title = now().documents[id]?.title ?? '';
  // Asked for again once the edit queue lets it in: with the edits that ran before it.
  const workspace = () => cut(now(), id, pages);
  const made = await prepareExport(id, { signal }, { ...deps, workspace });
  if (signal.aborted) return { ok: false, code: 'aborted' };
  if (!made.ok) return { ok: false, code: made.error.code };
  const { bytes, state } = made.value;
  const name = exportFileName(m.pages_extract_title({ title }));
  const file = new File([bytes], name, { type: 'application/pdf' });
  return { ok: true, ready: { documentId: id, file, state } };
}
