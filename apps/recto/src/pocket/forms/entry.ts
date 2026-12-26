/** Filling a form, as the shell knows it (`edit/tool.ts`): it has no button, so its name and its
 * icon are only what the contract asks. */
import { m } from "../../i18n";
import type { Entry, Resident } from "../edit/tool";
import { IconEditText } from "../icons";

export const forms: Entry<Resident> | undefined = {
  label: m.pocket_form_other,
  Icon: IconEditText,
  load: () => import("./index").then(({ filler }) => filler()),
};
