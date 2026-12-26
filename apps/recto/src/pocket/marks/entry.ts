/** Draw and highlight, as the tray knows them (`edit/tool.ts`). */
import { IconHighlighter, IconPen } from "../../design/icons";
import { m } from "../../i18n";
import type { Entry } from "../edit/tool";

export const draw: Entry | undefined = {
  label: () => m.pocket_draw(),
  Icon: IconPen,
  load: () => import("./index").then((marks) => marks.draw),
};
export const highlight: Entry | undefined = {
  label: () => m.pocket_highlight(),
  Icon: IconHighlighter,
  load: () => import("./index").then((marks) => marks.highlight),
};
