/**
 * The fields of the file's own form over a page while reading (DSN-165): no mode and no panel. A
 * field that can be filled wears one light wash; a press on it fills it.
 *
 * - **At rest** the page's own picture shows the value, as the file draws it. A field's control
 *   lies over it with its words transparent, so the caret and a selection stand in the page's own
 *   letters, and a screen reader hears the name and the value.
 * - **Typed**, the field shows its own words over the page's: in the face, at the size and in the
 *   lines that are then written (`layoutField`, PF-47), so nothing moves as it is left.
 * - **Leaving** commits (`drafts.ts`). Tab and Shift+Tab go to the next field as the document has
 *   them, over its pages, the page following; past either end the browser takes them on. Enter in
 *   a field of one line commits and stays; Escape leaves the form for the page.
 * - What cannot be filled here has nothing over it: read-only and hidden fields, signatures,
 *   buttons.
 */
import {
  ensureForm,
  type FieldStop,
  formStore,
  nextStop,
  pageStops,
  sameValue,
} from '@pdf-editor/app-core/forms';
import {
  orientedPlacement,
  type PageFrame,
  turnedBy,
  userRectToCss,
  viewStore,
} from '@pdf-editor/app-core/viewer';
import {
  activeDocument,
  type SourceId,
  type VirtualDocument,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import { plain } from '@pdf-editor/engine/forms';
import { type CSSProperties, type KeyboardEvent, useEffect } from 'react';

import type { PageOverlayProps } from '../reader/overlay';
import { useStore } from '../reader/use-store';
import { ChoiceField } from './ChoiceField';
import { draftStore, fieldKey, leaveField, setField, shownValue } from './drafts';
import { useFieldFaces } from './face';
import styles from './forms.module.css';
import { ListField } from './ListField';
import { TextField } from './TextField';

/** What every kind of field is given. */
export interface FieldProps {
  readonly stop: FieldStop;
  /** The field as it now stands, its draft included. */
  readonly value: FieldStop['field']['value'];
  /** Its words differ from the page's picture, or did until the page paints them, or are not in it. */
  readonly drawn: boolean;
  readonly scale: number;
  /** Its box, turned as its words are. */
  readonly style: CSSProperties;
  /** What marks its control: found again by Tab, by the page's paint and by the keys. */
  readonly control: Record<`data-${string}`, string | undefined>;
  readonly label: string;
}

/** A field Tab went to on a page not laid yet. */
let wanted: string | undefined;

const stopKey = ({ pageId, field, widget }: Pick<FieldStop, 'pageId' | 'field' | 'widget'>) =>
  `${pageId} ${widget} ${field.name}`;

/** Puts the caret in the field of `key`, its words selected as a Tab does. */
function enter(key: string): boolean {
  const el = document.querySelector<HTMLElement>(`[data-stop="${CSS.escape(key)}"]`);
  if (!el) return false;
  el.focus({ preventScroll: true });
  if (el instanceof HTMLInputElement) el.select();
  return true;
}

function goTo(stop: FieldStop): void {
  const { widgets } = stop.field;
  const reveal = widgets?.[stop.widget]?.rect;
  viewStore.getState().scrollToPage(stop.pageId, reveal ? { reveal } : undefined);
  const key = stopKey(stop);
  wanted = enter(key) ? undefined : key;
}

/** How a widget lies on the page as it is shown: `turned` clockwise. */
function placed(frame: PageFrame, { field, widget }: FieldStop): CSSProperties {
  const at = field.widgets?.[widget];
  if (at === undefined) return {};
  // Its words are turned anticlockwise on the page.
  const turned = turnedBy(frame, at.look?.turn ?? 0);
  const { left, top, length, thickness } = orientedPlacement(userRectToCss(frame, at.rect), turned);
  return {
    left,
    top,
    width: length,
    height: thickness,
    ...(turned === 0 ? {} : { transform: `rotate(${turned}deg)`, transformOrigin: '0 0' }),
  };
}

export function FieldLayer(props: PageOverlayProps) {
  const doc = useStore(workspaceStore, (s) => activeDocument(s.workspace));
  if (props.sourceId === undefined || doc === undefined) return null;
  return <PageFields {...props} sourceId={props.sourceId} doc={doc} />;
}

function PageFields({
  sourceId,
  pageIndex,
  frame,
  box,
  doc,
}: PageOverlayProps & { readonly sourceId: SourceId; readonly doc: VirtualDocument }) {
  const sources = useStore(formStore, (s) => s.sources);
  const drafts = useStore(draftStore, (s) => s);
  useEffect(() => ensureForm(sourceId), [sourceId, sources]);

  const page = doc.pages[pageIndex];
  const stops = page === undefined ? [] : pageStops(sources, page);
  useFieldFaces(stops);
  if (stops.length === 0) return null;

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const at = (event.target as HTMLElement).closest<HTMLElement>('[data-stop]')?.dataset.stop;
    const stop = stops.find((s) => stopKey(s) === at);
    if (stop === undefined) return;
    if (event.key === 'Tab') {
      const next = nextStop(doc, stop, event.shiftKey ? -1 : 1);
      if (next === undefined) return;
      event.preventDefault();
      goTo(next);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget
        .closest<HTMLElement>('[data-reader-viewport]')
        ?.focus({ preventScroll: true });
    }
  };

  return (
    // The keys of the fields in it, as they bubble.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className={styles.layer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      data-fields={pageIndex}
      onKeyDown={onKeyDown}
    >
      {stops.map((stop) => (
        <Field key={stopKey(stop)} stop={stop} frame={frame} drafts={drafts} />
      ))}
    </div>
  );
}

