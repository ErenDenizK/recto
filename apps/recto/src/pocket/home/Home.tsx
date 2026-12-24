/**
 * The phone's home page (DSN-141): the person's files as paper on the sky. The one read last is
 * large, with its name beside it; every other one stands under it, three across, the week's
 * first and then the older ones, and the page scrolls, so all of them are reachable. With no file
 * the sample stands there alone, over the bar's one way to open a file. Nothing floats over it but the bar.
 *
 * A sheet pressed grows into its document (`flight.ts`); one held is lifted, and the bar says what
 * can be done with it. While a name is looked for, what answers it is the whole shelf (DSN-155).
 */
import { type Cover, matchesName } from '@pdf-editor/app-core/files';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type { HomeFile } from '../../app/home-files';
import { useWaitingAway } from '../../app/in-view';
import { openedText, pagesText } from '../../app/words';
import { IconLock } from '../../design/icons';
import { getLocale, m } from '../../i18n';
import { useHold } from './hold';
import styles from './home.module.css';

/** An A4 page, and the shape of the room every paper of the shelf stands in. */
const A4 = 1 / Math.SQRT2;
/** What the bar takes over the keyboard. */
const ROOM = 88;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** What is being opened: a file by its id, the sample, or one from the phone's files. */
export type Pending = { readonly file: string } | 'sample' | 'open';

interface HomeProps {
  readonly ref: RefObject<HTMLElement | null>;
  readonly files: readonly HomeFile[];
  readonly covers: Readonly<Record<string, Cover>>;
  readonly pending: Pending | undefined;
  /** The file that is the sample, open: its cover ships with the app. */
  readonly sample: string | undefined;
  readonly inert: boolean;
  /** The sheet whose paper is on its way to its document or back. */
  readonly away: string | undefined;
  /** The sheet that is held. */
  readonly held: string | undefined;
  /** What is looked for by name; undefined while nothing is. */
  readonly typed: string | undefined;
  /** What the keyboard takes at the foot, CSS px. */
  readonly keyboard: number;
  readonly onFile: (file: HomeFile) => void;
  readonly onHold: (file: HomeFile) => void;
  /** Whether there are more files than two screens show. */
  readonly onMany: (many: boolean) => void;
  readonly onSample: () => void;
  /** Whether changed work that waits is out of view (DSN-150). */
  readonly onAway: (away: boolean) => void;
}

/** What is said under a name: its state where it has one, else when it was opened. */
function metaOf(file: HomeFile, now: number, large: boolean): string {
  if (file.changed) return m.home_state_changed();
  const pages = file.pages === undefined ? undefined : pagesText(file.pages);
  const at = file.openedAt ?? file.entry?.openedAt;
  if (large && pages !== undefined) return pages;
  return at === undefined ? (pages ?? m.home_state_open()) : openedText(at, now, getLocale());
}

/** A paper's width over its height: its cover's. */
const shapeOf = (file: HomeFile, cover: Cover | undefined) =>
  file.locked || cover === undefined ? A4 : cover.width / cover.height;

