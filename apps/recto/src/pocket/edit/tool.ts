/**
 * What the shell knows of a tool that changes the document on a phone (DSN-174): one contract for
 * all of them, so the shell (`Pocket.tsx`) is written once and holds nothing of a tool's own.
 *
 * - **Entry.** `pocket/<tool>/entry.ts` has only its name and its icon; all else comes with `load`.
 *   Its icon is from `../icons` or `../../design/icons`, never from `../../design`, which would bring
 *   the large screen's glass onto every phone.
 * - **On** at once: `start` sets `depth` to 1 before it returns, since the tray stands until then.
 * - **What it cannot write** stays open and is said a step deeper (`depth` 2, `failedForm`), so Back
 *   has something to close.
 */
import type { DocumentId } from '@pdf-editor/app-core/workspace';
import type { ReactNode } from 'react';

import type { Form } from '../bar/Bar';
import type { ReadHandle } from '../read/Read';

/** What a tool needs to know of the screen. */
export interface View {
  readonly handle: ReadHandle | null;
  readonly top: number;
  /** The bar's height with what is under it. */
  readonly foot: number;
}

export interface ToolState {
  /** What the bar is; undefined while it is not this tool's turn. */
  readonly form: Form | undefined;
  /** Off; on; something inside it is open. */
  readonly depth: 0 | 1 | 2;
  /** Presses on the page are its own: the reader's tap and double tap are off. */
  readonly holds: boolean;
  /** An edit is on its way into the document. */
  readonly writing: boolean;
  /** The offers of `app/offer.ts` are shown while it is on. */
  readonly offers: boolean;
  /** A layer over the whole reader, which is not to be pressed meanwhile. */
  readonly screen?: ReactNode;
}

export const OFF: ToolState = {
  form: undefined,
  depth: 0,
  holds: false,
  writing: false,
  offers: false,
};

export interface Tool {
  readonly subscribe: (heard: () => void) => () => void;
  /** The same object until something changed. */
  readonly getState: () => ToolState;
  /** After every render of the shell. */
  see(view: View): void;
  start(): void;
  /** Closes the innermost: depth 2 to 1, 1 to 0. */
  back(): void;
  /** Commits and ends; false when something cannot be written: it stays open and says why. */
  leave(): Promise<boolean>;
  /** A tap the page did not use, window px; true: it was taken. */
  tap?(at: { readonly x: number; readonly y: number }): boolean;
}

/** One that is on by itself while a document with fields is read, and has no button (DSN-165). */
export interface Resident extends Tool {
  /** `allowed`: its fields can be pressed now. */
  follow(document: DocumentId | undefined, allowed: boolean): void;
}

export interface Entry<T extends Tool = Tool> {
  readonly label: () => string;
  readonly Icon: () => ReactNode;
  readonly load: () => Promise<T>;
}
