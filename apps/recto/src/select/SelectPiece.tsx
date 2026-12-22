/**
 * The select tool's pill (DSN-116): with nothing selected, one short line in the bottom band;
 * with a mark selected, its one action, Delete, beside the mark (DSN-128); with several, how many
 * they are and Delete, beside them (DSN-131). Nothing else.
 */
import type { Rect } from '../design';
import { BandPiece } from '../edit/BandPiece';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import { deleteSelected, markStore } from './state';

export function SelectPiece({ pill }: { readonly pill: Rect }) {
  const count = useStore(markStore, (s) => s.group?.marks.length ?? (s.selected ? 1 : 0));
  return (
    <BandPiece
      pill={pill}
      label={m.select_piece()}
      message={count === 0 ? m.select_hint() : count > 1 ? m.select_count({ count }) : null}
      actions={
        count === 0
          ? []
          : [{ id: 'delete', label: m.select_delete(), run: () => void deleteSelected() }]
      }
      anchored={false}
      beside={count > 0}
    />
  );
}
