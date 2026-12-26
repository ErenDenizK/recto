/** Arranging the pages, as the ruler knows it (`edit/tool.ts`): all of it comes with `load`. */
import { IconPages } from "../../design/icons";
import { m } from "../../i18n";
import type { Entry } from "../edit/tool";

export const pages: Entry | undefined = {
  label: () => m.pocket_pages_all(),
  Icon: IconPages,
  load: () => import("./index").then(({ arranging }) => arranging),
};
