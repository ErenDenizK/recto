/**
 * The text view (PRD-48, DSN-180): the open document's text set anew in the app's own type, one
 * column as wide as the window allows, with a picture of the page wherever something cannot be set
 * truthfully. It fills its parent and lies over the pages, which stay where they are; it shows
 * itself once the page it was opened at is set. What keeps the reader's line in its place is in
 * `reading.ts`.
 */
import {
  type ArticlePage,
  type ArticlePiece,
  joinPages,
  type TextRun,
} from '@pdf-editor/app-core/article';
import { reducedMotion } from '@pdf-editor/app-core/motion';
import type { DocumentId, VirtualDocument, VirtualPage } from '@pdf-editor/app-core/workspace';
import {
  Fragment,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { m } from '../i18n';
import styles from './article.module.css';
import { Picture } from './Picture';
import type { Place } from './place';
import { Reading } from './reading';
import { Scan } from './Scan';

/** The pages give way to the text over this, and come back over it, ms. */
const FADE_MS = 160;

export interface ArticleHandle {
  readonly viewport: HTMLElement;
  readonly show: (place: Place) => void;
  /** Whether it stands where it was taken to, and no hand has moved it since. */
  readonly still: () => boolean;
  /** Lets go of the text, which stays as it is until it has faded; answers where it stood. */
  readonly leave: () => Place;
}

interface ArticleViewProps {
  readonly document: VirtualDocument;
  /** The place it opens at. */
  readonly start: Place;
  /** Room for what lies over the text at the top and the bottom, CSS px. */
  readonly top: number;
  readonly foot: number;
  /** It fades out, and says when it is gone. */
  readonly leaving: boolean;
  readonly onHandle: (handle: ArticleHandle | null) => void;
  readonly onReady: () => void;
  readonly onGone: () => void;
  /** A picture was pressed: its page, at that place. */
  readonly onShowPage: (place: Place) => void;
}

/** Between what lies over the text and its first line, and a line that was gone to, CSS px. */
const HEAD = 28;
const OVER_LINE = 14;

const fade = (el: HTMLElement, opacity: [number, number]) =>
  el.animate({ opacity }, { duration: FADE_MS, easing: 'ease', fill: 'forwards' });

export function ArticleView(props: ArticleViewProps) {
  const { document, start, top, foot, leaving, onShowPage } = props;
  const ref = useRef<HTMLElement>(null);
  const live = useRef(props);
  useLayoutEffect(() => {
    live.current = props;
  });
  const [ready, setReady] = useState(false);
  const [reading] = useState(
    () => new Reading(document.id, start, top + OVER_LINE, () => setReady(true)),
  );
  const { pages, height, scan } = useSyncExternalStore(reading.subscribe, reading.getState);

  useEffect(() => {
    const view = ref.current;
    if (!view) return;
    const detach = reading.attach(view);
    live.current.onHandle({
      viewport: view,
      show: (place) => reading.show(place),
      still: () => reading.still(),
      leave: () => reading.leave(),
    });
    return () => {
      live.current.onHandle(null);
      detach();
    };
  }, [reading]);

  useLayoutEffect(() => {
    const view = ref.current;
    if (!ready || !view) return;
    view.focus({ preventScroll: true });
    if (!reducedMotion()) fade(view, [0, 1]);
    live.current.onReady();
  }, [ready]);
  useLayoutEffect(() => {
    const view = ref.current;
    if (!leaving || !view) return;
    const gone = () => live.current.onGone();
    if (reducedMotion()) gone();
    else fade(view, [1, 0]).finished.then(gone, gone);
  }, [leaving]);

  return (
    <article
      ref={ref}
      className={styles.view}
      data-text-view=""
      data-ready={ready || undefined}
      aria-label={m.text_region({ title: document.title })}
      // The text scrolls from the keyboard: it takes focus (WCAG 2.1.1).
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      style={{ paddingTop: top + HEAD, paddingBottom: foot + HEAD }}
    >
      {document.pages.map((page, i) => {
        const known = pages.has(page.id);
        const own = pages.get(page.id);
        const before = pages.get(document.pages[i - 1]?.id ?? page.id);
        const after = pages.get(document.pages[i + 1]?.id ?? page.id);
        return (
          <div
            key={page.id}
            className={styles.page}
            data-text-page={i}
            data-set={known || undefined}
            style={known || height === undefined ? undefined : { height }}
          >
            {own !== undefined ? (
              <PageText
                page={page}
                number={i + 1}
                own={own}
                before={i > 0 ? before : undefined}
                after={i + 1 < document.pages.length ? after : undefined}
                scan={scan === page.id ? document.id : undefined}
                onShowPage={(y) => onShowPage({ page: i, y })}
              />
            ) : known ? (
              <div className={styles.failed}>
                <p>{m.text_page_failed({ number: i + 1 })}</p>
                <button
                  type="button"
                  className={styles.open}
                  onClick={() => onShowPage({ page: i, y: 0 })}
                >
                  {m.text_show_page()}
                </button>
              </div>
            ) : null}
          </div>
        );
      })}
    </article>
  );
}

interface PageTextProps {
  readonly page: VirtualPage;
  readonly number: number;
  readonly own: ArticlePage;
  /** The pages on either side, as far as they are read: a paragraph may go on over the turn. */
  readonly before: ArticlePage | undefined;
  readonly after: ArticlePage | undefined;
  /** The document, when this is the page that says it is a scan. */
  readonly scan: DocumentId | undefined;
  readonly onShowPage: (y: number) => void;
}

function PageText({ page, number, own, before, after, scan, onShowPage }: PageTextProps) {
  const left = before === undefined ? own : joinPages(before, own)[1];
  const whole = after === undefined ? left : joinPages(left, after)[0];
  // A piece keeps its key when the page before it takes the first of them.
  const gone = own.pieces.length - left.pieces.length;
  const skipped = gone === 0 ? -1 : own.pieces.findIndex((piece, i) => piece !== left.pieces[i]);
  const keyed = whole.pieces.map((piece, i) => ({
    piece,
    key: skipped >= 0 && i >= skipped ? i + 1 : i,
  }));
  const out: ReactNode[] = [];
  for (let i = 0; i < keyed.length; i++) {
    const one = keyed[i];
    if (one === undefined) continue;
    if (one.piece.kind !== 'item') {
      out.push(
        <PieceView
          key={one.key}
          piece={one.piece}
          page={page}
          number={number}
          body={own.body}
          onShowPage={onShowPage}
        />,
      );
      continue;
    }
    const items = [one];
    for (let next = keyed[i + 1]; next?.piece.kind === 'item'; next = keyed[i + 1]) {
      items.push(next);
      i += 1;
    }
    out.push(
      // Safari takes a list without marks for no list.
      // eslint-disable-next-line jsx-a11y/no-redundant-roles
      <ul key={one.key} role="list" className={styles.list}>
        {items.map(({ piece, key }) =>
          piece.kind === 'item' ? (
            <li key={key} data-piece={piece.y} data-small={piece.small}>
              <span className={styles.marker}>{piece.marker ?? '•'}</span>
              <span>
                <Runs runs={piece.runs} />
              </span>
            </li>
          ) : null,
        )}
      </ul>,
    );
  }
  if (scan === undefined) return out;
  // Under the picture, which comes first, and over the words read off it.
  return (
    <>
      {out.slice(0, 1)}
      <Scan document={scan} isRead={own.pieces.length > 1} />
      {out.slice(1)}
    </>
  );
}

function PieceView({
  piece,
  page,
  number,
  body,
  onShowPage,
}: {
  readonly piece: Exclude<ArticlePiece, { kind: 'item' }>;
  readonly page: VirtualPage;
  readonly number: number;
  readonly body: number;
  readonly onShowPage: (y: number) => void;
}) {
  if (piece.kind === 'picture') {
    return (
      <Picture
        page={page}
        number={number}
        piece={piece}
        body={body}
        onShow={() => onShowPage(piece.y)}
      />
    );
  }
  const text = <Runs runs={piece.runs} />;
  if (piece.kind === 'paragraph') {
    return (
      <p data-piece={piece.y} data-small={piece.small}>
        {text}
      </p>
    );
  }
  const Heading = ({ 1: 'h2', 2: 'h3', 3: 'h4' } as const)[piece.level];
  return <Heading data-piece={piece.y}>{text}</Heading>;
}

function Runs({ runs }: { readonly runs: readonly TextRun[] }) {
  return runs.map(({ text, bold, italic, mono, shift }, i) => {
    let out: ReactNode = text;
    if (mono) out = <code>{out}</code>;
    if (italic) out = <i>{out}</i>;
    if (bold) out = <b>{out}</b>;
    if (shift === 'raised') out = <sup>{out}</sup>;
    if (shift === 'lowered') out = <sub>{out}</sub>;
    // The runs of a piece, in order.
    return <Fragment key={i}>{out}</Fragment>;
  });
}
