/**
 * The app a person opens (DSN-105): one stage the size of the window, its pieces from the
 * proportion system, its colours from the theme. With no document it shows the opening screen;
 * with one, the reader fills the stage and the reading frame floats over it, glass refracting
 * the pages. Closing the document brings the opening screen back.
 *
 * - **Home** (DSN-137). The wordmark, and the browser's Back (`place.ts`), lay the document down on
 *   its sheet of the opening screen the way closing does, and it stays open: its changes and undo
 *   steps are the store's (`focusDocument`), its page and zoom the reader's. No document shown is
 *   what "home" is; the last one shown is the first of `documentOrder`, and Escape or Forward
 *   returns to it. The opening screen is the one place where several open documents are seen.
 *   Closing one whose file lacks changes asks first.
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
 *   copy is in the more menu. A failure is one line. Words still being typed are in no file: Save
 *   is on while there are some, and takes them first; what the written file would lose, its
 *   password or the validity of its signature, is said before, once per document (DSN-157).
 * - **Print** (DSN-113, PF-32), the more menu's row and Mod+P, prints the document as it now
 *   stands through the browser's print dialog (`print/`); a failure is one line.
 * - **The session** (`app/session.ts`) keeps every change on this device as it is made and
 *   brings the documents back at launch; the stage stays bare until then, so neither the opening
 *   screen nor a restored page before its edits are replayed flashes by. A full device is said
 *   in one line when a write fails.
 * - **Arriving and leaving** (DSN-126). The control that opens a file (the sample's row, a recent
 *   file's row, "Open a PDF" for a file chosen or dropped) keeps its pressed look from the frame
 *   after the press until the file is open or has failed. Then the opening screen fades out with
 *   its glass over `--pop-out`, and then the pages and the reading frame fade in together over
 *   `--pop-in`, a page fading on as its first bitmap is drawn (`reader/PageSheet.tsx`). The
 *   reader is laid out with the frame, so no page is seen, scrolled or reached by a key before
 *   the frame and its keys are there. The wordmark stands still: it is at
 *   the same place on both screens (DSN-107). Closing runs the other way: the document, its pages,
 *   pieces and glass fade out together, it is closed, and the opening screen fades in; nothing of
 *   the document stays behind. Under reduced motion the fades stay, short.
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import {
  beginRemoval,
  coversStore,
  dragHasFiles,
  filesFromDataTransfer,
  loadCovers,
  loadRecents,
  pickPdfFiles,
  recentsStore,
  removedStore,
  removeRecent,
  reopenRecent,
} from '@pdf-editor/app-core/files';
import { whenIdle } from '@pdf-editor/app-core/annotations';
import { beginClosing } from '@pdf-editor/app-core/session';
import {
  isInFile,
  saveCopy,
  saveLosses,
  type SaveLosses,
  saveDocument,
  savedStore,
  watchSavedMarks,
} from '@pdf-editor/app-core/save';
import { viewStore } from '@pdf-editor/app-core/viewer';
import {
  type DocumentId,
  documentSources,
  type PasswordRequest,
  passwordStore,
  requestPassword,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import {
  type ReactNode,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  barEnd,
  EDGE,
  fontsReady,
  IconFile,
  Stage,
  sys as makeSys,
  useDock,
  usePageSource,
  useStage,
} from '../design';
import { editStore, typedNow } from '../edit/store';
import { leaveReplacing } from '../find';
import { draftStore, fieldsTyped, leaveFields, onFieldFailed } from '../forms/drafts';
import { m } from '../i18n';
import { IconForget } from '../menu/icons';
import { useAppearance } from '../menu/preferences';
import { useInstall } from '../menu/install';
import { moreRows } from '../menu/rows';
import { onMissing, reload, sayMissing, useCanReload } from '../offline/missing';
import { NoteLayer } from '../notes/NoteLayer';
import { leaveNote, noteStore, noteTyped, onNoteFailing } from '../notes/state';
import { RecognizingLine } from '../ocr/RecognizingLine';
import type { CropDialog } from '../crop';
import { PagesLayer } from '../pages';
import { board, type Arrival as Landing, land, layDown, pickUp } from '../pages/flight';
import { pagesUi, usePagesUi } from '../pages/ui';
import { PrintLine } from '../print/PrintLine';
import { Reader, readerCanvases } from '../reader';
import { type OpenFailure, openFiles, openTheSample } from '../reader/open';
import { setPageOverlay } from '../reader/overlay';
import { onTextFailed } from '../reader/text/failed';
import { MarkingLine } from '../reader/text/MarkingLine';
import { useStore } from '../reader/use-store';
import { SmallerLine } from '../smaller/SmallerLine';
import {
  type Notice,
  NoticeLine,
  OFFER_W,
  OfferLine,
  PasswordCard,
  QuestionCard,
  WaitingLine,
} from './Notices';
import { offers } from './offer';
import { openOldApp, useOldDocuments } from './old-documents';
import { takeCover } from './cover';
import { type HomeFile, homeFiles, isSample } from './home-files';
import { noticeTop, Opening, type Pending } from './Opening';
import { inTurn } from './in-turn';
import { takeLaunched } from './launch-files';
import { useMissingLetters } from './missing-letters';
import { usePlace } from './place';
import { type FrameMode, ReadingFrame } from './ReadingFrame';
import { useSize, useTheme, useWindowSize } from './screen';
import {
  appSession,
  bringBack,
  discardOf,
  launch,
  discardText,
  throwAway,
  unkept,
  type WaitingFile,
  waitingWork,
} from './session';
import styles from './shell.module.css';

// Lengths that come from text are measured in the loaded faces, so the shell waits for them.
const fonts = fontsReady();

/** A document's cover is taken this long after it came on screen. */
const COVER_MS = 1200;
/** A save that is done sooner says nothing on the way (DSN-145). */
const SAYS_SAVING_MS = 300;
/** The cover of `id`, if given, then of every other open document that has none (`home-files.ts`). */
async function takeCovers(id?: DocumentId): Promise<void> {
  if (id !== undefined) await takeCover(id);
  await loadCovers();
  const { workspace } = workspaceStore.getState();
  const { entries } = recentsStore.getState();
  for (const file of homeFiles(workspace, entries, savedStore.getState().marks)) {
    if (file.open === undefined || file.locked) continue;
    if (coversStore.getState().covers[file.id] === undefined) await takeCover(file.open);
  }
}
/** The sheet of file `id` on the opening screen. */
const sheetOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`);
/** Narrower than this, an offer in the middle would reach the lines in the bottom corners. */
const OFFER_ROOM = OFFER_W + 2 * 240;
/** The opening screen has no glass over its sheets to wake. */
const noWake = () => undefined;

/** The layer sheets and pages fly in, over both screens' pages and under the glass. */
const flightLayer = () => document.querySelector<HTMLElement>('[data-flight]');

/**
 * A question in a card: write a file that loses its password or its signature (DSN-157), replace
 * the file Save writes over, close a document whose changes are in no file, throw away work that
 * waits (DSN-150), or forget everything.
 */
type Asked =
  | { readonly kind: 'losses'; readonly name: string; readonly text: string }
  | { readonly kind: 'replace' | 'close'; readonly name: string }
  | { readonly kind: 'discard'; readonly work: readonly WaitingFile[] }
  | { readonly kind: 'forget' };
type Question = Asked & { readonly answer: (yes: boolean) => void };

const endCropping = () => pagesUi.set({ cropping: undefined });

/** What the stage shows: the opening screen or the reading frame. */
type ScreenKind = 'opening' | 'frame';
/** A screen on its way out, or on its way in (DSN-126). */
type Phase = 'leaving' | 'arriving';

/**
 * The passages a piece of the reading frame leaves by (DSN-119): the page pill's corner, the edit
 * mode's rail and its bottom band. A screen that comes in takes them over, so no copy of the
 * frame's pieces outlives the frame's fade (DSN-126).
 */
const FRAME_PASSAGES = ['corner', 'rail', 'band'] as const;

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
  // The card stays while its password is tried: a wrong one is asked again on the same card.
  const [card, setCard] = useState<{ readonly key: number; readonly request: PasswordRequest }>();
  const recents = useStore(recentsStore, (state) => state.entries);
  const marks = useStore(savedStore, (state) => state.marks);
  const appearance = useAppearance();
  const [notice, setNotice] = useState<Notice | undefined>(undefined);
  // Until the launch has looked for kept work, the opening screen waits (DSN-110).
  const [launching, setLaunching] = useState(true);
  const [question, setQuestion] = useState<Question | undefined>(undefined);
  const [saving, setSaving] = useState<'saving' | 'writing' | undefined>();
  if (request !== undefined && request !== card?.request) {
    const same = request.incorrect && request.fileName === card?.request.fileName;
    setCard({ key: same ? card.key : request.id, request });
  } else if (request === undefined && card !== undefined && opening === 0 && !launching) {
    setCard(undefined);
  }
  /** A question stands in front of the page: what is behind stands still, out of reach. */
  const cropping = usePagesUi((ui) => ui.cropping);
  // Loaded when it is first asked for (DSN-195).
  const [Crop, setCrop] = useState<typeof CropDialog>();
  useEffect(() => {
    if (cropping === undefined || Crop !== undefined) return;
    import('../crop').then(
      (crop) => setCrop(() => crop.CropDialog),
      () => {
        endCropping();
        sayMissing();
      },
    );
  }, [cropping, Crop]);
  const crops = cropping !== undefined && Crop !== undefined;
  const covered = card !== undefined || question !== undefined || crops;
  // What is being taken off the opening screen is out of sight while the way back is offered.
  const removed = useStore(removedStore, (state) => state);
  const offer = useSyncExternalStore(offers.subscribe, offers.get);
  const inFields = useStore(draftStore, fieldsTyped);
  const inNote = useStore(noteStore, noteTyped);
  const typed = useStore(editStore, typedNow) || inFields || inNote;
  const dock = useDock();
  // Changed work kept here that is not open: said at each start, and on its sheet until the person
  // brings it back or throws it away (DSN-150).
  const [waiting, setWaiting] = useState<readonly WaitingFile[]>([]);
  // Where it was closed: over a document it goes by itself, and the opening screen still says it.
  const [waitingClosed, setWaitingClosed] = useState<ScreenKind | undefined>(undefined);
  // On the opening screen: whether a sheet of it is out of view, where alone a line says it.
  const [waitingAway, setWaitingAway] = useState(false);
  const files = homeFiles(
    { ...ws, documentOrder: ws.documentOrder.filter((id) => id !== removed.document) },
    recents.filter(({ id }) => id !== removed.entry),
    marks,
    waiting,
  );
  // The control whose file is being opened, and the files as they were listed when it was
  // pressed: the list holds still under the pressed sheet until the screen has gone (DSN-126).
  const [pending, setPending] = useState<Pending | undefined>(undefined);
  const [listed, setListed] = useState(files);
  const [listedCovers, setListedCovers] = useState(coversStore.getState().covers);
  const covers = useStore(coversStore, (state) => state.covers);
  const press = (control: Pending) => {
    // The offer is the opening screen's: a document coming in ends it before its own undo begins.
    offers.end();
    setPending(control);
    setListed(files);
    setListedCovers(covers);
  };
  // The document being left for the opening screen, closing or staying open: it stays on the
  // stage until it has faded out (DSN-126). One that closes is closed for the kept session from the
  // press on (PF-39), until `closed` says that it is.
  const [leaving, setLeaving] = useState<
    { readonly id: DocumentId; readonly closed: (() => void) | undefined } | undefined
  >(undefined);
  // Whether the opening screen came back from a document (its sheet then takes focus).
  const [returned, setReturned] = useState(false);
  // The sheet the document's page goes back to, and whether that page is the one on it.
  const [home, setHome] = useState<{ readonly to: string | undefined; readonly other: boolean }>();
  const [dragging, setDragging] = useState(false);
  // Read, edit (DSN-109) or pages (DSN-108): the pages mode's grid takes the reader's place on
  // the backdrop.
  const [mode, setMode] = useState<FrameMode>('read');
  // The pages on screen board as reading and the pages mode give way to each other.
  const changeMode = (next: FrameMode) => {
    if ((next === 'pages') !== (mode === 'pages')) board(mode === 'pages' ? 'pages' : 'read');
    // Work begun is no time to be asked about other work: the opening screen still says it.
    if (next !== 'read') setWaitingClosed((was) => was ?? 'frame');
    setMode(next);
  };
  // A restored document shows once its edits are replayed: never first as it was opened.
  const doc =
    launching || ws.activeDocument === undefined ? undefined : ws.documents[ws.activeDocument];

  // The screen the stage should show, and the one it shows: they differ while one leaves and
  // the other has not come in yet (DSN-126). At launch the first comes without a fade.
  const target: ScreenKind | null = launching
    ? null
    : doc === undefined || leaving !== undefined
      ? 'opening'
      : 'frame';
  const [shown, setShown] = useState<ScreenKind | null>(target);
  const [phase, setPhase] = useState<Phase | undefined>(undefined);
  if (target !== shown && phase !== 'leaving') {
    if (shown === null) setShown(target);
    else setPhase('leaving');
  }
  if (shown !== 'opening' && waitingAway) setWaitingAway(false);
  // Over a document it is said at a start only: the opening screen's sheets have said it since.
  if (shown === 'opening' && waitingClosed === undefined) setWaitingClosed('frame');
  // The screen that left is gone: the document is laid down (its last change done, so the change
  // is not taken back as the history moves under it), and closed if it closes; the next screen
  // comes in.
  const gone = useRef(false);
  const left = () => {
    if (gone.current) return;
    gone.current = true;
    const next = () => {
      gone.current = false;
      setLeaving(undefined);
      setPending(undefined);
      setShown(null);
      setPhase('arriving');
    };
    if (leaving === undefined) {
      const paper = document.querySelector<HTMLElement>('[data-row][aria-busy] [data-paper]');
      pickUp(paper, flightLayer());
      next();
      return;
    }
    void whenIdle().then(() => {
      setMode('read');
      const { focusDocument, closeDocument, workspace } = workspaceStore.getState();
      // A file dropped meanwhile is open: it is shown, not the opening screen.
      const { activeDocument: active } = workspace;
      focusDocument(null);
      if (leaving.closed !== undefined) {
        leaving.closed();
        closeDocument(leaving.id);
      }
      if (active !== undefined && active !== leaving.id) focusDocument(active);
      next();
    });
  };

  // The pages: not laid out while the opening screen leaves, so nothing of the reader is there
  // (to see, to scroll, to reach by a key) before the frame is; coming in with the frame, going
  // out with the document as it closes.
  const scene: Phase | 'waiting' | undefined =
    leaving !== undefined
      ? phase === 'leaving'
        ? 'leaving'
        : undefined
      : doc !== undefined && shown !== 'frame'
        ? 'waiting'
        : shown === 'frame' && phase === 'arriving'
          ? 'arriving'
          : undefined;
  // What an opening ends with, if anything: its press cleared the line, and the document it
  // brought may have a word of its own there by now.
  const report = (said: Notice | undefined) => {
    if (said !== undefined) setNotice(said);
  };
  // An open the pressed control waits for: it ends when the opening screen has left (`left`), or
  // now when no document is shown (a failure, a skipped password).
  const opened = (failure: OpenFailure | undefined) => {
    report(failure);
    if (workspaceStore.getState().workspace.activeDocument === undefined) setPending(undefined);
  };
  // Leaves the text being typed in the document on screen, if one is, and waits for its changes:
  // another document may be shown then. False when the editor still asks something.
  const settled = async (): Promise<boolean> => {
    if (mode === 'mark' && doc !== undefined) {
      // Without the mode's code nothing is open in it.
      const edit = await import('../edit').catch(() => undefined);
      if (edit !== undefined && !(await edit.finishEditing())) return false;
    }
    if (!(await leaveFields()) || !(await leaveNote())) return false;
    await whenIdle();
    return true;
  };
  // Opens files from "Open a PDF" or a drop, beside what is open.
  const openChosen = async (chosen: readonly File[]) => {
    if (chosen.length === 0) return;
    await leaveReplacing();
    if (!(await settled())) return;
    if (doc !== undefined) void takeCover(doc.id);
    press('open');
    opened(await openFiles(chosen));
  };
  const pick = () => {
    setNotice(undefined);
    void pickPdfFiles(m.reader_file_types(), { photos: true }).then(openChosen);
  };
  const sample = () => {
    if (pending !== undefined) return;
    setNotice(undefined);
    press('sample');
    void openTheSample().then(opened);
  };
  // Straight from the press: the browser's permission prompt needs its activation.
  const reopen = async (file: HomeFile): Promise<void> => {
    const { entry } = file;
    if (entry === undefined) return;
    const result = await reopenRecent(entry);
    if (!result.ok && result.reason !== 'no-handle') {
      setPending(undefined);
      if (result.reason === 'missing') setNotice({ kind: 'missing', name: file.name });
      // Denied: the person said no to the browser; there is nothing to tell them.
      return;
    }
    // No handle in this browser (or a dropped file): the file dialog finds it again.
    const chosen = result.ok ? [result.file] : await pickPdfFiles(m.reader_file_type());
    opened(await openFiles(chosen));
    // The file has changed on the disk since: it is one file, and one sheet.
    if (chosen.some(({ name, size }) => name === entry.name && size !== entry.size)) {
      await removeRecent(entry.id);
    }
  };
  // Work that waits comes back beside what is open, or goes for good (DSN-150).
  const saidAfter = async (said: Notice | undefined) => {
    await lookAgain();
    report(said);
  };
  const lookAgain = async () => setWaiting(await waitingWork(await appSession()));
  const openWaiting = async (work: readonly WaitingFile[], control: Pending) => {
    if (pending !== undefined || leaving !== undefined) return;
    await leaveReplacing();
    if (!(await settled())) return;
    if (doc !== undefined) void takeCover(doc.id);
    setNotice(undefined);
    press(control);
    const said = await bringBack(await appSession(), work);
    await lookAgain();
    report(said);
    // It ends when its document comes in; a password not given leaves the screen as it was.
    const { activeDocument } = workspaceStore.getState().workspace;
    if (activeDocument === undefined || activeDocument === doc?.id) setPending(undefined);
  };
  // Asked once no other question stands; `once`: a yes is for every later one with it.
  const [inOrder] = useState(inTurn);
  const ask = (asked: Asked, once?: string): Promise<boolean> =>
    inOrder((resolve) => {
      setQuestion({
        ...asked,
        answer: (yes) => {
          setQuestion(undefined);
          resolve(yes);
        },
      });
    }, once);
  const discardWaiting = async (work: readonly WaitingFile[]) => {
    if (!(await ask({ kind: 'discard', work }))) return;
    await saidAfter(await throwAway(await appSession(), work));
  };
  // A sheet of the opening screen: an open document as it was left, or the file opened again.
  const openFile = (file: HomeFile) => {
    if (pending !== undefined || leaving !== undefined) return;
    if (file.waiting !== undefined) {
      void openWaiting([file.waiting], { file: file.id });
      return;
    }
    setNotice(undefined);
    press({ file: file.id });
    const id = file.open;
    if (id === undefined) void reopen(file);
    else {
      const shown = ws.documents[id];
      const engine = getEngineService();
      // One not shown for a while waits without the engine's copy of it (DSN-137).
      void Promise.all(
        shown === undefined
          ? []
          : documentSources(shown).map((source) => engine.ensureOpen(source)),
      ).then(() => workspaceStore.getState().focusDocument(id));
    }
  };
  // Asks before a document closes whose changes no file holds.
  const mayClose = async (id: DocumentId): Promise<boolean> => {
    const now = workspaceStore.getState().workspace;
    return isInFile(now, id) || ask({ kind: 'close', name: now.documents[id]?.title ?? '' });
  };
  // Leaves the document for the opening screen: it fades out first, its page on its way to its
  // sheet; then it is laid down open, or closed (`left`). False when it stays.
  const leave = async (close: boolean): Promise<boolean> => {
    // A press while the document is still coming in counts too: it turns round.
    if (doc === undefined || leaving !== undefined || phase === 'leaving') return false;
    if (question !== undefined || request !== undefined) return false;
    const { id } = doc;
    // Leaving ends "All": what is written stays. Save and print wait for it instead.
    await leaveReplacing();
    if (!(await settled()) || (close && !(await mayClose(id)))) return false;
    // What was offered over the document is of no use beside its sheet.
    offers.end();
    const file = files.find(({ open }) => open === id);
    const current = viewStore.getState().currentPage;
    void takeCover(id);
    if (mode !== 'pages') {
      const sheet = document.querySelector<HTMLElement>(
        `[data-reader-viewport] [data-page-index="${current}"]`,
      );
      pickUp(sheet, flightLayer());
    }
    setHome({
      // The sample is no file of the person's: closed, it is the sample's own sheet again.
      to: close && file?.entry === undefined ? (isSample(ws, id) ? 'sample' : undefined) : file?.id,
      other: current !== 0 || file?.locked === true,
    });
    setReturned(true);
    setNotice(undefined);
    setLeaving({ id, closed: close ? beginClosing(id) : undefined });
    return true;
  };
  // Back from the opening screen to the document shown last, if one is open.
  const back = () => {
    const last = files.find((file) => file.open !== undefined);
    if (last !== undefined) openFile(last);
    return last !== undefined;
  };
  usePlace(
    target === null ? undefined : target === 'opening' ? 'home' : 'document',
    () => leave(false),
    () => Promise.resolve(back()),
  );
  // From the opening screen: an open document closes, a file that is not open leaves the list.
  // Either can be put back as it was for a moment (DSN-146).
  const remove = async (file: HomeFile) => {
    const { open, name } = file;
    if (file.waiting !== undefined) return discardWaiting([file.waiting]);
    if (open !== undefined && !(await mayClose(open))) return;
    setNotice(undefined);
    // Before the next one begins: an offer that ends clears what it held.
    offers.end();
    const removal = beginRemoval(open === undefined ? { entry: file.id } : { document: open });
    offers.make({
      text: open === undefined ? m.offer_removed({ name }) : m.offer_closed({ name }),
      undo: () => {
        removal.putBack();
        // The sheet that came back takes the focus.
        requestAnimationFrame(() => sheetOf(file.id)?.focus({ preventScroll: true }));
      },
      end: removal.finish,
    });
  };
  // One message at a time. Over a document a question of Save's only covers what the words it took
  // have just said: that waits for the answer.
  const reads = doc !== undefined;
  useEffect(() => {
    if (notice !== undefined || (covered && !reads)) offers.end();
    else if (covered) offers.hold('covered');
    else offers.free('covered');
  }, [notice, covered, reads]);
  // Tries the same open again, without the person choosing it again: the file the engine failed
  // on, or the sample.
  const retry = (failure: Notice) => {
    setNotice(undefined);
    if (failure.kind === 'engine' && failure.file !== undefined) {
      void openFiles([failure.file]).then(report);
    } else void openTheSample().then(report);
  };
  // Before a file is written: the words being typed are taken, which waits only while there are
  // some, and what the file will not have is said, until it has been agreed to (DSN-157).
  const mayLose = async (id: DocumentId, { password, signature }: SaveLosses): Promise<boolean> => {
    if (!password && !signature) return true;
    const name = workspaceStore.getState().workspace.documents[id]?.title ?? '';
    const text = [
      ...(password ? [m.pocket_share_password()] : []),
      ...(signature ? [m.save_loses_signature()] : []),
    ].join(' ');
    return ask({ kind: 'losses', name, text }, `${id} ${password} ${signature}`);
  };
  const mayWrite = async (id: DocumentId): Promise<boolean> =>
    (!typed || (await settled())) && (await mayLose(id, saveLosses(id)));
  // The file could not be given its password (PF-51): the same is asked, before it is written.
  const confirmUnlocked = (id: DocumentId): Promise<boolean> =>
    mayLose(id, { password: true, signature: false });
  // Both straight from the press: the question, the write prompt and the picker need it.
  const copy = async () => {
    if (doc === undefined) return;
    setNotice(undefined);
    if (!(await mayWrite(doc.id))) return;
    const outcome = await saveCopy(doc.id, {
      pickerDescription: m.reader_file_type(),
      confirmUnlocked: () => confirmUnlocked(doc.id),
    });
    if (outcome.kind === 'failed') setNotice({ kind: 'save', name: outcome.name });
  };
  const inFile = doc !== undefined && !typed && isInFile(ws, doc.id, marks);
  const save = async () => {
    if (doc === undefined || saving !== undefined || inFile) return;
    setNotice(undefined);
    setSaving('saving');
    if (!(await mayWrite(doc.id))) {
      setSaving(undefined);
      return;
    }
    let clock: ReturnType<typeof setTimeout> | undefined;
    const questions = {
      confirmReplace: (name: string) => ask({ kind: 'replace', name }),
      pickerDescription: m.reader_file_type(),
      confirmUnlocked: () => {
        // It comes after a first build, which may have been slow.
        clearTimeout(clock);
        clock = undefined;
        setSaving('saving');
        return confirmUnlocked(doc.id);
      },
    };
    const outcome = await saveDocument(doc.id, questions, {
      // The first word of it comes once every question is answered: what was asked is no wait.
      onProgress: () => {
        clock ??= setTimeout(() => setSaving('writing'), SAYS_SAVING_MS);
      },
    });
    clearTimeout(clock);
    setSaving(undefined);
    if (outcome.kind === 'failed') setNotice({ kind: 'save', name: outcome.name });
  };
  // Forgetting reloads the page: what is left is the first launch.
  const forget = async () => {
    if (!(await ask({ kind: 'forget' }))) return;
    offers.end();
    void Promise.all([appSession(), import('../menu/forget')]).then(
      ([session, { forgetAll }]) => forgetAll(session).finally(() => window.location.reload()),
      sayMissing,
    );
  };
  // Loaded when first used: reading never waits for it. Words still being typed are taken first,
  // as Save does (DSN-157).
  const print = async () => {
    if (doc === undefined) return;
    setNotice(undefined);
    if (typed && !(await settled())) return;
    const name = doc.title;
    await import('../print').then(async ({ printDocument }) => {
      const outcome = await printDocument(doc.id).catch(() => 'failed' as const);
      if (outcome === 'failed') setNotice({ kind: 'print', name });
    }, sayMissing);
  };
  // Reading goes on meanwhile; words still being typed are taken first, as Print does.
  const recognize = async () => {
    if (doc === undefined) return;
    setNotice(undefined);
    offers.end();
    if (typed && !(await settled())) return;
    await import('../ocr').then(async ({ recognize: run }) => {
      const why = await run(doc.id);
      if (why !== undefined) setNotice({ kind: 'ocr', why });
    }, sayMissing);
  };
  // Straight from the press too, as the copy. Reading and editing go on meanwhile.
  const smaller = async () => {
    if (doc === undefined) return;
    setNotice(undefined);
    offers.end();
    if (typed && !(await settled())) return;
    const { id, title: name } = doc;
    await import('../smaller').then(async ({ saveSmaller }) => {
      const why = await saveSmaller(id, (losses) => mayLose(id, losses));
      if (why !== undefined)
        setNotice(why === 'failed' ? { kind: 'save', name } : { kind: 'smaller' });
    }, sayMissing);
  };
  const flush = () => appSession().then((session) => session.flush());
  // Without a document the same menu holds what makes sense without one (no copy, print or
  // close).
  const install = useInstall(() => setNotice({ kind: 'install' }));
  const menuRows = moreRows({
    appearance,
    shown: theme,
    onRecognize: doc === undefined ? undefined : () => void recognize(),
    onSaveCopy: doc === undefined ? undefined : () => void copy(),
    onSaveSmaller: doc === undefined ? undefined : () => void smaller(),
    onPrint: doc === undefined ? undefined : () => void print(),
    onInstall: install,
    onForget: () => void forget(),
    onClose: doc === undefined ? undefined : () => void leave(true),
    beforeReload: flush,
  });

  // Its cover, once it is on screen and the first pages have had the engine to themselves; then
  // those of the documents opened with it, or brought back, that have none yet.
  const reading = shown === 'frame' && leaving === undefined ? doc?.id : undefined;
  useEffect(() => {
    if (reading === undefined) return;
    const timer = window.setTimeout(() => void takeCovers(reading), COVER_MS);
    return () => window.clearTimeout(timer);
  }, [reading]);

  // Recents come from the device; the saved marks start before the first open (the export of
  // an unchanged file hands back its own bytes); locked files ask through the password queue.
  useEffect(() => {
    const recents = loadRecents();
    const unwatch = watchSavedMarks();
    // Kept work comes back before the opening screen shows; a full device is said once a write
    // fails for it.
    let live = true;
    let stopFull: (() => void) | undefined;
    void launch().then(async (said) => {
      if (!live) return;
      setLaunching(false);
      // A password not given is no loss: the file is among the others, and changes of it wait.
      if (said !== undefined && !(said.kind === 'session-failed' && said.lost.length === 0)) {
        setNotice(said);
      }
      // Left on the opening screen: what came back and is no file in Recents (the sample) had its
      // cover only until the reload, so it is taken again (DSN-192).
      void recents.then(() => {
        if (workspaceStore.getState().workspace.activeDocument === undefined) void takeCovers();
      });
      const work = await waitingWork(await appSession());
      if (live) setWaiting(work);
    });
    void appSession().then((session) => {
      if (!live) return;
      stopFull = session.status.subscribe((now, was) => {
        const why = unkept(now);
        if (why === unkept(was)) return;
        if (why !== undefined) {
          setNotice({ kind: why === 'full' ? 'session-full' : 'session-unkept' });
          return;
        }
        // Kept after all: the line would no longer be true.
        setNotice((said) =>
          said?.kind === 'session-full' || said?.kind === 'session-unkept' ? undefined : said,
        );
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

  useMissingLetters(reading, notice, setNotice);
  useOldDocuments(!launching, notice, setNotice);

  // A part of the app that did not load, wherever it was asked for (PF-41).
  useEffect(() => onMissing(() => setNotice({ kind: 'part' })), []);
  // The text selected while reading could not be marked, or copied (DSN-164).
  useEffect(() => onTextFailed((kind) => setNotice({ kind })), []);
  // What was typed in a field could not be written (DSN-165).
  useEffect(() => onFieldFailed(() => setNotice({ kind: 'field' })), []);
  // A note's words, its move or its delete could not be written (DSN-184): said until that is over.
  useEffect(
    () =>
      onNoteFailing((failing) =>
        setNotice((said) =>
          failing ? { kind: 'note' } : said?.kind === 'note' ? undefined : said,
        ),
      ),
    [],
  );

  // A drop anywhere on the window opens what was dropped; Mod+O opens the picker, Mod+P prints;
  // Escape dismisses a state line.
  // A drop has no control of its own: "Open a PDF" waits for it.
  const dropped = (list: Promise<File[]>) => {
    setNotice(undefined);
    void list.then(openChosen);
  };
  const offered = offer !== undefined && shown === 'opening';
  // What the words just left run into (DSN-157); the pages mode shows its offers itself. Above the
  // edit mode's band, which may hold the next tool's pill, and above a rail along the bottom.
  const overDocument = offer !== undefined && shown === 'frame' && mode !== 'pages';
  const inBand = dock === 'bottom' ? 2 : 1;
  const live = useRef({ pick, save, print, notice, drop: dropped, offered });
  useEffect(() => {
    live.current = { pick, save, print, notice, drop: dropped, offered };
  });
  // Files the system opened the app with come as a drop does, once kept work is back.
  useEffect(() => {
    if (!launching) takeLaunched((files) => live.current.drop(files));
  }, [launching]);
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
      live.current.drop(files);
    };
    const key = (event: KeyboardEvent) => {
      if (mod(event, 'o') && !event.shiftKey) {
        event.preventDefault();
        live.current.pick();
      } else if (mod(event, 's') && !event.shiftKey) {
        // Never the browser's "Save page as": with nothing to save it does nothing.
        event.preventDefault();
        void live.current.save();
      } else if (mod(event, 'p') && !event.shiftKey) {
        // Never the browser's print of the app: with no document it does nothing.
        event.preventDefault();
        void live.current.print();
      } else if (
        mod(event, 'z') &&
        !event.shiftKey &&
        live.current.offered &&
        !(event.target instanceof HTMLInputElement)
      ) {
        // On the opening screen: the way back for the keys, which could not reach the line in time.
        event.preventDefault();
        offers.undo();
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
  const insetY = barEnd(s) + EDGE;
  const held = pending === undefined ? covers : { ...listedCovers, ...covers };
  const shelved = pending === undefined ? files : listed;
  const discard =
    notice?.kind === 'session-damaged' || notice?.kind === 'session-failed'
      ? discardOf(notice)
      : undefined;
  const canReload = useCanReload();
  const action =
    notice?.kind === 'part' && canReload
      ? { label: m.start_reload(), run: reload }
      : notice?.kind === 'engine' || notice?.kind === 'sample'
        ? { label: m.notice_retry(), run: () => retry(notice) }
        : notice?.kind === 'old-documents'
          ? { label: m.old_documents_open(), run: openOldApp }
          : discard !== undefined
            ? {
                label: m.session_discard(),
                run: () => {
                  setNotice(undefined);
                  void appSession().then(discard).then(saidAfter);
                },
              }
            : undefined;
  const line =
    notice === undefined ? null : (
      <NoticeLine
        notice={notice}
        top={doc === undefined ? noticeTop(s, shelved, held) : undefined}
        action={action}
        onDismiss={() => setNotice(undefined)}
      />
    );
  const asking =
    question?.kind === 'losses' ? (
      <QuestionCard
        name="losses"
        icon={<IconFile />}
        title={m.save_loses_title({ name: question.name })}
        text={question.text}
        answers={[{ label: m.save_cancel(), run: () => question.answer(false) }]}
        primary={{ label: m.save(), run: () => question.answer(true) }}
      />
    ) : question?.kind === 'replace' ? (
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
              void copy();
            },
          },
        ]}
        primary={{ label: m.save_replace(), run: () => question.answer(true) }}
      />
    ) : question?.kind === 'close' ? (
      <QuestionCard
        name="close"
        icon={<IconFile />}
        title={m.home_close_title({ name: question.name })}
        text={m.home_close_text()}
        answers={[{ label: m.home_close_cancel(), run: () => question.answer(false) }]}
        primary={{ label: m.home_close_confirm(), run: () => question.answer(true) }}
        careful
      />
    ) : question?.kind === 'discard' ? (
      <QuestionCard
        name="discard"
        icon={<IconFile />}
        title={m.waiting_discard_title()}
        text={discardText(question.work)}
        answers={[{ label: m.waiting_discard_cancel(), run: () => question.answer(false) }]}
        primary={{ label: m.waiting_discard_confirm(), run: () => question.answer(true) }}
        careful
      />
    ) : question?.kind === 'forget' ? (
      <QuestionCard
        name="forget"
        icon={<IconForget />}
        title={m.menu_forget_title()}
        text={m.menu_forget_text()}
        answers={[{ label: m.menu_forget_cancel(), run: () => question.answer(false) }]}
        primary={{ label: m.menu_forget_confirm(), run: () => question.answer(true) }}
        careful
      />
    ) : null;

  // Quiet, and out of the way of all that is going on: only while a screen stands still, over a
  // document only while it is read, on the opening screen only while its sheet is out of view.
  const waitingShown =
    waiting.length > 0 &&
    shown !== null &&
    phase === undefined &&
    pending === undefined &&
    (shown === 'opening'
      ? waitingAway && waitingClosed !== 'opening'
      : waitingClosed === undefined && mode === 'read');

  const screen =
    shown === 'opening' ? (
      <Opening
        files={shelved}
        sampleOpen={shelved.some(({ open }) => open !== undefined && isSample(ws, open))}
        covered={covered}
        noticed={notice !== undefined}
        covers={held}
        returned={returned}
        home={home?.to}
        onHome={(sheet, layer) => layDown(sheet, layer, noWake, home?.other)}
        pending={pending}
        menuRows={menuRows}
        onOpen={pick}
        onSample={sample}
        onFile={openFile}
        onRemove={remove}
        onAway={setWaitingAway}
        onBack={back}
      />
    ) : shown === 'frame' && doc !== undefined ? (
      <ReadingFrame
        key={doc.id}
        title={doc.title}
        pageCount={doc.pages.length}
        mode={mode}
        onMode={changeMode}
        save={saving ?? (inFile ? 'saved' : 'changed')}
        onSave={() => void save()}
        onHome={() => void leave(false)}
        menuRows={menuRows}
      />
    ) : null;

  return (
    <div className={styles.app} data-phase={phase}>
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
        calm={doc !== undefined}
        backdrop={
          launching ? null : (
            <div className={styles.scene} data-phase={scene} inert={covered || undefined}>
              {scene === 'waiting' || doc === undefined ? null : mode === 'pages' ? (
                <PagesLayer insetY={insetY} onRead={() => changeMode('read')} />
              ) : (
                <ReaderLayer insetY={insetY} links={mode === 'read'} />
              )}
              <div className={styles.flight} data-flight="" aria-hidden="true" />
            </div>
          )
        }
      >
        {shown === null ? null : (
          <Screen
            key={shown}
            phase={phase}
            covered={covered}
            onLeft={left}
            onArrived={() => setPhase(undefined)}
          >
            {screen}
          </Screen>
        )}
        {card !== undefined ? (
          <PasswordCard
            key={card.key}
            request={card.request}
            waiting={opening > 1 || asked > 1}
            again={launching}
            onSkip={() => setCard(undefined)}
          />
        ) : (
          (asking ??
          (crops ? <Crop pages={cropping} onClose={endCropping} /> : undefined) ??
          line ??
          (offered ? (
            <OfferLine offer={offer} raised={s.W < OFFER_ROOM} />
          ) : overDocument ? (
            <OfferLine offer={offer} raised={mode === 'mark' ? inBand : s.W < OFFER_ROOM} />
          ) : waitingShown ? (
            <WaitingLine
              key={shown}
              work={waiting}
              passing={shown === 'frame'}
              raised={s.W < OFFER_ROOM}
              onOpen={() => void openWaiting(waiting, 'open')}
              onDiscard={() => void discardWaiting(waiting)}
              onClose={() => setWaitingClosed(shown)}
            />
          ) : (
            <>
              <PrintLine />
              <MarkingLine raised={mode === 'mark' ? inBand : s.W < OFFER_ROOM} />
              <RecognizingLine raised={mode === 'mark' ? inBand : s.W < OFFER_ROOM} />
              <SmallerLine raised={mode === 'mark' ? inBand : s.W < OFFER_ROOM} />
            </>
          )))
        )}
        <div className={styles.drop} data-dropping={dragging || undefined} aria-hidden="true">
          <span>{m.drop_release()}</span>
        </div>
        <p className={styles.status} role="status">
          {opening > 0 && request === undefined ? m.reader_opening() : (offer?.text ?? '')}
        </p>
      </Stage>
    </div>
  );
}

/**
 * One screen on the stage as it comes and goes (DSN-126): its pieces fade out together while it
 * leaves, inert, and in together as it arrives (the wordmark apart: it stands still); the glass
 * fades with them (shell.module.css). Arriving, it takes over the reading frame's passages, so no
 * copy of a piece that left with the frame stays behind (`FRAME_PASSAGES`). Each phase ends when
 * its fades have.
 */
function Screen({
  phase,
  covered,
  onLeft,
  onArrived,
  children,
}: {
  readonly phase: Phase | undefined;
  /** Behind a question (DSN-147). */
  readonly covered: boolean;
  readonly onLeft: () => void;
  readonly onArrived: () => void;
  readonly children: ReactNode;
}) {
  const { passages } = useStage();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (phase !== 'arriving') return;
    for (const passage of FRAME_PASSAGES) passages.claim(passage);
  }, [phase, passages]);
  const ended = phase === 'leaving' ? onLeft : phase === 'arriving' ? onArrived : undefined;
  useEffect(() => {
    const el = ref.current;
    if (!el || ended === undefined) return;
    let live = true;
    const fades = el
      .getAnimations({ subtree: true })
      .filter(
        (a) =>
          a instanceof CSSAnimation &&
          (a.animationName === styles.leave || a.animationName === styles.arrive),
      );
    void Promise.allSettled(fades.map((a) => a.finished)).then(() => {
      if (live) ended();
    });
    return () => {
      live = false;
    };
  }, [ended]);
  return (
    <div
      ref={ref}
      className={styles.screen}
      data-phase={phase}
      inert={phase === 'leaving' || covered || undefined}
    >
      {children}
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
    // A sheet of the opening screen grows into the page being read (DSN-133).
    const current = pages.get(viewStore.getState().currentPage) ?? [...pages.values()][0];
    if (layDown(current?.sheet ?? null, flightLayer(), wake)) return;
    land('read', stage.current?.querySelector('[data-flight]') ?? null, pages, wake);
  };
  // Here and not in the reader, which a phone loads too.
  useEffect(
    () => (links ? setPageOverlay((page) => <NoteLayer {...page} moves={false} />) : undefined),
    [links],
  );
  return (
    <div ref={ref} className={styles.reader}>
      <Reader insetY={insetY} links={links} onLaid={laid} />
    </div>
  );
}
