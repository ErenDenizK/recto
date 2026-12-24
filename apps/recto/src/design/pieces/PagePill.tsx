/**
 * The page pill: where the reader is ("3 / 12") and the zoom, as two text capsules in one piece
 * at the bottom right (DSN-101). Each capsule is as long as the longest text it can show, so the
 * pill does not change size while pages turn: `pagePillItems` measures those texts.
 *
 * Pressed, the page readout takes a number in its own place (DSN-163): Enter goes to that page,
 * the last one for a number past it; Escape and leaving the field leave the page as it is. A
 * control may stand before the two (the document's outline).
 */
import { Toolbar } from '@base-ui/react/toolbar';
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import { capLength, CTL, type Item, type Rect } from '../system';
import { textWidth } from '../text';
import { type Arrival, Piece } from './Piece';
import styles from './pieces.module.css';
import { Tooltip } from './Tooltip';

/** The pill's two capsules, as long as the widest page readout and zoom text. */
export function pagePillItems(widestPage: string, widestZoom: string, led = false): Item[] {
  return [
    ...(led ? [CTL] : []),
    { kind: 'cap', len: capLength(textWidth(widestPage)) },
    { kind: 'cap', len: capLength(textWidth(widestZoom)) },
  ];
}

/** Going to a page by its number. */
export interface PageJump {
  /** What a press on the readout does. */
  readonly label: string;
  /** The readout with it, for assistive technology. */
  readonly said: string;
  /** Goes to a page, from 1. */
  readonly onPage: (page: number) => void;
}

interface PagePillProps {
  label: string;
  rect: Rect;
  items: readonly Item[];
  page: number;
  count: number;
  /** Without it the readout is one, and takes no press. */
  jump?: PageJump;
  zoom: string;
  zoomLabel: string;
  onZoom: () => void;
  /** How it hands over to the piece that takes its place (DSN-119). */
  arrival?: Arrival;
  /** The control before the capsules, when `items` starts with one, and whether it is open. */
  children?: ReactNode;
  childOpen?: boolean;
}

export function PagePill({
  label,
  rect,
  items,
  page,
  count,
  jump,
  zoom,
  zoomLabel,
  onZoom,
  arrival,
  children,
  childOpen = false,
}: PagePillProps) {
  const [pageLen = 0, zoomLen = 0] = items.flatMap((it) => (it.kind === 'cap' ? [it.len] : []));
  return (
    <Piece
      name="pill"
      label={label}
      rect={rect}
      items={items}
      selected={children ? [childOpen ? 0 : null] : undefined}
      tipSide="top"
      arrival={arrival}
    >
      {children}
      {jump ? (
        <PageField page={page} count={count} jump={jump} width={pageLen} />
      ) : (
        <span className={styles.cap} data-cap="" aria-live="polite" style={{ width: pageLen }}>
          <Readout page={page} count={count} />
        </span>
      )}
      <Tooltip label={zoomLabel} side="top">
        <Toolbar.Button
          className={styles.cap}
          data-cap=""
          aria-label={`${zoomLabel} ${zoom}`}
          onClick={onZoom}
          style={{ width: zoomLen }}
        >
          {zoom}
        </Toolbar.Button>
      </Tooltip>
    </Piece>
  );
}

const Readout = ({ page, count }: { page: ReactNode; count: number }) => (
  <span>
    {page}
    <span className={styles.of}> / {count}</span>
  </span>
);

interface PageFieldProps {
  page: number;
  count: number;
  jump: PageJump;
  width: number;
}

function PageField({ page, count, jump, width }: PageFieldProps) {
  /** What is typed; none while it is a readout. */
  const [typed, setTyped] = useState<string>();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const returning = useRef(false);
  const typing = typed !== undefined;

  useLayoutEffect(() => {
    if (typing) {
      // Let to scroll: a tablet's keyboard comes over the pill, and the browser moves it clear.
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (returning.current) {
      returning.current = false;
      buttonRef.current?.focus({ preventScroll: true });
    }
  }, [typing]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    // Escape leaves this field, and nothing else with it.
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Enter' && typed) {
      jump.onPage(Math.min(count, Math.max(1, Number(typed))));
    }
    returning.current = true;
    setTyped(undefined);
  };

  return (
    <>
      <span
        className={`${styles.cap} ${styles.pageCap}`}
        data-cap=""
        data-typing={typing || undefined}
        style={{ width }}
      >
        {typing ? (
          <Readout
            count={count}
            page={
              <Toolbar.Input
                ref={inputRef}
                className={styles.pageInput}
                aria-label={jump.label}
                inputMode="numeric"
                enterKeyHint="go"
                autoComplete="off"
                maxLength={String(count).length}
                value={typed}
                // As wide as what is typed, so the number stays where the readout has it.
                style={{ width: `${Math.max(1, typed.length)}ch` }}
                onChange={(event) => setTyped(event.target.value.replace(/\D/g, ''))}
                onKeyDown={onKeyDown}
                onBlur={() => setTyped(undefined)}
              />
            }
          />
        ) : (
          <Tooltip label={jump.label} side="top">
            <Toolbar.Button
              ref={buttonRef}
              className={styles.cap}
              aria-label={jump.said}
              onClick={() => setTyped(String(page))}
            >
              <Readout page={page} count={count} />
            </Toolbar.Button>
          </Tooltip>
        )}
      </span>
      {/* Turning pages is heard as it was: the button's own name is read when it is come to. */}
      <span className={styles.said} aria-live="polite">
        {page} / {count}
      </span>
    </>
  );
}
