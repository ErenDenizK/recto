/**
 * The faces of a form's fields in the interface (PF-47): the very files the engine draws a filled
 * field in, each under its own name.
 */
import type { FieldStop } from '@pdf-editor/app-core/forms';
import {
  type FieldLayout,
  layoutField,
  type MeasureText,
  pageFaceUrl,
} from '@pdf-editor/engine/forms';
import type { FormField, FormFieldWidget } from '@pdf-editor/engine';
import { useEffect, useSyncExternalStore } from 'react';

import { loadFace } from '../textbox/face';

type Face = NonNullable<FormFieldWidget['look']>['face'];

const measures = new Map<Face, MeasureText>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The one-width face of a comb's transparent words, whatever face its letters are drawn in. */
export const COMB_FACE: Face = 'JetBrainsMono-Regular';

/** The CSS family of `face`. */
export const familyOf = (face: Face) => `Recto ${face}`;

const facesOf = ({ field, widget }: FieldStop): Face[] => {
  if (field.kind === 'checkbox' || field.kind === 'radio') return [];
  const face = field.widgets?.[widget]?.look?.face ?? 'Arimo-Regular';
  return field.comb ? [face, COMB_FACE] : [face];
};

/** Loads the faces the fields of a page are set in, before one of them is pressed. */
export function useFieldFaces(stops: readonly FieldStop[]): void {
  const faces = [...new Set(stops.flatMap(facesOf))].sort().join(' ');
  useEffect(() => {
    for (const face of faces.split(' ').filter(Boolean) as Face[]) {
      if (measures.has(face)) continue;
      loadFace(familyOf(face), pageFaceUrl(face)).then(
        (measure) => {
          measures.set(face, measure);
          for (const listener of listeners) listener();
        },
        // The words stand in the browser's own face until a field asks again.
        () => undefined,
      );
    }
  }, [faces]);
}

/** Half the size for a letter: until the face is here. */
const about: MeasureText = (text) => text.length / 2;

/** How `field`, holding `value`, is set in its widget. */
export function useLayout(
  field: FormField,
  widget: FormFieldWidget,
  value: FormField['value'],
): FieldLayout {
  const face = widget.look?.face ?? 'Arimo-Regular';
  const measure = useSyncExternalStore(subscribe, () => measures.get(face));
  // An undefined value is one the field does not have.
  const { value: _was, ...rest } = field;
  return layoutField(value === undefined ? rest : { ...rest, value }, widget, measure ?? about);
}
