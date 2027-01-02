/**
 * Recto's Pocket Edition: the interface made for a phone (DSN-141). It shows one thing at a time,
 * the home page or the document, and one piece of glass, the bar, which takes the form of what
 * can be done now (`bar/Bar.tsx`). Beneath, it is the same app: the same session, recent files,
 * covers and open documents as on a larger screen, so a document whose changes were made there
 * opens here with them, and what is kept here is found there.
 *
 * - **Opening** is said in the bar: a file that takes its time, one that asks for a password, one
 *   that did not open and why. A document stays open when one goes home, as it was left; a file
 *   opened from a phone's files cannot be read again without being chosen again, so closing it on
 *   the way home would lose it.
 * - **Back** closes the innermost thing that is open (`back.ts`).
 * - **Editing** (PRD-47, DSN-174) is behind one control, Edit, whose tray offers the tools. All a
 *   tool does is in its own folder; the shell knows the contract (`edit/tool.ts`) and which one is
 *   on. What is not built yet has no control: while no tool is there, Sign stands in Edit's place.
 * - **The text view** (DSN-180) lies over the pages, which stay under it; it is behind the page
 *   number. What works on the pages leaves it first.
 */
import '../design/tokens.css';

import { whenIdle } from '@pdf-editor/app-core/annotations';
import { getEngineService } from '@pdf-editor/app-core/engine';
import {
  beginRemoval,
  coversStore,
  loadCovers,
  loadRecents,
  pickPdfFiles,
  recentsStore,
  removedStore,
  reopenRecent,
} from '@pdf-editor/app-core/files';
import { reducedMotion } from '@pdf-editor/app-core/motion';
import { isInFile, savedStore, watchSavedMarks } from '@pdf-editor/app-core/save';
import { viewStore } from '@pdf-editor/app-core/viewer';
import {
  answerPassword,
  type DocumentId,
  documentSources,
  passwordStore,
  type PasswordRequest,
  requestPassword,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import type { NoteAnnotation } from '@pdf-editor/engine';
import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';

import { takeCover } from '../app/cover';
import { type HomeFile, homeFiles, isSample } from '../app/home-files';
import { useMissingLetters } from '../app/missing-letters';
import { offers } from '../app/offer';
import { openOldApp, useOldDocuments } from '../app/old-documents';
import { useTheme } from '../app/screen';
import {
  appSession,
  bringBack,
  discardOf,
  launch,
  throwAway,
  unkept,
  type WaitingFile,
  wake,
  waitingWork,
} from '../app/session';
import { IconMark, IconMore, IconSearch, IconUndo } from '../design/icons';
import { cutName } from '../app/words';
import { fetchEngineWhenIdle } from '../engine/boot';
import { m } from '../i18n';
import { useInstall } from '../menu/install';
import { wordsOf } from '../notes/words';
import { onMissing, reload, sayMissing, useCanReload } from '../offline/missing';
import { openFiles, openTheSample } from '../reader/open';
import { useStore } from '../reader/use-store';
import { useBack } from './back';
import { BAR, Bar, barRest, type Form } from './bar/Bar';
import bar from './bar/bar.module.css';
import { Action, Control, PageNumber } from './bar/controls';
import {
  againForm,
  discardForm,
  forgetForm,
  heldForm,
  Menu,
  type Notice,
  longForm,
  noteForm,
  noticeForm,
  offerForm,
  openingForm,
  passwordForm,
  type Remedy,
  removeForm,
  shareForm,
  waitingForm,
} from './bar/trays';
import { editForm } from './edit/Choices';
import { slideIn } from './edit/slide-in';
import { beginSteps, useUndo } from './edit/steps';
import { useTools } from './edit/use-tools';
import { Flight } from './flight';
import { Ground } from './Ground';
import { Home, type Pending } from './home/Home';
import { Search } from './home/Search';
import { IconDocuments, IconKeep, IconShare, IconSign, IconWrittenPage } from './icons';
import { useClockTap, useEdges, useStanding } from './keyboard';
import styles from './pocket.module.css';
import { Find } from './read/Find';
import { layNotes } from './read/Notes';
import { HEAD, Read, type ReadHandle } from './read/Read';
import { Ruler, rulerWay, TWO_ROWS } from './read/Ruler';
import { useSlide } from './read/slide';
import { SmallPage } from './read/SmallPage';
import { useShare } from './share';
import { useSign } from './use-sign';
import { useTextView } from './use-text-view';

/** An opening shorter than this is not said: the pressed sheet is enough. */
const SOON_MS = 350;
/** One this long says why, and offers to give it up. */
const LONG_MS = 5000;
/** Making a file to hand over is said only if it takes this long. */
const PREPARING_MS = 300;
/** A document's cover is taken this long after it came on screen. */
const COVER_MS = 1200;
/** The page asked for is the page shown until the reader is there. */
const AIM_MS = 700;

/** What the bar was asked to be; undefined, what the screen makes of it. */
type Panel = 'more' | 'forget' | 'search' | 'find' | 'ruler' | 'edit' | 'note' | undefined;

/** The cover of `id`, then of every other open document that has none (`app/home-files.ts`). */
async function takeCovers(id: DocumentId): Promise<void> {
  await takeCover(id);
  const { workspace } = workspaceStore.getState();
  const { entries } = recentsStore.getState();
  for (const file of homeFiles(workspace, entries, savedStore.getState().marks)) {
    if (file.open === undefined || file.locked) continue;
    if (coversStore.getState().covers[file.id] === undefined) await takeCover(file.open);
  }
}

/** How much taller the bar grows at most while something is typed in it: the last lines of the last
 * page still come above it (DSN-178). */
const OPEN_TOOL = 128;

export function Pocket() {
  const theme = useTheme();
  const edges = useEdges();
  useStanding(edges.over);
  const ws = useStore(workspaceStore, (state) => state.workspace);
  const openingCount = useStore(workspaceStore, (state) => state.opening);
  const request = useStore(passwordStore, (state) => state.queue[0]);
  const asked = useStore(passwordStore, (state) => state.queue.length);
  const recents = useStore(recentsStore, (state) => state.entries);
  const covers = useStore(coversStore, (state) => state.covers);
  const marks = useStore(savedStore, (state) => state.marks);
  const currentPage = useStore(viewStore, (state) => state.currentPage);

  // Until the launch has looked for kept work and the recent files are read, only the sky shows.
  const [launching, setLaunching] = useState(true);
  const [notice, setNotice] = useState<Notice | undefined>(undefined);
  /** Changed work kept here that is not open: said at each start, and on its sheet (DSN-150). */
  const [kept, setKept] = useState<readonly WaitingFile[]>([]);
  const [keptClosed, setKeptClosed] = useState(false);
  /** The home page was there, and its sheets said it: over a document it is said at a start only. */
  const [homeSeen, setHomeSeen] = useState(false);
  /** Whether a sheet of it was out of view as the home page came (undefined: not looked at yet). */
  const [keptAway, setKeptAway] = useState<boolean | undefined>(undefined);
  /** What the person is asked about before it is thrown away. */
  const [discarding, setDiscarding] = useState<readonly WaitingFile[] | undefined>(undefined);
  /** Why the device does not keep what is open, if it does not, and where that was closed last. */
  const [full, setFull] = useState<ReturnType<typeof unkept>>(undefined);
  const [fullClosed, setFullClosed] = useState<string | undefined>(undefined);
  if (full === undefined && fullClosed !== undefined) setFullClosed(undefined);
  const [again, setAgain] = useState<HomeFile | undefined>(undefined);
  /** The sheet that is held, and whether it is asked about before it goes (DSN-155). */
  const [holding, setHolding] = useState<
    { readonly id: string; readonly asked: boolean } | undefined
  >(undefined);
  const removed = useStore(removedStore, (state) => state);
  const offer = useSyncExternalStore(offers.subscribe, offers.get);
  /** The sheet whose paper is on its way (`flight.ts`). */
  const [away, setAway] = useState<string | undefined>(undefined);
  const [flight] = useState(() => new Flight(setAway));
  /** More files than two screens show, and the name looked for among them. */
  const [many, setMany] = useState(false);
  const [typed, setTyped] = useState('');
  const [panel, setPanel] = useState<Panel>(undefined);
  const [folded, setFolded] = useState(false);
  const [pending, setPending] = useState<Pending | undefined>(undefined);
  /** The document an opening ended in; it is over once that one is on screen. */
  const [opened, setOpened] = useState<DocumentId | undefined>(undefined);
  const [slow, setSlow] = useState<'soon' | 'long' | undefined>(undefined);
  const [leaving, setLeaving] = useState(false);
  const [aim, setAim] = useState<number | undefined>(undefined);

  const doc =
    launching || ws.activeDocument === undefined ? undefined : ws.documents[ws.activeDocument];
  const reading = doc !== undefined && !leaving;
  if (!launching && !reading && !homeSeen) setHomeSeen(true);
  const files = homeFiles(
    { ...ws, documentOrder: ws.documentOrder.filter((id) => id !== removed.document) },
    recents.filter(({ id }) => id !== removed.entry),
    marks,
    kept,
  );
  const changed = doc !== undefined && !isInFile(ws, doc.id, marks);
  const held = holding && files.find(({ id }) => id === holding.id);
  const share = useShare(
    reading ? doc.id : held?.open,
    reading ? changed : held?.changed === true,
    () => setHolding(undefined),
  );
  // The list holds still under the pressed sheet until the document is there.
  const [listed, setListed] = useState(files);
  const shelf = pending === undefined && !reading ? files : listed;

  // A new document is a new reading.
  // On screen, and not only open: the home page stands until it has a page to show.
  const [arrived, setArrived] = useState<DocumentId | undefined>(undefined);
  const here = doc !== undefined && arrived === doc.id;
  const [shownDoc, setShownDoc] = useState(doc?.id);
  if (shownDoc !== doc?.id) {
    setShownDoc(doc?.id);
    setArrived(undefined);
    setKeptAway(undefined);
    setPanel(undefined);
    setTyped('');
    setHolding(undefined);
    setFolded(false);
    setAim(undefined);
    setLeaving(false);
  }
  if (opened !== undefined && here && opened === doc.id) {
    setOpened(undefined);
    setPending(undefined);
  }

  const barHeight = barRest(edges) + BAR;
  const handle = useRef<ReadHandle | null>(null);
  const text = useTextView({
    document: doc,
    pages: handle,
    top: edges.top,
    over: edges.over,
    foot: barHeight + edges.under,
    // The ruler it was chosen in stood until it was there.
    onReady: () => setPanel(undefined),
    onFold: (next) => {
      if (panel === undefined && slide === undefined) setFolded(next);
    },
    onTap: () => {
      if (panel === 'ruler') setPanel(undefined);
      else if (panel === undefined) setFolded(!folded);
    },
  });
  const stopText = () => {
    setPanel(undefined);
    text.leave();
  };
  const waiting = launching || pending !== undefined || text.coming;
  useEffect(() => {
    if (!waiting) return;
    const soon = window.setTimeout(() => setSlow('soon'), SOON_MS);
    const long = window.setTimeout(() => setSlow('long'), LONG_MS);
    return () => {
      window.clearTimeout(soon);
      window.clearTimeout(long);
      setSlow(undefined);
    };
  }, [waiting]);
  // A file made in less than this is not said (glass-kit 3.6).
  const preparing = share.now?.kind === 'preparing';
  const [slowly, setSlowly] = useState(false);
  useEffect(() => {
    if (!preparing) return;
    const timer = window.setTimeout(() => setSlowly(true), PREPARING_MS);
    return () => {
      window.clearTimeout(timer);
      setSlowly(false);
    };
  }, [preparing]);
  // What the first open needs is fetched while the home page is only looked at.
  const quiet = !waiting && !reading;
  useEffect(() => (quiet ? fetchEngineWhenIdle() : undefined), [quiet]);
  // An answered question stays while the answer is tried, so a wrong one is said where it was
  // typed; an answer that takes long is an opening like any other.
  const [answered, setAnswered] = useState<PasswordRequest | undefined>(undefined);
  useEffect(() => {
    if (answered === undefined) return;
    const timer = window.setTimeout(() => setAnswered(undefined), SOON_MS);
    return () => window.clearTimeout(timer);
  }, [answered]);
  const asking = request ?? (waiting ? answered : undefined);
  useEffect(() => {
    if (aim === undefined) return;
    const timer = window.setTimeout(() => setAim(undefined), AIM_MS);
    return () => window.clearTimeout(timer);
  }, [aim]);

  useLaunch(setLaunching, setNotice, setKept, setFull);
  useMissingLetters(here ? doc.id : undefined, notice, setNotice);
  useOldDocuments(!launching, notice, setNotice);
  // A part of the app that did not load, wherever it was asked for (PF-41).
  useEffect(() => onMissing(() => setNotice({ kind: 'part' })), []);
  const canReload = useCanReload();

  // --- Opening ---------------------------------------------------------------------------------
  /** Gives up the opening that runs. */
  const [running, setRunning] = useState<AbortController | undefined>(undefined);
  /** What was on screen as it began; it is again when it is given up. */
  const [from, setFrom] = useState<DocumentId | undefined>(undefined);
  const giveUp = () => {
    running?.abort();
    // Open by now, but not on screen: it waits on the home page with the others.
    const { workspace, focusDocument } = workspaceStore.getState();
    if (workspace.activeDocument !== from) focusDocument(from ?? null);
    setOpened(undefined);
    setPending(undefined);
  };
  /**
   * The opening is taken back. Once its document is on screen there is nothing to give up but what
   * is still being done for it: the way back is the home page, as from any document.
   */
  const stopOpening = () => {
    if (!here || doc.id === from) giveUp();
    else {
      running?.abort();
      setOpened(undefined);
      setPending(undefined);
      goHome();
    }
  };
  const press = (control: Pending): AbortSignal => {
    running?.abort();
    const own = new AbortController();
    setRunning(own);
    setFrom(workspaceStore.getState().workspace.activeDocument);
    setOpened(undefined);
    setNotice(undefined);
    setAgain(undefined);
    setHolding(undefined);
    // What was found stays under the pressed sheet, and is there again if it is given up.
    if (panel !== 'search') setPanel(undefined);
    setListed(files);
    setPending(control);
    offers.end();
    return own.signal;
  };
  // It ends when the document it opened is there, which may be the one on screen already, or now
  // when there is none: a failure, a password not given.
  const settle = (signal: AbortSignal, failure: Notice | undefined) => {
    if (signal.aborted) return;
    // The press cleared the line, and the document may have a word of its own there by now.
    if (failure !== undefined) setNotice(failure);
    const id = workspaceStore.getState().workspace.activeDocument;
    if (failure !== undefined || id === undefined) setPending(undefined);
    else setOpened(id);
  };
  const openChosen = async (chosen: readonly File[], control: Pending, replaces?: string) => {
    if (chosen.length === 0) return;
    const signal = press(control);
    settle(signal, await openFiles(chosen, signal, replaces));
  };
  const openKept = async (work: readonly WaitingFile[], control: Pending) => {
    const signal = press(control);
    const session = await appSession();
    const said = await bringBack(session, work, signal);
    setKept(await waitingWork(session));
    settle(signal, said);
  };
  const saidAfter = async (said: Notice | undefined) => {
    setKeptAway(undefined);
    setKept(await waitingWork(await appSession()));
    if (said !== undefined) setNotice(said);
  };
  const discardKept = async (work: readonly WaitingFile[]) => {
    setDiscarding(undefined);
    await saidAfter(await throwAway(await appSession(), work));
  };
  // While a file is being chosen the engine starts, so its first page does not wait for that; it
  // never starts before (its worker is large, `engine/boot.ts`).
  const pick = () => {
    getEngineService().prewarm();
    setPanel(undefined);
    void pickPdfFiles(m.reader_file_types(), { photos: true }).then((chosen) =>
      openChosen(chosen, 'open'),
    );
  };
  const sample = () => {
    if (pending !== undefined) return;
    const signal = press('sample');
    if (files.length === 0) rise('sample');
    void openTheSample(signal).then((failure) => settle(signal, failure));
  };
  // Straight from the press: the browser's permission prompt needs its activation.
  const reopen = async (file: HomeFile, signal: AbortSignal) => {
    if (file.entry === undefined) return;
    const result = await reopenRecent(file.entry);
    if (signal.aborted) return;
    if (result.ok) {
      rise(file.id);
      settle(signal, await openFiles([result.file], signal));
      return;
    }
    setPending(undefined);
    if (result.reason === 'missing') setNotice({ kind: 'missing', name: file.name });
    // A phone's browser keeps no way back to a file: it is chosen again, with a press of its own.
    else if (result.reason === 'no-handle') setAgain(file);
  };
  const chooseAgain = (file: HomeFile) => {
    getEngineService().prewarm();
    void pickPdfFiles(m.reader_file_type()).then((chosen) => {
      // The file may have changed since: once it is open it is one file, and one sheet.
      const same = chosen.length === 1 && chosen[0]?.name === file.entry?.name;
      if (chosen.length > 0) rise(file.id);
      return openChosen(chosen, { file: file.id }, same ? file.entry?.id : undefined);
    });
  };
  /** The paper of a pressed sheet sets off for where its first page will stand. */
  const rise = (id: string) => flight.up(id, edges.top + HEAD);
  /** Takes a file off the home page, open or not, with a way back for a moment (DSN-146). */
  const remove = (file: HomeFile) => {
    setHolding(undefined);
    const { id, open, entry, name } = file;
    // Before the next one begins: an offer that ends clears what it held.
    offers.end();
    const removal = beginRemoval({
      ...(entry === undefined ? {} : { entry: id }),
      ...(open === undefined ? {} : { document: open }),
    });
    offers.make({
      text: m.offer_removed({ name: cutName(name, 28, (part) => part.length) }),
      undo: removal.putBack,
      end: removal.finish,
    });
  };
  /** Answers whether it is being opened: not while another is, or one is being left. */
  const openFile = (file: HomeFile): boolean => {
    if (pending !== undefined || leaving) return false;
    if (file.waiting !== undefined) {
      rise(file.id);
      void openKept([file.waiting], { file: file.id });
      return true;
    }
    const signal = press({ file: file.id });
    const id = file.open;
    const shown = id === undefined ? undefined : ws.documents[id];
    if (id === undefined || shown === undefined) {
      void reopen(file, signal);
      return true;
    }
    rise(file.id);
    // One not shown since the start, or for a while, waits without the engine's copy of it
    // (DSN-150, DSN-137).
    const engine = getEngineService();
    void wake(id).then(async ({ show, said }) => {
      // The document is a screen of work: the paper is on its way before it begins.
      await flight.seen();
      if (show) await Promise.all(documentSources(shown).map((one) => engine.ensureOpen(one)));
      if (signal.aborted) return;
      if (show) workspaceStore.getState().focusDocument(id);
      if (said !== undefined) setNotice(said);
      if (show) setOpened(id);
      else setPending(undefined);
    });
    return true;
  };

  // --- Reading ---------------------------------------------------------------------------------
  const air = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const count = doc?.pages.length ?? 0;
  const page = Math.min(aim ?? currentPage, Math.max(0, count - 1));
  const view = () => ({ handle: handle.current, top: edges.top, foot: barHeight });
  const signing = useSign(view, panel);
  const tools = useTools({
    document: doc?.id,
    hasForm:
      doc !== undefined &&
      documentSources(doc).some((id) => ws.sources[id]?.flags.hasAcroForm === true),
    allowed:
      reading &&
      here &&
      !text.on &&
      panel === undefined &&
      signing.mode === 'off' &&
      notice === undefined,
    from: panel,
    view,
  });
  // The notes are read where nothing else is on; another can be pressed while one is open.
  const [note, setNote] = useState<NoteAnnotation | undefined>(undefined);
  const noted =
    reading &&
    here &&
    !text.on &&
    (panel === undefined || panel === 'note') &&
    signing.mode === 'off' &&
    !tools.on &&
    notice === undefined;
  useEffect(
    () =>
      noted
        ? layNotes((next) => {
            setNote(next);
            setPanel('note');
          })
        : undefined,
    [noted],
  );
  // The tray, or the ruler, stood until what was chosen in it was there.
  const chosen = tools.on || signing.mode !== 'off' || signing.failed;
  if (chosen && (panel === 'edit' || panel === 'ruler')) setPanel(undefined);
  const hereId = here ? doc.id : undefined;
  // Before the bar can be pressed.
  useLayoutEffect(() => (hereId === undefined ? undefined : beginSteps()), [hereId]);
  const lastStep = useUndo();
  const undo = signing.undo ?? lastStep;
  // What is on its way into the document is a change of it already, and is waited for.
  const writing = signing.writing || tools.writing;
  const isNew = changed || writing;
  const shareNow = () => {
    if (writing) void whenIdle().then(share.press);
    else share.press();
  };
  const goTo = (to: number) => {
    setAim(to);
    if (text.goTo(to)) return;
    const land = Math.max(10, edges.top);
    handle.current?.show({
      page: to,
      x: 0.5,
      y: 0,
      times: 1,
      // Page 1 is shown with the document's name over it: from the top.
      at: { x: window.innerWidth / 2, y: to === 0 ? window.innerHeight : land },
    });
  };
  const {
    slide,
    wasSlide,
    drop: dropSlide,
    handle: sliding,
  } = useSlide({
    page,
    count,
    onPage: (to) => {
      setFolded(false);
      goTo(to);
    },
  });
  const {
    slide: ruled,
    drop: dropRuled,
    handle: ruling,
  } = useSlide({ page, count, onPage: goTo, way: (el) => rulerWay(el, count) });
  const goHome = () => {
    if (doc === undefined || leaving) return;
    dropSlide();
    dropRuled();
    signing.leave();
    setListed(files);
    setPanel(undefined);
    setLeaving(true);
    void whenIdle().then(() => takeCover(doc.id));
    const sheet = files.find(({ open }) => open === doc.id)?.id;
    const out = here ? flight.leave(viewStore.getState().currentPage, sheet) : undefined;
    // Its last change is done before the history moves under it.
    const gone = () =>
      whenIdle().then(() => {
        const { workspace, focusDocument } = workspaceStore.getState();
        if (workspace.activeDocument === doc.id) focusDocument(null);
      });
    if (out) out.finished.then(gone, gone);
    else void gone();
  };
  const homeNow = useRef(goHome);
  useEffect(() => {
    homeNow.current = goHome;
  });
  // A tool that is on ends first, and the document stays when that cannot be. With none the
  // flight home begins in the press itself.
  const leave = () => {
    if (!tools.on) goHome();
    else {
      void tools.leave().then((ended) => {
        if (ended) homeNow.current();
      });
    }
  };
  const showField = (which: 'find' | 'search') => {
    if (which === 'find') text.leave();
    // The phone brings its keyboard only for a field focused by the press itself.
    flushSync(() => setPanel(which));
    field.current?.focus({ preventScroll: true });
  };

  const readingId = reading ? doc.id : undefined;
  useEffect(() => {
    if (readingId === undefined) return;
    const timer = window.setTimeout(() => void takeCovers(readingId), COVER_MS);
    return () => window.clearTimeout(timer);
  }, [readingId]);

  const home = useRef<HTMLElement>(null);
  const crossed = useRef(false);
  useLayoutEffect(() => (air.current ? flight.over(air.current) : undefined), [flight]);
  useLayoutEffect(() => {
    if (launching) return;
    const first = !crossed.current;
    crossed.current = true;
    if (!reading) {
      flight.toHome(first);
      return;
    }
    const { currentPage } = viewStore.getState();
    return flight.read(currentPage, first, () => setArrived(readingId));
    // Each document arrives for itself: one opened over another too.
  }, [flight, readingId, reading, launching]);
  // What was opening and did not come goes back into its sheet, wherever that stands by now.
  useLayoutEffect(() => {
    if (!launching && !reading && pending === undefined) flight.down();
  });
  // The offer is the home page's, or of a tool that shows it, and one message at a time.
  const elsewhere =
    (reading && !tools.offers) ||
    notice !== undefined ||
    panel !== undefined ||
    holding !== undefined;
  useEffect(() => {
    if (elsewhere) offers.end();
  }, [elsewhere]);

  // --- What is open, innermost last, and what the bar is ----------------------------------------
  const sharing = shareForm(share, doc?.title ?? '', slowly);
  // A full device is said for as long as a change is only in memory: a press on its remedy does
  // not settle it, and closed it comes back with the next screen. With nothing at stake, once.
  const atStake = ws.documentOrder.some((id) => !isInFile(ws, id, marks));
  const place = readingId ?? 'home';
  const fullShown =
    full !== undefined &&
    !launching &&
    pending === undefined &&
    (atStake ? fullClosed !== place : full === 'full' && fullClosed === undefined);
  const keptShown =
    kept.length > 0 &&
    !keptClosed &&
    !launching &&
    !fullShown &&
    pending === undefined &&
    (reading ? !homeSeen : keptAway === true);
  const open = (
    [
      reading && 'document',
      reading && text.on && 'text',
      panel !== undefined && 'panel',
      (signing.mode !== 'off' || signing.failed) && 'sign',
      tools.depth > 0 && 'tool',
      tools.depth > 1 && 'tool-inner',
      panel === 'forget' && 'forget',
      held !== undefined && 'held',
      holding?.asked === true && 'remove',
      again !== undefined && 'again',
      keptShown && 'kept',
      discarding !== undefined && 'discard',
      fullShown && 'full',
      sharing !== undefined && share.now?.kind !== 'saved' && 'share',
      notice !== undefined && 'notice',
      pending !== undefined && 'opening',
      asking !== undefined && 'password',
    ] as const
  ).filter((name) => name !== false);
  const close = (name: (typeof open)[number] | undefined) => {
    if (name === 'document') leave();
    else if (name === 'text') text.leave();
    else if (name === 'panel') {
      if (text.coming) text.leave();
      setPanel(undefined);
      setTyped('');
    } else if (name === 'sign') signing.close();
    else if (name === 'tool' || name === 'tool-inner') tools.back();
    else if (name === 'held') setHolding(undefined);
    else if (name === 'remove') setHolding((was) => was && { ...was, asked: false });
    else if (name === 'forget') setPanel('more');
    else if (name === 'again') setAgain(undefined);
    else if (name === 'kept') setKeptClosed(true);
    else if (name === 'discard') setDiscarding(undefined);
    else if (name === 'full') setFullClosed(place);
    else if (name === 'notice') setNotice(undefined);
    else if (name === 'opening') stopOpening();
    else if (name === 'share') share.close();
    else if (name === 'password' && request !== undefined) answerPassword(request.id, null);
  };
  useBack(
    launching && asking === undefined ? undefined : open.length,
    // A longer step closes the lowest thing it went past, and all that lies over it.
    (depth) => close(open[depth]),
    () => {
      const last = files.find((file) => file.open !== undefined);
      return last !== undefined && openFile(last);
    },
  );
  // A keyboard's Escape closes what lies over the page or the document, never the document.
  const escape = useRef<() => void>(() => undefined);
  useEffect(() => {
    escape.current = () => {
      const last = open.at(-1);
      if (last !== 'document') close(last);
    };
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') escape.current();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const remedy = (failure: Notice): Remedy | undefined => {
    if (failure.kind === 'part') {
      return canReload ? { label: m.start_reload(), run: reload } : undefined;
    }
    const discard =
      failure.kind === 'session-damaged' || failure.kind === 'session-failed'
        ? discardOf(failure)
        : undefined;
    if (discard !== undefined) {
      return {
        label: m.session_discard(),
        run: () => {
          setNotice(undefined);
          void appSession().then(discard).then(saidAfter);
        },
      };
    }
    if (failure.kind === 'session-full' || failure.kind === 'session-unkept') {
      // What is at stake can leave from here, or is brought up first.
      const at = changed ? undefined : files.find((file) => file.changed);
      if (!changed && at === undefined) return undefined;
      return {
        label:
          at !== undefined
            ? m.pocket_full_show()
            : share.sheet
              ? m.pocket_share()
              : m.pocket_share_save(),
        run: () => {
          // Once nothing is at stake there is no more to say here.
          setFullClosed('said');
          if (at === undefined) share.press();
          else openFile(at);
        },
      };
    }
    if (failure.kind === 'old-documents') {
      return { label: m.old_documents_open(), run: openOldApp };
    }
    if (failure.kind === 'sample') return { label: m.notice_retry(), run: sample };
    if (failure.kind !== 'engine') return undefined;
    const { file } = failure;
    return {
      label: m.notice_retry(),
      run: file === undefined ? sample : () => void openChosen([file], 'open'),
    };
  };
  // Forgetting starts the page again: what is left is the first launch.
  const forget = () => {
    setPanel(undefined);
    void Promise.all([appSession(), import('../menu/forget')]).then(
      ([session, { forgetAll }]) => forgetAll(session).finally(() => window.location.reload()),
      sayMissing,
    );
  };

  const install = useInstall(() => setNotice({ kind: 'install' }));
  const numberWords = { number: page + 1, count };
  const form = ((): Form | undefined => {
    if (asking !== undefined) {
      return passwordForm(asking, openingCount > 1 || asked > 1, launching, () =>
        setAnswered(asking),
      );
    }
    if (notice !== undefined) return noticeForm(notice, remedy(notice), () => setNotice(undefined));
    if (again !== undefined) {
      return againForm(
        again.name,
        () => chooseAgain(again),
        () => setAgain(undefined),
      );
    }
    if (sharing !== undefined) return sharing;
    if (pending !== undefined && slow === 'long') return longForm(stopOpening);
    if (text.coming && slow === 'long') return longForm(stopText);
    if (waiting && slow !== undefined) return openingForm();
    if (launching) return undefined;
    if (fullShown) {
      const said: Notice =
        full === 'full' ? { kind: 'session-full', changed: atStake } : { kind: 'session-unkept' };
      return noticeForm(said, remedy(said), () => setFullClosed(place));
    }
    if (discarding !== undefined) {
      return discardForm(
        discarding,
        () => void discardKept(discarding),
        () => setDiscarding(undefined),
      );
    }
    if (held !== undefined && holding !== undefined) {
      if (holding.asked) {
        return removeForm(
          held.name,
          () => remove(held),
          () => setHolding({ ...holding, asked: false }),
        );
      }
      return heldForm(held, {
        share: held.open === undefined ? undefined : share,
        remove: () => {
          if (held.waiting !== undefined) {
            setHolding(undefined);
            setDiscarding([held.waiting]);
          } else if (held.changed) setHolding({ ...holding, asked: true });
          else remove(held);
        },
        close: () => setHolding(undefined),
      });
    }
    if (keptShown) {
      return waitingForm(kept, {
        open: () => void openKept(kept, 'open'),
        discard: () => setDiscarding(kept),
        close: () => setKeptClosed(true),
      });
    }
    if (panel === 'forget') return forgetForm(forget, () => setPanel('more'));
    if (panel === 'more') {
      return {
        name: 'more',
        label: m.pocket_menu(),
        tray: true,
        wide: true,
        content: (
          <Menu
            onSample={files.length === 0 ? undefined : sample}
            onInstall={install}
            onForget={() => setPanel('forget')}
            beforeReload={() => appSession().then((session) => session.flush())}
          />
        ),
      };
    }
    if (offer !== undefined && (!reading || tools.offers)) return offerForm(offer);
    if (panel === 'search') {
      return {
        name: 'search',
        label: m.home_find(),
        wide: true,
        content: (
          <Search field={field} typed={typed} onType={setTyped} onClose={() => close('panel')} />
        ),
      };
    }
    if (!reading || !here) {
      return {
        name: 'home',
        label: m.wordmark(),
        content: (
          <>
            {many ? (
              <Control label={m.home_find()} onClick={() => showField('search')}>
                <IconSearch />
              </Control>
            ) : null}
            <Action onClick={pick}>{m.pocket_open()}</Action>
            <Control label={m.pocket_menu()} onClick={() => setPanel('more')}>
              <IconMore />
            </Control>
          </>
        ),
      };
    }
    if (signing.failed) return noticeForm({ kind: 'sign' }, undefined, signing.close);
    if (signing.mode !== 'off') return signing.form(signing.mode);
    if (tools.form) return tools.form;
    if (panel === 'edit') return editForm(tools, signing);
    if (panel === 'find') {
      return {
        name: 'find',
        label: m.pocket_find(),
        wide: true,
        content: (
          <Find
            field={field}
            handle={handle}
            over={window.innerHeight - barHeight}
            onClose={() => setPanel(undefined)}
          />
        ),
      };
    }
    if (panel === 'note' && note !== undefined) {
      return noteForm(note.author, wordsOf(note).trim(), () => setPanel(undefined));
    }
    if (panel === 'ruler') {
      return {
        name: 'ruler',
        label: m.pocket_ruler(),
        wide: true,
        tray: true,
        live: true,
        content: (
          <Ruler
            page={page}
            count={count}
            onPage={goTo}
            slide={ruled}
            handle={ruling}
            onClose={() => close('panel')}
          >
            {tools.hasPages ? (
              <Action
                quiet
                onPointerDown={() => tools.load('pages')}
                onClick={() => {
                  text.leave();
                  tools.start('pages');
                }}
              >
                {m.pocket_pages_all()}
              </Action>
            ) : null}
            <Action
              quiet
              aria-pressed={text.coming || text.on}
              onPointerDown={text.load}
              onClick={() => {
                if (text.on) setPanel(undefined);
                text.press();
              }}
            >
              {m.text_view()}
            </Action>
          </Ruler>
        ),
      };
    }
    const shown = (slide?.page ?? page) + 1;
    if (folded) {
      return {
        name: 'folded',
        label: doc.title,
        content: (
          <button
            type="button"
            className={bar.count}
            data-item=""
            aria-label={m.pocket_folded(numberWords)}
            {...sliding}
            onClick={() => {
              if (!wasSlide()) setFolded(false);
            }}
          >
            {shown} / {count}
          </button>
        ),
      };
    }
    return {
      name: 'reading',
      label: doc.title,
      content: (
        <>
          <Control label={m.pocket_documents()} onClick={leave}>
            <IconDocuments />
          </Control>
          <Control label={m.pocket_find()} onClick={() => showField('find')}>
            <IconSearch />
          </Control>
          <Control
            label={m.pocket_page_button(numberWords)}
            {...sliding}
            onClick={() => {
              if (!wasSlide()) setPanel('ruler');
            }}
          >
            <PageNumber number={shown} />
          </Control>
          {undo === undefined ? null : (
            <Control label={m.undo()} onClick={undo}>
              <IconUndo />
            </Control>
          )}
          {text.on ? (
            <Control label={m.text_show_page()} onClick={text.leave}>
              <IconWrittenPage />
            </Control>
          ) : tools.choices.length === 0 ? (
            <Control label={m.pocket_sign()} onPointerDown={signing.load} onClick={signing.start}>
              <IconSign />
            </Control>
          ) : (
            <Control
              label={m.pocket_edit()}
              {...slideIn(
                () => {
                  signing.load();
                  setPanel('edit');
                },
                () => setPanel(undefined),
              )}
            >
              <IconMark />
            </Control>
          )}
          <Control
            label={
              share.sheet
                ? isNew
                  ? m.pocket_share_new()
                  : m.pocket_share()
                : isNew
                  ? m.pocket_keep_new()
                  : m.pocket_keep()
            }
            next={isNew}
            onPointerDown={writing ? undefined : share.begin}
            onClick={shareNow}
          >
            {share.sheet ? <IconShare /> : <IconKeep />}
          </Control>
        </>
      ),
    };
  })();

  const over = slide ?? (panel === 'ruler' ? ruled : undefined);
  const above = barRest(edges) + (panel === 'ruler' && slide === undefined ? TWO_ROWS : BAR);
  const covered = form?.tray === true && form.live !== true;
  const screened = tools.screen !== undefined && tools.screen !== null;
  // An iPhone's way to the top, where the app has its place under the clock (DSN-161).
  useClockTap(() => {
    if (covered || leaving || signing.mode !== 'off' || tools.on) return;
    if (reading) goTo(0);
    else home.current?.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
  });
  return (
    <div
      className={styles.app}
      style={{ '--over': `${edges.over}px`, '--under': `${edges.under}px` } as CSSProperties}
      data-theme={theme}
      data-pocket={reading ? 'reading' : 'home'}
    >
      <Ground theme={theme} reading={reading && here ? doc.id : undefined} />
      {launching ? null : (
        <Home
          ref={home}
          files={shelf}
          covers={covers}
          pending={pending}
          sample={files.find(({ open }) => open !== undefined && isSample(ws, open))?.id}
          inert={doc !== undefined || covered}
          away={away}
          held={held?.id}
          typed={panel === 'search' ? typed : undefined}
          keyboard={edges.keyboard && edges.keyboard + edges.under}
          onFile={openFile}
          onHold={(file) => {
            if (pending !== undefined || leaving || reading) return;
            offers.end();
            setNotice(undefined);
            setHolding({ id: file.id, asked: false });
          }}
          onMany={setMany}
          onSample={sample}
          // Only as it comes: a tray that rose while the page scrolls would stop it.
          onAway={(away) => setKeptAway((was) => was ?? away)}
        />
      )}
      {doc === undefined ? null : (
        <div className={styles.reading} data-pocket-read="" inert={leaving || covered || screened}>
          <div className={styles.pages} inert={text.on}>
            <Read
              key={doc.id}
              name={doc.title}
              pages={count}
              page={page}
              changed={changed}
              top={edges.top}
              over={edges.over}
              foot={barHeight + edges.under + (tools.depth > 1 ? OPEN_TOOL : 0)}
              held={signing.mode === 'held' || tools.holds}
              onHandle={(next) => {
                handle.current = next;
              }}
              onFold={(next) => {
                if (panel !== undefined || slide !== undefined || signing.mode !== 'off') return;
                if (!tools.on) setFolded(next);
              }}
              onTap={(at) => {
                if (tools.tap(at) || tools.on) return;
                if (panel === 'ruler' || panel === 'note') close('panel');
                else if (panel === undefined) {
                  void signing.grab(at).then((held) => {
                    if (!held) setFolded(!folded);
                  });
                }
              }}
            />
          </div>
          {text.screen}
        </div>
      )}
      {screened ? (
        <div className={styles.screen} inert={covered}>
          {tools.screen}
        </div>
      ) : null}
      <div ref={air} className={styles.air} aria-hidden="true" />
      {held !== undefined && sharing === undefined ? (
        <div
          className={styles.away}
          aria-hidden="true"
          // The finger that held the sheet lifts here: only a press of its own lets it go.
          onPointerDown={({ currentTarget }) => (currentTarget.dataset.pressed = '')}
          onClick={({ currentTarget }) => {
            if (currentTarget.dataset.pressed !== undefined) setHolding(undefined);
          }}
        />
      ) : discarding !== undefined ? (
        <div className={styles.away} aria-hidden="true" onClick={() => setDiscarding(undefined)} />
      ) : panel === 'more' || panel === 'edit' ? (
        <div className={styles.away} aria-hidden="true" onClick={() => setPanel(undefined)} />
      ) : tools.on && covered && form === tools.form ? (
        <div className={styles.away} aria-hidden="true" onClick={tools.back} />
      ) : null}
      {over === undefined ? null : (
        <SmallPage page={over.page} count={count} reading={page} x={over.x} above={above} />
      )}
      {form === undefined ? null : <Bar form={form} />}
      <p className={styles.status} role="status">
        {waiting && slow !== undefined && asking === undefined ? m.pocket_opening() : ''}
      </p>
    </div>
  );
}

/**
 * What is brought back or read as the page starts: the recent files with their covers, the kept
 * session, and the questions the engine asks for a locked file.
 */
function useLaunch(
  setLaunching: (launching: boolean) => void,
  setNotice: (notice: Notice) => void,
  setKept: (work: readonly WaitingFile[]) => void,
  setFull: (full: ReturnType<typeof unkept>) => void,
): void {
  useEffect(() => {
    const recents = loadRecents();
    void loadCovers();
    const unwatch = watchSavedMarks();
    let live = true;
    let stopFull: (() => void) | undefined;
    const waiting = launch(true).then(async (said) => ({
      said,
      work: await waitingWork(await appSession()),
    }));
    void Promise.all([waiting, recents]).then(([{ said, work }]) => {
      if (!live) return;
      setLaunching(false);
      setKept(work);
      // A password not given is no loss: the file waits on the home page, and changes of it are
      // said by themselves.
      if (said?.kind === 'session-failed' && said.lost.length === 0) return;
      if (said !== undefined) setNotice(said);
    });
    void appSession().then((session) => {
      if (!live) return;
      const look = () => setFull(unkept(session.status.getState()));
      look();
      stopFull = session.status.subscribe(look);
    });
    const service = getEngineService();
    service.setPasswordPrompt(requestPassword);
    return () => {
      live = false;
      stopFull?.();
      unwatch();
      service.setPasswordPrompt(undefined);
    };
  }, [setLaunching, setNotice, setKept, setFull]);
}