function Field({
  stop,
  frame,
  drafts,
}: {
  readonly stop: FieldStop;
  readonly frame: PageFrame;
  readonly drafts: ReturnType<typeof draftStore.getState>;
}) {
  const { source, field } = stop;
  const { name } = field;
  const id = stopKey(stop);
  useEffect(() => {
    if (wanted === id && enter(id)) wanted = undefined;
    // Its page went out of reach with its words typed: they are taken.
    return () => void leaveField(source, name);
  }, [id, source, name]);
  const key = fieldKey(source, name);
  const draft = drafts.get(key);
  const props: FieldProps = {
    stop,
    value: shownValue(drafts, source, field),
    drawn: draft !== undefined || field.unseen === true,
    scale: frame.scale,
    style: placed(frame, stop),
    control: {
      'data-field': key,
      'data-stop': id,
      // `back`: typed, and undone to what the document holds (`watchMarkKeys`).
      'data-typed':
        draft?.state !== 'typed'
          ? undefined
          : draft.undone && sameValue(draft.value, field.value ?? '')
            ? 'back'
            : '',
    },
    label: field.tooltip ?? name,
  };
  switch (field.kind) {
    case 'checkbox':
    case 'radio':
      return <BoxField {...props} />;
    case 'combobox':
      return <ChoiceField {...props} />;
    case 'listbox':
      return <ListField {...props} />;
    default:
      return <TextField {...props} />;
  }
}

/** A checkbox or a radio button: the press is its answer. */
function BoxField({ stop, value, style, control, label }: FieldProps) {
  const { source, field, widget } = stop;
  const own = field.widgets?.[widget]?.exportValue;
  const on = typeof value === 'string' ? value === own : value === true;
  const radio = field.kind === 'radio';
  // The boxes of one checkbox may stand for different things: then the one pressed is named.
  const several = new Set(field.widgets?.map((w) => w.exportValue)).size > 1;
  const press = () => {
    if (radio && on) return;
    void setField(source, field.name, on ? false : (radio || several) && own ? own : true);
  };
  return (
    <button
      type="button"
      role={radio ? 'radio' : 'checkbox'}
      aria-checked={on}
      aria-label={radio && own ? `${label}: ${plain(own)}` : label}
      className={styles.field}
      style={style}
      {...control}
      onClick={press}
    />
  );
}
