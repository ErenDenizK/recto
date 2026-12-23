/**
 * Signing, as the shell knows it (DSN-156): whether something is being signed, and what undo
 * takes back. All that signs is in `sign/`, loaded as the finger lands on Sign and not before.
 */
import { workspaceStore } from '@pdf-editor/app-core/workspace';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { useStore } from '../reader/use-store';
import type { Form } from './bar/Bar';
import type { signForm } from './sign';
import type { Signing, SignState, View } from './sign/signing';

const load = () => import('./sign');
const OFF: SignState = { mode: 'off', on: [], moving: false, writing: false, failed: false };
const never = () => () => undefined;

export interface Sign {
  readonly mode: SignState['mode'];
  /** A signature is on its way into the document. */
  readonly writing: boolean;
  readonly failed: boolean;
  /** Takes back the signature's step that was the last thing done; undefined when none was. */
  readonly undo: (() => void) | undefined;
  readonly load: () => void;
  readonly start: () => void;
  readonly form: (mode: 'pad' | 'held') => Form | undefined;
  /** What Back does: the pad is put away, what is held is on its page. */
  readonly close: () => void;
  readonly leave: () => void;
  /** Takes hold of the signature at a point of the window, if one is there. */
  readonly grab: (at: { readonly x: number; readonly y: number }) => Promise<boolean>;
}

export function useSign(view: () => View): Sign {
  const [ready, setReady] = useState<
    { readonly own: Signing; readonly form: typeof signForm } | undefined
  >(undefined);
  const [missing, setMissing] = useState(false);
  const own = ready?.own;
  const state = useSyncExternalStore(own?.subscribe ?? never, own?.getState ?? (() => OFF));
  const present = useStore(workspaceStore, ({ history }) => history.present);
  useEffect(() => own?.see(view()));
  const { mode, writing } = state;
  return {
    mode,
    writing,
    failed: state.failed || missing,
    undo: own?.isMine(present) === true && !writing ? () => void own.undo() : undefined,
    load: () => void load().catch(() => undefined),
    start: () => {
      load().then(
        ({ sign, signForm }) => {
          const next = sign();
          next.see(view());
          setReady({ own: next, form: signForm });
          void next.start();
        },
        () => setMissing(true),
      );
    },
    form: (mode) => (own === undefined ? undefined : ready?.form(own, mode)),
    close: () => {
      setMissing(false);
      own?.close();
    },
    leave: () => own?.leave(),
    grab: (at) => (own === undefined ? Promise.resolve(false) : own.grab(at)),
  };
}
