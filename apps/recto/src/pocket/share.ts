/**
 * Handing the document over from the bar (DSN-149): the system's share sheet with the finished
 * file, or this device's downloads where the browser's sheet takes no files.
 *
 * - The file is made first. It is begun as the finger lands, and before that while a changed
 *   document of a modest size is only being read, so the sheet mostly opens on the press itself.
 * - A press grows old while a file is made. Then the bar offers the ready file for a second one.
 * - What is asked before: whether it may go out without a password, where pages of a locked file
 *   stand in one that is not, or where the file could not be given its own (PF-51).
 * - Closing the sheet is no error and says nothing. A file the sheet does not take can be saved.
 * - The bar never waits for the sheet's answer, which some browsers never give: Share can be
 *   pressed again, and if the browser holds a sheet to be open still, the file can be saved.
 * - Once handed over, the file made for it is let go: a phone has little memory to keep it in.
 */
import {
  canShareFiles,
  downloadBlob,
  dropReadyFile,
  markShared,
  type ReadyFile,
  readyFile,
  shareFile,
  sharesWithoutPassword,
} from '@pdf-editor/app-core/save';
import { type DocumentId, documentSources, workspaceStore } from '@pdf-editor/app-core/workspace';
import { useEffect, useRef, useState } from 'react';

/** A changed document is made into a file once it has been read this long, ahead of the press. */
const AHEAD_MS = 1500;
/** Up to this size of its sources; a larger one costs a phone too much to do unasked. */
const AHEAD_BYTES = 8 * 1024 * 1024;
/** The bar says that a file was saved for this long. */
const SAID_MS = 2200;

/** Where handing over stands; undefined while there is nothing to say. */
export type Sharing =
  /** Its copy will have no password: go on? `failed`: it was to have one, and could not. */
  | { readonly kind: 'password'; readonly failed: boolean }
  | { readonly kind: 'preparing' }
  | { readonly kind: 'ready'; readonly ready: ReadyFile }
  | { readonly kind: 'refused'; readonly ready: ReadyFile }
  | { readonly kind: 'failed' }
  | { readonly kind: 'saved' };

export interface Share {
  readonly now: Sharing | undefined;
  /** False where files are saved to the device instead. */
  readonly sheet: boolean;
  /** The finger is down on the control: a head start. */
  readonly begin: () => void;
  readonly press: () => void;
  /** Goes on past a question, or with the ready file. */
  readonly go: () => void;
  readonly save: () => void;
  readonly close: () => void;
}

export function useShare(
  id: DocumentId | undefined,
  changed: boolean,
  /** It was handed over, and nothing more is said. */
  onOver: () => void,
): Share {
  const over = useRef(onOver);
  useEffect(() => {
    over.current = onOver;
  });
  const [now, setNow] = useState<Sharing | undefined>(undefined);
  const [sheet] = useState(canShareFiles);
  /** The run whose answer counts; one closed or overtaken is heard no more. */
  const run = useRef(0);

  // Another document, or none: what was made of the last one goes.
  const [of, setOf] = useState(id);
  if (of !== id) {
    setOf(id);
    setNow(undefined);
  }
  useEffect(
    () => () => {
      run.current += 1;
      dropReadyFile();
    },
    [id],
  );
  useEffect(() => {
    if (id === undefined || !changed) return;
    const timer = window.setTimeout(() => {
      const { workspace } = workspaceStore.getState();
      const doc = workspace.documents[id];
      const bytes = (doc === undefined ? [] : documentSources(doc)).reduce(
        (sum, source) => sum + (workspace.sources[source]?.byteLength ?? 0),
        0,
      );
      if (doc !== undefined && bytes <= AHEAD_BYTES) void readyFile(id);
    }, AHEAD_MS);
    return () => window.clearTimeout(timer);
  }, [id, changed]);
  const said = now?.kind === 'saved';
  useEffect(() => {
    if (!said) return;
    const timer = window.setTimeout(() => {
      setNow(undefined);
      over.current();
    }, SAID_MS);
    return () => window.clearTimeout(timer);
  }, [said]);

  const save = (ready: ReadyFile) => {
    try {
      downloadBlob(ready.file, ready.file.name);
    } catch {
      setNow({ kind: 'failed' });
      return;
    }
    markShared(ready);
    dropReadyFile();
    setNow({ kind: 'saved' });
  };
  const send = async (ready: ReadyFile, second: boolean) => {
    if (!sheet) {
      save(ready);
      return;
    }
    const own = (run.current += 1);
    setNow(undefined);
    const outcome = await shareFile(ready);
    // Sent is sent, whatever is on the screen by now.
    if (outcome === 'shared') markShared(ready);
    if (run.current !== own) {
      // Pressed twice: what the second one was refused for is over, the sheet was there.
      if (outcome === 'shared' || outcome === 'cancelled') {
        setNow((was) => (was?.kind === 'refused' && was.ready === ready ? undefined : was));
      }
      return;
    }
    if (outcome === 'shared') {
      dropReadyFile();
      over.current();
    }
    if (outcome === 'press' && !second) setNow({ kind: 'ready', ready });
    else if (outcome === 'press' || outcome === 'refused') setNow({ kind: 'refused', ready });
    else setNow(undefined);
  };
  const make = async (lock = true) => {
    if (id === undefined) return;
    const own = (run.current += 1);
    setNow({ kind: 'preparing' });
    const result = await readyFile(id, {}, { lock });
    if (run.current !== own) return;
    if (result.ok) await send(result.ready, false);
    else if (result.code === 'lock-failed') setNow({ kind: 'password', failed: true });
    else setNow(result.code === 'aborted' ? undefined : { kind: 'failed' });
  };

  return {
    now,
    sheet,
    begin: () => {
      if (id !== undefined && now === undefined) void readyFile(id);
    },
    press: () => {
      if (id === undefined || now?.kind === 'preparing') return;
      if (sharesWithoutPassword(id)) setNow({ kind: 'password', failed: false });
      else void make();
    },
    go: () => {
      if (now?.kind === 'ready') void send(now.ready, true);
      else void make(!(now?.kind === 'password' && now.failed));
    },
    save: () => {
      if (now?.kind === 'refused') save(now.ready);
    },
    close: () => {
      run.current += 1;
      // Being made for a press that is taken back: a phone does not go on for nothing.
      if (now?.kind === 'preparing') dropReadyFile();
      setNow(undefined);
    },
  };
}
