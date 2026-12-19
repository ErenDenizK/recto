/**
 * The sign tool's pill (DSN-114): with a saved signature and nothing selected, one short line
 * and Signatures (which opens the card's list) in the bottom band; with a signature selected,
 * Delete alone, beside the signature (DSN-128). Nothing while the card is open: it holds the
 * screen's one action.
 */
import type { Rect } from '../design';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import { type BandAction, BandPiece } from './BandPiece';
import { deleteSelected, openCard, saved, type SignAction, signPill, signStore } from './signing';

const LABEL: Record<SignAction, () => string> = {
  list: () => m.sign_list(),
  delete: () => m.sign_delete(),
};

const RUN: Record<SignAction, () => void> = {
  list: () => openCard('list'),
  delete: () => void deleteSelected(),
};

export function SignPiece({ pill }: { readonly pill: Rect }) {
  const state = useStore(signStore, (s) => s);
  const savedState = useStore(saved().store, (s) => s);
  const { hint, actions } = signPill(state, savedState);
  const offered: BandAction[] = actions.map((id) => ({ id, label: LABEL[id](), run: RUN[id] }));
  return (
    <BandPiece
      pill={pill}
      label={m.sign_piece()}
      message={hint ? m.sign_hint() : null}
      actions={offered}
      anchored={false}
      beside={state.selected !== null}
    />
  );
}
