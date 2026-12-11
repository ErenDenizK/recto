/**
 * The app a person opens (DSN-105): one stage the size of the window, its pieces from the
 * proportion system, its colours from the theme. With no document it shows the opening screen;
 * with one, the reader fills the stage and the reading frame floats over it, glass refracting
 * the pages. Closing the last document brings the opening screen back.
 *
 * - **Ways in.** "Open a PDF" and Mod+O (the file picker), a drop anywhere on the window, a
 *   recent file (through its stored handle, the browser asking for permission when it must;
 *   the file dialog where there is no handle) and the sample. Files go through app-core, which
 *   records them in Recents (`reader/open.ts`).
 * - **Glass.** The reader's painted canvases are the glass's backdrop (`readerCanvases()`). The
 *   reader scrolls natively, so the glass is asked for a frame only when something behind it
 *   changed: a scroll, a repaint (a canvas's `data-state`), a page moving (a sheet's `style`),
 *   a mount; pieces and the tone wake it themselves. At rest nothing runs.
 * - **The ground** is the stage's own background (`--ground`): the reader is transparent over it.
 *   A drawn sky or an image is that one CSS background plus `setGround()` on the stage's glass
 *   layer; nothing else in the frame paints the ground.
 * - **Export** hands the file back through the save core (`saveCopy`: picker or download,
 *   verified); nothing can be edited yet, so it is the file as it was opened.
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import {
  dragHasFiles,
  filesFromDataTransfer,
  loadRecents,
  pickPdfFiles,
  type RecentEntry,
  recentsStore,
  reopenRecent,
} from '@pdf-editor/app-core/files';
import { saveCopy, watchSavedMarks } from '@pdf-editor/app-core/save';
import { passwordStore, requestPassword, workspaceStore } from '@pdf-editor/app-core/workspace';
import { use, useEffect, useRef, useState } from 'react';

import { EDGE, fontsReady, Stage, sys as makeSys, usePageSource, useStage } from '../design';
import { m } from '../i18n';
import { PagesLayer } from '../pages';
import { Reader, readerCanvases } from '../reader';
import { type OpenFailure, openFiles, openTheSample } from '../reader/open';
import { useStore } from '../reader/use-store';
import { type Notice, NoticeLine, PasswordCard } from './Notices';
import { Opening, openingCard, underCard } from './Opening';
import { ReadingFrame } from './ReadingFrame';
import { useSize, useTheme, useWindowSize } from './screen';
import styles from './shell.module.css';
import { documentName } from './words';

// Lengths that come from text are measured in the loaded faces, so the shell waits for them.
const fonts = fontsReady();

export function Shell() {
  use(fonts);
  const theme = useTheme();
  const size = useSize();
  const { w, h } = useWindowSize();
  const s = makeSys(size, { w, h });
  const ws = useStore(workspaceStore, (state) => state.workspace);
  const opening = useStore(workspaceStore, (state) => state.opening);
  const request = useStore(passwordStore, (state) => state.queue[0]);
  const asked = useStore(passwordStore, (state) => state.queue.length);
  const recents = useStore(recentsStore, (state) => state.entries);
  const [notice, setNotice] = useState<Notice | undefined>(undefined);
  // Whether the opening screen came back from a close (its main action then takes focus).
  const [returned, setReturned] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Read or pages (DSN-108): the pages mode's grid takes the reader's place on the backdrop.
  const [mode, setMode] = useState<'read' | 'pages'>('read');
  const doc = ws.activeDocument === undefined ? undefined : ws.documents[ws.activeDocument];

  const report = (failure: OpenFailure | undefined) => setNotice(failure);
  const pick = () => {
    setNotice(undefined);
    void pickPdfFiles(m.reader_file_type()).then(openFiles).then(report);
  };
  const sample = () => {
    setNotice(undefined);
    void openTheSample().then(report);
  };
  // Straight from the press: the browser's permission prompt needs its activation.
  const reopen = (entry: RecentEntry) => {
    setNotice(undefined);
    void reopenRecent(entry).then(async (result) => {
      if (result.ok) report(await openFiles([result.file]));
      else if (result.reason === 'missing') {
        setNotice({ kind: 'missing', name: documentName(entry.name) });
      } else if (result.reason === 'no-handle') {
        // No handle in this browser (or a dropped file): the file dialog finds it again.
        report(await openFiles(await pickPdfFiles(m.reader_file_type())));
      }
      // Denied: the person said no to the browser; there is nothing to tell them.
    });
  };
  const close = () => {
    if (ws.activeDocument === undefined) return;
    setReturned(true);
    setMode('read');
    workspaceStore.getState().closeDocument(ws.activeDocument);
  };
  // Tries the same open again, without the person choosing it again: the file the engine failed
  // on, or the sample.
  const retry = (failure: Notice) => {
    setNotice(undefined);
    if (failure.kind === 'engine' && failure.file !== undefined) {
      void openFiles([failure.file]).then(report);
    } else void openTheSample().then(report);
  };
  const exportCopy = () => {
    if (doc === undefined) return;
    setNotice(undefined);
    setExporting(true);
    void saveCopy(doc.id, { pickerDescription: m.reader_file_type() }).then((outcome) => {
      setExporting(false);
      if (outcome.kind === 'failed') setNotice({ kind: 'export', name: outcome.name });
    });
  };

  // Recents come from the device; the saved marks start before the first open (the export of
  // an unchanged file hands back its own bytes); locked files ask through the password queue.
  useEffect(() => {
    void loadRecents();
    const unwatch = watchSavedMarks();
    const service = getEngineService();
    service.setPasswordPrompt(requestPassword);
    return () => {
      unwatch();
      service.setPasswordPrompt(undefined);
    };
  }, []);

  // A drop anywhere on the window opens what was dropped; Mod+O opens the picker; Escape
  // dismisses a state line.
  const live = useRef({ pick, notice });
  useEffect(() => {
    live.current = { pick, notice };
  });
  useEffect(() => {
    let depth = 0;
    const enter = (event: DragEvent) => {
      if (!dragHasFiles(event.dataTransfer)) return;
      depth += 1;
      setDragging(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (event: DragEvent) => {
      if (!dragHasFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const drop = (event: DragEvent) => {
      depth = 0;
      setDragging(false);
      if (!event.dataTransfer || !dragHasFiles(event.dataTransfer)) return;
      event.preventDefault();
      // Read now: the browser empties the transfer once this handler returns.
      const files = filesFromDataTransfer(event.dataTransfer, () => true);
      setNotice(undefined);
      void files.then(openFiles).then(setNotice);
    };
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        live.current.pick();
      } else if (event.key === 'Escape' && live.current.notice !== undefined) {
        setNotice(undefined);
      }
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
      window.removeEventListener('keydown', key);
    };
  }, []);

  /** The frame's pieces float 16 from the edges, T thick: the pages keep that room at both ends. */
  const insetY = 2 * EDGE + s.T;
  const card = openingCard(s, recents.length);
  const line =
    notice === undefined ? null : (
      <NoticeLine
        notice={notice}
        top={doc === undefined ? underCard(card) : undefined}
        onRetry={
          notice.kind === 'engine' || notice.kind === 'sample' ? () => retry(notice) : undefined
        }
        onDismiss={() => setNotice(undefined)}
      />
    );

  return (
    <div className={styles.app}>
      <Stage
        // A new size is a new frame: its pieces start at their new rects, not sprung there.
        key={size}
        name="app"
        label={m.wordmark()}
        size={size}
        theme={theme}
        width={w}
        height={h}
        backdrop={
          doc !== undefined && mode === 'pages' ? (
            <PagesLayer insetY={insetY} onRead={() => setMode('read')} />
          ) : (
            <ReaderLayer insetY={insetY} />
          )
        }
      >
        {doc === undefined ? (
          <Opening
            recents={recents}
            covered={request !== undefined}
            noticed={notice !== undefined}
            returned={returned}
            onOpen={pick}
            onSample={sample}
            onRecent={reopen}
          />
        ) : (
          <ReadingFrame
            key={doc.id}
            title={doc.title}
            pageCount={doc.pages.length}
            mode={mode}
            onMode={setMode}
            exporting={exporting}
            onExport={exportCopy}
            onClose={close}
          />
        )}
        {request === undefined ? (
          line
        ) : (
          <PasswordCard key={request.id} request={request} waiting={opening > 1 || asked > 1} />
        )}
        <div className={styles.drop} data-dropping={dragging || undefined} aria-hidden="true">
          <span>{m.drop_release()}</span>
        </div>
        <p className={styles.status} role="status">
          {opening > 0 && request === undefined ? m.reader_opening() : ''}
        </p>
      </Stage>
    </div>
  );
}

/** The reader's canvases as the glass's page sources: viewport px are stage px here. */
function readPages() {
  return readerCanvases().map((c) => ({
    canvas: c.canvas,
    revision: c.revision,
    box: { x: c.box.left, y: c.box.top, w: c.box.width, h: c.box.height },
  }));
}

/** The reader on the stage, feeding the glass and waking it when what is behind it changed. */
function ReaderLayer({ insetY }: { readonly insetY: number }) {
  const { wake } = useStage();
  const ref = useRef<HTMLDivElement>(null);
  usePageSource(readPages);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const capture = { capture: true, passive: true } as const;
    // Scroll does not bubble; a capturing listener on an ancestor still hears it.
    el.addEventListener('scroll', wake, capture);
    const observer = new MutationObserver(wake);
    observer.observe(el, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'data-state', 'data-bucket'],
    });
    return () => {
      el.removeEventListener('scroll', wake, capture);
      observer.disconnect();
    };
  }, [wake]);
  return (
    <div ref={ref} className={styles.reader}>
      <Reader insetY={insetY} />
    </div>
  );
}
