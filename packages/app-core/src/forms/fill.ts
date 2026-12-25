/**
 * Filling a field: one undo step for each (PF-47), in the edit runner's queue like every other
 * change of a file, so it survives a reload, a closed tab and a move of its page.
 */
import type { EngineEdit, SourceId, Workspace } from '@pdf-editor/document-model';
import type { FormField } from '@pdf-editor/engine';

import { executeEdit, runAction } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import { formStore, sameValue } from './form-store';

const KIND = 'form.set-value';

function fillEdit(source: SourceId, field: FormField, value: FormField['value']): EngineEdit {
  return {
    id: globalThis.crypto.randomUUID(),
    source,
    pageIndex: field.pageIndex,
    kind: KIND,
    payload: { name: field.name, value: value ?? null },
  };
}

/**
 * The edit that would put `value` into a field now; none when it holds it, or is no longer here.
 * An open editor names this to the session, so a page left with it open keeps what was typed.
 */
export function fillEdits(
  source: SourceId,
  name: string,
  value: FormField['value'],
): readonly EngineEdit[] {
  const field = formStore.getState().sources[source]?.find((f) => f.name === name);
  return field === undefined || sameValue(field.value, value)
    ? []
    : [fillEdit(source, field, value)];
}

/**
 * Puts `value` into a field. Resolves to whether something changed; rejects when the engine
 * refuses it (a letter no face here has).
 */
export async function fillField(
  source: SourceId,
  name: string,
  value: FormField['value'],
): Promise<boolean> {
  const done = await runAction(
    async (ctx) => {
      const field = (await ctx.editor.listFormFields(source)).find((f) => f.name === name);
      if (field === undefined || field.readOnly || sameValue(field.value, value)) return undefined;
      const { recorded } = await executeEdit(ctx, fillEdit(source, field, value));
      // Only its box changed on the page the edit names; the store sees to its other pages.
      for (const { pageIndex, rect } of field.widgets ?? []) {
        if (pageIndex !== field.pageIndex) continue;
        getEngineService().noteClippedChange(source, pageIndex, rect);
      }
      return { edits: [recorded], label: 'fill', value: true };
    },
    () => fillEdits(source, name, value),
  );
  return done === true;
}

/** Whether the step from `before` to `after` filled fields and did nothing else. */
export function isFillStep(before: Workspace, after: Workspace): boolean {
  const had = new Set(before.engineEdits.map((edit) => edit.id));
  const more = after.engineEdits.filter((edit) => !had.has(edit.id));
  return (
    more.length > 0 &&
    after.engineEdits.length === before.engineEdits.length + more.length &&
    more.every((edit) => edit.kind === KIND)
  );
}
