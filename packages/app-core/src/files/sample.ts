/**
 * The sample PDF (features.md: "Recent files and the sample PDF"): one file per language,
 * shipped by the app on its own origin, so it opens offline once the app was cached. The app
 * gives the file's URL; this module fetches it, names it and opens it through the workspace
 * like a file the person picked, so the sample is an ordinary document. Each open is a fresh
 * document from the same bytes: "Recto sample (2)" beside an open first one.
 *
 * The file is named for the sample's language ("Recto sample.pdf", "Recto örnek belge.pdf"),
 * not the UI's, since it names the document's own language. Each one carries a fixed date as
 * its `lastModified`, which, with the name, tells a sample from a person's own file
 * (`isSampleFile`): the app keeps the sample out of Recents.
 *
 * Ported from the old app's `sample/sample-file.ts` and `sample/open-sample.ts` without the
 * phone cut (the phone edition is Later), the `?sample` link, the toasts and the view's fit.
 */
import type { DocumentId } from '@pdf-editor/document-model';

import { whenIdle } from '../annotations/edit-runner';
import type { EngineFailure } from '../engine';
import { type OpenFilesReport, workspaceStore } from '../workspace/workspace-store';

export type SampleLocale = 'en' | 'tr';

/** The document title per sample language. */
export const SAMPLE_TITLES: Readonly<Record<SampleLocale, string>> = {
  en: 'Recto sample',
  tr: 'Recto örnek belge',
};

/** `lastModified` of every sample File: the fixtures' fixed date (tools/fixtures/lib/common.ts). */
export const SAMPLE_LAST_MODIFIED = Date.UTC(2024, 0, 1);

/**
 * The file name for the next open: the title, or the title with the first free " (n)" from 2
 * when a document of that title is open (`openTitles`).
 */
export function sampleFileName(locale: SampleLocale, openTitles: Iterable<string>): string {
  const title = SAMPLE_TITLES[locale];
  const taken = new Set(openTitles);
  if (!taken.has(title)) return `${title}.pdf`;
  let n = 2;
  while (taken.has(`${title} (${n})`)) n += 1;
  return `${title} (${n}).pdf`;
}

const SAMPLE_NAME = new RegExp(
  `^(${Object.values(SAMPLE_TITLES).join('|')})( \\(\\d+\\))?\\.pdf$`,
  'u',
);

/** Whether a file (or a source's file facts) is a sample as the app opened it. */
export function isSampleFile(file: { readonly name: string; readonly lastModified: number }) {
  return file.lastModified === SAMPLE_LAST_MODIFIED && SAMPLE_NAME.test(file.name);
}

export type SampleFetch =
  | { readonly ok: true; readonly bytes: ArrayBuffer }
  | { readonly ok: false; readonly reason: 'offline' | 'failed' };

/**
 * Loads a sample's bytes from `url` (the app's own origin; the cache answers offline). Never
 * rejects: offline and not yet cached is `offline`, anything else that went wrong `failed`.
 */
export async function fetchSampleBytes(
  url: string,
  fetcher: typeof fetch = fetch,
): Promise<SampleFetch> {
  try {
    const response = await fetcher(url);
    if (!response.ok) return { ok: false, reason: 'failed' };
    return { ok: true, bytes: await response.arrayBuffer() };
  } catch {
    return { ok: false, reason: navigator.onLine ? 'failed' : 'offline' };
  }
}

/** The sample as a File named for the next open (see `sampleFileName`). */
export function sampleFile(
  locale: SampleLocale,
  bytes: ArrayBuffer,
  openTitles: Iterable<string>,
): File {
  return new File([bytes], sampleFileName(locale, openTitles), {
    type: 'application/pdf',
    lastModified: SAMPLE_LAST_MODIFIED,
  });
}

/** Titles of the open documents, for the "(2)" of a second open. */
function openTitles(): string[] {
  const { documents, documentOrder } = workspaceStore.getState().workspace;
  return documentOrder.flatMap((id) => {
    const doc = documents[id];
    return doc === undefined ? [] : [doc.title];
  });
}

export type SampleOpen =
  | { readonly ok: true; readonly documentId: DocumentId }
  | { readonly ok: false; readonly reason: 'offline' | 'failed' }
  | { readonly ok: false; readonly reason: 'open-failed'; readonly error: EngineFailure };

/**
 * Opens a fresh copy of the sample from `url` as a new, active document. Resolves to why it
 * could not: `offline` before the first load with a connection, `failed` for any other fetch
 * failure, `open-failed` with the engine's failure.
 */
export async function openSample(
  url: string,
  locale: SampleLocale,
  /** Aborted when the person gave the opening up: `open-failed` with `aborted`. */
  signal?: AbortSignal,
): Promise<SampleOpen> {
  const loaded = await fetchSampleBytes(url);
  if (!loaded.ok) return loaded;
  const file = sampleFile(locale, loaded.bytes, openTitles());
  const report: OpenFilesReport = await workspaceStore
    .getState()
    .openFiles([file], { ready: whenIdle, signal });
  const documentId = report.opened[0]?.documentId;
  if (documentId !== undefined) {
    workspaceStore.getState().focusDocument(documentId);
    return { ok: true, documentId };
  }
  const error = report.skipped[0]?.error ?? { code: 'internal', message: 'Not opened' };
  return { ok: false, reason: 'open-failed', error };
}
