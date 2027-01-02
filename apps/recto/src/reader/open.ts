/**
 * Opening files into the reader: the picker, a drop, the sample, and what a failure means to
 * the person. Files go through app-core (`openDocuments` records Recents; `openSample` keeps
 * the sample out of them), so the workspace's active document is what the reader shows.
 */
import type { EngineFailure } from '@pdf-editor/app-core/engine';
import {
  fileOfPhotos,
  isPdfFile,
  isPhotoFile,
  openDocuments,
  openSample,
} from '@pdf-editor/app-core/files';

import { getLocale } from '../i18n';

/** Why a file did not open, as the reader words it. */
export type OpenFailure =
  | { readonly kind: 'broken'; readonly name: string }
  | { readonly kind: 'not-pdf'; readonly name: string }
  | { readonly kind: 'empty'; readonly name: string }
  | { readonly kind: 'sample' }
  /**
   * The engine itself failed (it did not start, or broke): our side, not the file (DSN-105).
   * The file it failed on, to try again with; none when it was the sample.
   */
  | { readonly kind: 'engine'; readonly file: File | undefined };

/** PDFium finds the header within the first 1024 bytes (it repairs junk before it). */
const HEADER_REACH = 1024;
const HEADER = '%PDF-';

/** Whether `bytes` carry a PDF header where a reader looks for one. */
export function hasPdfHeader(bytes: Uint8Array): boolean {
  const text = String.fromCharCode(...bytes.subarray(0, HEADER_REACH + HEADER.length));
  return text.includes(HEADER);
}

/**
 * What the person is told about a file that did not open: a skipped password or an opening given
 * up is no failure (they chose it); the engine's own failure (`internal`: its worker or wasm did not start, or it
 * broke) is ours, not the file's; a file without a PDF header is "not a PDF"; one without a page
 * says so; anything else, a damaged file.
 */
export async function failureOf(
  file: File,
  error: EngineFailure,
): Promise<OpenFailure | undefined> {
  if (error.code === 'password-cancelled' || error.code === 'aborted') return undefined;
  if (error.code === 'internal') return { kind: 'engine', file };
  if (error.code === 'no-pages') return { kind: 'empty', name: file.name };
  if (error.code === 'corrupt' || error.code === 'read-failed') {
    try {
      const head = new Uint8Array(await file.slice(0, HEADER_REACH + HEADER.length).arrayBuffer());
      if (!hasPdfHeader(head)) return { kind: 'not-pdf', name: file.name };
    } catch {
      // Unreadable: it is damaged as far as anyone can tell.
    }
  }
  return { kind: 'broken', name: file.name };
}

/**
 * Opens what the person picked or dropped, the photos among it as one document (PRD-49). Files
 * that are neither by name or type are not offered to the engine; the first failure is returned (the reader shows one message).
 */
export async function openFiles(
  files: readonly File[],
  /** Aborted when the person gives the opening up. */
  signal?: AbortSignal,
  /** The recent file they are opened for, which one that opens takes the place of. */
  replaces?: string,
): Promise<OpenFailure | undefined> {
  const photos = files.filter(isPhotoFile);
  const pdfs = files.filter(isPdfFile);
  const [first] = files;
  if (pdfs.length + photos.length === 0)
    return first === undefined ? undefined : { kind: 'not-pdf', name: first.name };
  const made = await fileOfPhotos(photos);
  if (signal?.aborted === true) return undefined;
  if (made.file !== undefined) pdfs.push(made.file);
  const report = await openDocuments(pdfs, {
    signal,
    ...(replaces === undefined ? {} : { replaces }),
  });
  for (const skipped of report.skipped) {
    const file = pdfs.find((candidate) => candidate.name === skipped.name);
    const failure =
      file === undefined
        ? ({ kind: 'broken', name: skipped.name } as const)
        : await failureOf(file, skipped.error);
    if (failure !== undefined) return failure;
  }
  const [unread] = made.unread;
  if (unread !== undefined) return { kind: 'broken', name: unread.name };
  return undefined;
}

/** The sample shipped in `public/sample/`, in the interface's language. */
export function sampleUrl(): string {
  return `${import.meta.env.BASE_URL}sample/recto-sample-${getLocale()}.pdf`;
}

/** Opens a fresh copy of the sample. */
export async function openTheSample(signal?: AbortSignal): Promise<OpenFailure | undefined> {
  const opened = await openSample(sampleUrl(), getLocale(), signal);
  if (opened.ok || signal?.aborted === true) return undefined;
  if (opened.reason === 'open-failed' && opened.error.code === 'internal')
    return { kind: 'engine', file: undefined };
  return { kind: 'sample' };
}
