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
 * - **Modes.** Read, edit (DSN-109) and pages (DSN-108). Between reading and the pages mode the
 *   pages on screen travel to their new places (`pages/flight.ts`, DSN-119): they board as one
 *   mode is left and land, in the flight layer over the backdrop, once the other has laid out.
 * - **The ground** is the stage's drawn sky (`ground="sky"`, design/ground.ts, DSN-107): the reader
 *   is transparent over it and the glass refracts it; nothing else in the frame paints it.
 * - **Save** (DSN-110), the solid button and Mod+S, goes through the save core
 *   (`saveDocument`): over the file where the browser holds its handle, asking "Replace?" the
 *   first time this session (its quiet answer saves a copy instead); through the save picker
 *   where there is one, keeping the file it chose for the next Save; else a download. Save a
 *   copy is in the more menu. A failure is one line.
 * - **Print** (DSN-113, PF-32), the more menu's row and Mod+P, prints the document as it now
 *   stands through the browser's print dialog (`print/`); a failure is one line.
 * - **The session** (`app/session.ts`) keeps every change on this device as it is made and
 *   brings the documents back at launch; the stage stays bare until then, so neither the opening
 *   screen nor a restored page before its edits are replayed flashes by. A full device is said
 *   in one line when a write fails.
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
import {
  isInFile,
  saveCopy,
  saveDocument,
  savedStore,
  watchSavedMarks,
} from '@pdf-editor/app-core/save';
import { passwordStore, requestPassword, workspaceStore } from '@pdf-editor/app-core/workspace';
import { use, useEffect, useRef, useState } from 'react';

import {
  EDGE,
  fontsReady,
  IconFile,
  Stage,
  sys as makeSys,
  usePageSource,
  useStage,
} from '../design';
import { m } from '../i18n';
import { IconForget } from '../menu/icons';
import { useAppearance } from '../menu/preferences';
import { moreRows } from '../menu/rows';
import { PagesLayer } from '../pages';
import { board, type Arrival as Landing, land } from '../pages/flight';
import { PrintLine } from '../print/PrintLine';
import { Reader, readerCanvases } from '../reader';
import { type OpenFailure, openFiles, openTheSample } from '../reader/open';
import { useStore } from '../reader/use-store';
import { type Notice, NoticeLine, PasswordCard, QuestionCard } from './Notices';
import { Opening, openingCard, underCard } from './Opening';
import { type FrameMode, ReadingFrame } from './ReadingFrame';
import { useSize, useTheme, useWindowSize } from './screen';
import { appSession, launch } from './session';
import styles from './shell.module.css';
import { documentName } from './words';

// Lengths that come from text are measured in the loaded faces, so the shell waits for them.
const fonts = fontsReady();

/** A question in a card: replace the file Save writes over, or forget everything. */
type Question =
  | { readonly kind: 'replace'; readonly name: string; readonly answer: (yes: boolean) => void }
  | { readonly kind: 'forget' };