export function Home(props: HomeProps) {
  const { ref, files, covers, pending, sample, inert, onFile, onSample } = props;
  const { away, held, typed, keyboard, onHold, onMany } = props;
  const looking = typed !== undefined && typed !== '';
  // Those a search leaves out are not looked for.
  useWaitingAway(ref, files, 'data-sheet', inert || looking, props.onAway);
  const many = useRef(onMany);
  useEffect(() => {
    many.current = onMany;
  });
  const { length } = files;
  const whole = typed === undefined;
  useLayoutEffect(() => {
    if (!whole || length === 0) return;
    const look = () => {
      const el = ref.current;
      // More to scroll than a screen; the page itself is taller than one (DSN-161).
      if (el) many.current(el.scrollHeight - el.clientHeight > window.innerHeight);
    };
    look();
    window.addEventListener('resize', look);
    return () => window.removeEventListener('resize', look);
  }, [ref, length, whole]);
  useLayoutEffect(() => {
    if (typed !== undefined && ref.current) ref.current.scrollTop = 0;
  }, [ref, typed]);
  const [now] = useState(() => Date.now());
  const [last, ...rest] = files;
  const recent = (file: HomeFile) => now - (file.openedAt ?? file.entry?.openedAt ?? now) < WEEK_MS;
  const parts = [
    { name: 'week', title: m.pocket_this_week(), files: rest.filter(recent) },
    { name: 'older', title: m.pocket_older(), files: rest.filter((file) => !recent(file)) },
  ].filter((part) => part.files.length > 0);

  const sheet = (file: HomeFile, large: boolean) => (
    <Sheet
      key={file.id}
      id={file.id}
      name={file.name}
      meta={metaOf(file, now, large)}
      large={large}
      shape={shapeOf(file, covers[file.id])}
      busy={typeof pending === 'object' && pending.file === file.id}
      away={away === file.id}
      held={held === file.id}
      onPress={() => onFile(file)}
      onHold={() => onHold(file)}
    >
      {file.locked ? (
        <IconLock />
      ) : file.id === sample && covers[file.id] === undefined ? (
        <SampleCover />
      ) : (
        <Picture cover={covers[file.id]} />
      )}
    </Sheet>
  );

  const answers = looking ? files.filter((file) => matchesName(file.name, typed)) : [];
  return (
    <main
      ref={ref}
      className={styles.home}
      style={keyboard > 0 ? { paddingBottom: keyboard + ROOM } : undefined}
      data-pocket-home=""
      data-holding={held === undefined ? undefined : ''}
      inert={inert}
    >
      <h1 className={styles.wordmark}>{m.wordmark()}</h1>
      {looking ? (
        answers.length === 0 ? (
          <p className={styles.none} role="status">
            {m.home_find_none()}
          </p>
        ) : (
          <div className={styles.shelf} data-answers="">
            {answers.map((file) => sheet(file, false))}
          </div>
        )
      ) : last === undefined ? (
        <div className={styles.first}>
          <Sheet
            id="sample"
            name={m.home_sample()}
            meta={m.pocket_sample_hint()}
            busy={pending === 'sample'}
            away={away === 'sample'}
            onPress={onSample}
          >
            <SampleCover />
          </Sheet>
        </div>
      ) : (
        <>
          {sheet(last, true)}
          {parts.map((part) => (
            <section key={part.name} aria-labelledby={`part-${part.name}`}>
              <h2 id={`part-${part.name}`} className={styles.part}>
                {part.title}
              </h2>
              <div className={styles.shelf}>{part.files.map((file) => sheet(file, false))}</div>
            </section>
          ))}
        </>
      )}
    </main>
  );
}

interface SheetProps {
  readonly id: string;
  readonly name: string;
  readonly meta: string;
  readonly large?: boolean;
  readonly shape?: number;
  readonly busy: boolean;
  readonly away: boolean;
  readonly held?: boolean;
  readonly onPress: () => void;
  readonly onHold?: () => void;
  readonly children: ReactNode;
}

/** One file: its first page, and under it, or beside the large one, its name and its state. */
function Sheet(props: SheetProps) {
  const { id, name, meta, large, shape = A4, busy, away, held, onPress, onHold, children } = props;
  const pressing = useHold(onPress, onHold);
  return (
    <button
      type="button"
      className={styles.sheet}
      data-large={large === true ? '' : undefined}
      data-sheet={id}
      data-away={away ? '' : undefined}
      data-held={held === true ? '' : undefined}
      aria-busy={busy || undefined}
      {...pressing}
    >
      <span className={styles.stand}>
        <span
          className={styles.paper}
          data-paper=""
          style={{ width: `${Math.min(1, shape / A4) * 100}%`, aspectRatio: shape }}
        >
          {children}
        </span>
      </span>
      <span className={styles.words}>
        <b className={styles.name}>{name}</b>
        <span className={styles.meta}>{meta}</span>
      </span>
    </button>
  );
}

const SampleCover = () => (
  <img
    className={styles.picture}
    src={`${import.meta.env.BASE_URL}sample/cover-${getLocale()}.webp`}
    alt=""
    draggable={false}
  />
);

/** A file's first page; until it is drawn, or where none was taken, the paper stays blank. */
function Picture({ cover }: { readonly cover: Cover | undefined }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = ref.current;
    if (!img || cover === undefined) return;
    const url = URL.createObjectURL(cover.blob);
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [cover]);
  if (cover === undefined) return null;
  return (
    <img
      ref={ref}
      className={styles.picture}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  );
}
