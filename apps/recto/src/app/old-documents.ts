/**
 * Says once that the old app still holds the person's documents, and opens it (DSN-169). The
 * released app took its address, the old one is in `old/` since then, and nothing else leads there.
 *
 * The old app keeps its documents in one folder of the browser's file store, a record for each tab
 * that has some open and for each closed one (apps/web, `session/storage.ts`). Only that is read,
 * and nothing is made: a folder that is not there stays so, and its databases are never opened.
 */
import { STORAGE_PREFIX } from '@pdf-editor/app-core';
import { useEffect, useRef, useState } from 'react';

/** Set once the line was answered; holds nothing of the person's. */
export const SAID_KEY = `${STORAGE_PREFIX}old-documents-said`;
/** Where the old app is, beside the released one. */
const OLD_APP = `${import.meta.env.BASE_URL}old/`;
/** The old app deletes a closed document this long after, as it starts (its `RETENTION_DAYS`). */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/** What the desk's line and the phone's bar both say. */
export interface OldDocumentsNotice {
  readonly kind: 'old-documents';
}

/** Whether `folder` has a record written after `since`. */
async function hasRecord(folder: FileSystemDirectoryHandle, since: number): Promise<boolean> {
  for await (const entry of folder.values()) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue;
    if ((await entry.getFile()).lastModified > since) return true;
  }
  return false;
}

/** Whether the old app holds documents; no too where that cannot be read. */
export async function holdsOldDocuments(): Promise<boolean> {
  try {
    const root = await navigator.storage.getDirectory();
    const old = await root.getDirectoryHandle('pdf-editor-session-v1');
    const has = (name: string, since: number) =>
      old.getDirectoryHandle(name).then(
        (folder) => hasRecord(folder, since),
        () => false,
      );
    return (await has('sessions', 0)) || (await has('kept', Date.now() - KEPT_MS));
  } catch {
    return false;
  }
}

/** Whether to say it: not yet answered, documents there, and an old app to open them with. */
async function toSay(): Promise<boolean> {
  if (localStorage.getItem(SAID_KEY) !== null || !(await holdsOldDocuments())) return false;
  return (await fetch(OLD_APP, { method: 'HEAD' })).ok;
}

const answered = () => localStorage.setItem(SAID_KEY, '1');

export function openOldApp(): void {
  answered();
  window.location.assign(OLD_APP);
}

/**
 * `ready`: the start is over, `notice`: what is being said. It waits while another line stands and
 * comes again after one that took its place; closed, or gone as something is opened, it is over.
 */
export function useOldDocuments(
  ready: boolean,
  notice: { readonly kind: string } | undefined,
  say: (notice: OldDocumentsNotice) => void,
): void {
  const [due, setDue] = useState(false);
  const up = useRef(false);
  useEffect(() => {
    if (!__RELEASED__ || !ready) return;
    void toSay().then(setDue, () => undefined);
  }, [ready]);
  useEffect(() => {
    if (!due || notice?.kind === 'old-documents') return;
    if (notice !== undefined) {
      up.current = false;
    } else if (up.current) {
      answered();
      setDue(false);
    } else {
      up.current = true;
      say({ kind: 'old-documents' });
    }
  }, [due, notice, say]);
}