/** Modifier + `key` alone (Ctrl on Windows and Linux, Cmd on a Mac). */
const mod = (event: KeyboardEvent, key: string) =>
  (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === key;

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
  const marks = useStore(savedStore, (state) => state.marks);
  const appearance = useAppearance();
  const [notice, setNotice] = useState<Notice | undefined>(undefined);
  // Until the launch has looked for kept work, the opening screen waits (DSN-110).
  const [launching, setLaunching] = useState(true);
  const [question, setQuestion] = useState<Question | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  // Whether the opening screen came back from a close (its main action then takes focus).
  const [returned, setReturned] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Read, edit (DSN-109) or pages (DSN-108): the pages mode's grid takes the reader's place on
  // the backdrop.
  const [mode, setMode] = useState<FrameMode>('read');
  // The pages on screen board as reading and the pages mode give way to each other.
  const changeMode = (next: FrameMode) => {
    if ((next === 'pages') !== (mode === 'pages')) board(mode === 'pages' ? 'pages' : 'read');
    setMode(next);
  };
  // A restored document shows once its edits are replayed: never first as it was opened.
  const doc =
    launching || ws.activeDocument === undefined ? undefined : ws.documents[ws.activeDocument];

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
  // Both straight from the press: the question, the write prompt and the picker need it.
  const copy = () => {
    if (doc === undefined) return;
    setNotice(undefined);
    void saveCopy(doc.id, { pickerDescription: m.reader_file_type() }).then((outcome) => {
      if (outcome.kind === 'failed') setNotice({ kind: 'save', name: outcome.name });
    });
  };
  const save = () => {
    if (doc === undefined || saving || isInFile(ws, doc.id)) return;
    setNotice(undefined);
    setSaving(true);
    void saveDocument(doc.id, {
      confirmReplace: (name) =>
        new Promise<boolean>((resolve) =>
          setQuestion({
            kind: 'replace',
            name,
            answer: (yes) => {
              setQuestion(undefined);
              resolve(yes);
            },
          }),
        ),
      pickerDescription: m.reader_file_type(),
    }).then((outcome) => {
      setSaving(false);
      if (outcome.kind === 'failed') setNotice({ kind: 'save', name: outcome.name });
    });
  };
  // Forgetting reloads the page: what is left is the first launch.
  const forget = () => {
    setQuestion(undefined);
    void Promise.all([appSession(), import('../menu/forget')])
      .then(([session, { forgetAll }]) => forgetAll(session))
      .finally(() => window.location.reload());
  };
  // Loaded when first used: reading never waits for it.
  const print = () => {
    if (doc === undefined) return;
    setNotice(undefined);
    const name = doc.title;
    void import('../print')
      .then(({ printDocument }) => printDocument(doc.id))
      .catch(() => 'failed' as const)
      .then((outcome) => {
        if (outcome === 'failed') setNotice({ kind: 'print', name });
      });
  };
  const flush = () => appSession().then((session) => session.flush());
  // Without a document the same menu holds what makes sense without one (no copy, print or
  // close).
  const menuRows = moreRows({
    appearance,
    shown: theme,
    onSaveCopy: doc === undefined ? undefined : copy,
    onPrint: doc === undefined ? undefined : print,
    onForget: () => setQuestion({ kind: 'forget' }),
    onClose: doc === undefined ? undefined : close,
    beforeReload: flush,
  });

  // Recents come from the device; the saved marks start before the first open (the export of
  // an unchanged file hands back its own bytes); locked files ask through the password queue.
  useEffect(() => {
    void loadRecents();
    const unwatch = watchSavedMarks();
    // Kept work comes back before the opening screen shows; a full device is said once a write
    // fails for it.
    let live = true;
    let stopFull: (() => void) | undefined;
    void launch().then((said) => {
      if (!live) return;
      setLaunching(false);
      if (said !== undefined) setNotice(said);
    });
    void appSession().then((session) => {
      if (!live) return;
      stopFull = session.status.subscribe((now, was) => {
        if (now.writeFailed === 'quota' && was.writeFailed !== 'quota') {
          setNotice({ kind: 'session-full' });
        }
      });
    });
    const service = getEngineService();
    service.setPasswordPrompt(requestPassword);
    return () => {
      live = false;
      stopFull?.();
      unwatch();
      service.setPasswordPrompt(undefined);
    };
  }, []);

  // A drop anywhere on the window opens what was dropped; Mod+O opens the picker, Mod+P prints;
  // Escape dismisses a state line.
  const live = useRef({ pick, save, print, notice });
  useEffect(() => {
    live.current = { pick, save, print, notice };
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
      if (mod(event, 'o') && !event.shiftKey) {
        event.preventDefault();
        live.current.pick();
      } else if (mod(event, 's') && !event.shiftKey) {
        // Never the browser's "Save page as": with nothing to save it does nothing.
        event.preventDefault();
        live.current.save();
      } else if (mod(event, 'p') && !event.shiftKey) {
        // Never the browser's print of the app: with no document it does nothing.
        event.preventDefault();
        live.current.print();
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
  const action =
    notice?.kind === 'engine' || notice?.kind === 'sample'
      ? { label: m.notice_retry(), run: () => retry(notice) }
      : notice?.kind === 'session-damaged'
        ? {
            label: m.session_discard(),
            run: () => {
              setNotice(undefined);
              void appSession().then((session) =>
                Promise.all(notice.tabIds.map((id) => session.discard(id))),
              );
            },
          }
        : undefined;
  const line =
    notice === undefined ? null : (
      <NoticeLine
        notice={notice}
        top={doc === undefined ? underCard(card) : undefined}
        action={action}
        onDismiss={() => setNotice(undefined)}
      />
    );
  const asking =
    question?.kind === 'replace' ? (
      <QuestionCard
        name="replace"
        icon={<IconFile />}
        title={m.save_replace_title({ name: question.name })}
        text={m.save_replace_text()}
        answers={[
          { label: m.save_cancel(), run: () => question.answer(false) },
          {
            label: m.save_copy(),
            run: () => {
              question.answer(false);
              copy();
            },
          },
        ]}
        primary={{ label: m.save_replace(), run: () => question.answer(true) }}
      />
    ) : question?.kind === 'forget' ? (
      <QuestionCard
        name="forget"
        icon={<IconForget />}
        title={m.menu_forget_title()}
        text={m.menu_forget_text()}
        answers={[{ label: m.menu_forget_cancel(), run: () => setQuestion(undefined) }]}
        primary={{ label: m.menu_forget_confirm(), run: forget }}
        careful
      />
    ) : null;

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
        ground="sky"
        backdrop={
          launching ? null : (
            <>
              {doc !== undefined && mode === 'pages' ? (
                <PagesLayer insetY={insetY} onRead={() => changeMode('read')} />
              ) : (
                <ReaderLayer insetY={insetY} links={mode === 'read'} />
              )}
              <div className={styles.flight} data-flight="" aria-hidden="true" />
            </>
          )
        }
      >
        {doc === undefined ? (
          launching ? null : (
            <Opening
              recents={recents}
              covered={request !== undefined || question !== undefined}
              noticed={notice !== undefined}
              returned={returned}
              menuRows={menuRows}
              onOpen={pick}
              onSample={sample}
              onRecent={reopen}
            />
          )
        ) : (
          <ReadingFrame
            key={doc.id}
            title={doc.title}
            pageCount={doc.pages.length}
            mode={mode}
            onMode={changeMode}
            save={saving ? 'saving' : isInFile(ws, doc.id, marks) ? 'saved' : 'changed'}
            onSave={save}
            menuRows={menuRows}
          />
        )}
        {request !== undefined ? (
          <PasswordCard
            key={request.id}
            request={request}
            waiting={opening > 1 || asked > 1}
            again={launching}
          />
        ) : (
          (asking ?? line ?? <PrintLine />)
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
function ReaderLayer({ insetY, links }: { readonly insetY: number; readonly links: boolean }) {
  const { wake, stage } = useStage();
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
  // Pages flying in from the pages mode land on the reader's pages in view (DSN-119).
  const laid = (viewport: HTMLElement) => {
    const view = viewport.getBoundingClientRect();
    const pages = new Map<number, Landing>();
    for (const sheet of viewport.querySelectorAll<HTMLElement>('[data-page-index]')) {
      const r = sheet.getBoundingClientRect();
      if (r.bottom > view.top && r.top < view.bottom) {
        pages.set(Number(sheet.dataset.pageIndex), { sheet });
      }
    }
    land('read', stage.current?.querySelector('[data-flight]') ?? null, pages, wake);
  };
  return (
    <div ref={ref} className={styles.reader}>
      <Reader insetY={insetY} links={links} onLaid={laid} />
    </div>
  );
}
