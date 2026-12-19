/**
 * The select tool's pill (DSN-116): with nothing selected, one short line in the bottom band;
 * with a mark selected, its one action, Delete, beside the mark (DSN-128). Nothing else: no
 * colour, no second selection.
 */
import type { Rect } from '../design';
import { BandPiece } from '../edit/BandPiece';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import { deleteSelected, markStore } from './state';

export function SelectPiece({ pill }: { readonly pill: Rect }) {
  const selected = useStore(markStore, (s) => s.selected);
  return (
    <BandPiece
      pill={pill}
      label={m.select_piece()}
      message={selected === null ? m.select_hint() : null}
      actions={
        selected === null
          ? []
          : [{ id: 'delete', label: m.select_delete(), run: () => void deleteSelected() }]
      }
      anchored={false}
      beside={selected !== null}
    />
  );
}
