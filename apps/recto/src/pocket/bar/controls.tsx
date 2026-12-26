/** The controls the bar's forms are made of (DSN-141): 44 px round ones, and one with words. */
import type { ComponentProps, ReactNode } from 'react';

import styles from './bar.module.css';

interface ControlProps extends Omit<ComponentProps<'button'>, 'className' | 'aria-label'> {
  readonly label: string;
  /** It is the next step: the one blue thing. */
  readonly next?: boolean;
  readonly children: ReactNode;
}

/** A round control with an icon. */
export function Control({ label, next = false, children, ...rest }: ControlProps) {
  return (
    <button
      type="button"
      className={styles.control}
      aria-label={label}
      data-next={next || undefined}
      data-item=""
      {...rest}
    >
      {children}
    </button>
  );
}

/** A colour to take: a dot, in a ring while it is the one in the hand. Marks and text use it. */
export function Swatch({
  label,
  colour,
  on,
  onClick,
}: {
  readonly label: string;
  readonly colour: string;
  readonly on: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Control label={label} aria-pressed={on} onClick={onClick}>
      <span className={styles.swatch} style={{ background: colour }} />
    </Control>
  );
}

interface ActionProps extends Omit<ComponentProps<'button'>, 'className'> {
  /** The way out, beside the one blue next step. */
  readonly quiet?: boolean;
}

/** A control with words: the next step, or the quiet way out beside it. */
export function Action({ quiet = false, ...rest }: ActionProps) {
  return (
    <button
      type="button"
      className={styles.action}
      data-quiet={quiet || undefined}
      data-item=""
      {...rest}
    />
  );
}

/** What the bar says or asks, and its answers under it. */
export function Said({
  title,
  text,
  children,
  alert = false,
}: {
  readonly title?: string | undefined;
  readonly text: string;
  readonly children?: ReactNode;
  readonly alert?: boolean;
}) {
  return (
    <>
      <div className={styles.said} role={alert ? 'alert' : undefined} data-item="">
        {title === undefined ? null : <b className={styles.saidTitle}>{title}</b>}
        <span className={title === undefined ? styles.saidAlone : styles.saidText}>{text}</span>
      </div>
      {children === undefined ? null : <div className={styles.answers}>{children}</div>}
    </>
  );
}

/** A page's number in a page: the control's face, and the handle on the ruler. */
export function PageNumber({ number }: { readonly number: number }) {
  return (
    <span className={styles.leaf} data-long={number > 99 || undefined}>
      {number}
    </span>
  );
}
