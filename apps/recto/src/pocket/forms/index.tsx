/** Filling a form on the phone (DSN-177), loaded with the first document that has fields. */
import { stopKey } from "../../forms/place";
import { m } from "../../i18n";
import { setPageOverlay } from "../../reader/overlay";
import type { Form } from "../bar/Bar";
import { failedForm } from "../edit/failed";
import { OFF, type Resident, type ToolState } from "../edit/tool";
import { ChoiceForm } from "./ChoiceForm";
import { FieldForm } from "./FieldForm";
import { Fields } from "./Fields";
import { type FillState, Filling } from "./filling";

function formOf(own: Filling, { open, failed }: FillState): Form | undefined {
  if (open === undefined) return undefined;
  if (failed) {
    const read = () => own.show(() => own.again());
    return { ...failedForm(m.field_failed(), read), name: "field-failed" };
  }
  const { stop, typed } = open;
  const label = stop.field.tooltip ?? stop.field.name;
  return typed
    ? { name: "field", label, wide: true, content: <FieldForm own={own} stop={stop} /> }
    : {
        name: "field-choice",
        label,
        tray: true,
        wide: true,
        live: true,
        content: <ChoiceForm key={stopKey(stop)} own={own} stop={stop} />,
      };
}

export function filler(): Resident {
  const own = new Filling();
  let last: FillState | undefined;
  let state: ToolState = OFF;
  let lift: (() => void) | undefined;
  return {
    subscribe: own.subscribe,
    getState: () => {
      const now = own.getState();
      if (now !== last) {
        const { open, failed, writing } = now;
        // The bar's form is made anew only for what it shows.
        const form =
          last !== undefined && open === last.open && failed === last.failed
            ? state.form
            : formOf(own, now);
        last = now;
        state = {
          ...OFF,
          form,
          depth: open === undefined ? 0 : failed ? 2 : 1,
          writing: writing > 0,
        };
      }
      return state;
    },
    see: (view) => own.sight.see(view),
    // It has no button.
    start: () => undefined,
    back: () => {
      if (own.getState().failed) own.again();
      else own.close();
    },
    leave: () => own.leave(),
    tap: () => {
      if (own.getState().open === undefined) return false;
      own.close();
      return true;
    },
    follow: (document, allowed) => {
      own.follow(document, allowed);
      if (document === undefined) {
        lift?.();
        lift = undefined;
      } else lift ??= setPageOverlay((page) => <Fields own={own} page={page} />);
    },
  };
}
