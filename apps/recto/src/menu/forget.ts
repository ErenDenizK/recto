/**
 * "Forget everything" (DSN-110): after the person confirmed, every piece of their data the app
 * keeps on this device goes, and the page reloads as on first launch.
 *
 * The open documents close first, so the session's next write keeps nothing and its forget runs
 * last in its queue (`forgetEverything` leaves open documents open; here they go, because the
 * page reloads). The stores the app does not hold yet (signatures, the pen's settings) are made
 * here only to be cleared. The app's own keys go with them: the rail's dock (`forgetDock`), the
 * language and the appearance (`forgetPreferences`), the pen's and the highlighter's ink and
 * width (`forgetMarkChoice`). The tab's id in `sessionStorage` stays, as
 * the core keeps it: it names this tab's lock and holds nothing of the person's.
 */
import { forgetEverything, type ForgetReport } from '@pdf-editor/app-core/forget';
import {
  createEraserStore,
  createInputPolicyStore,
  createPenStore,
  createRecentsStore,
} from '@pdf-editor/app-core/ink';
import type { Session } from '@pdf-editor/app-core/session';
import { createSavedSignatures } from '@pdf-editor/app-core/signatures';
import { workspaceStore } from '@pdf-editor/app-core/workspace';

import { forgetDock } from '../design/dock';
import { forgetMarkChoice } from '../mark/choice';
import { forgetPreferences } from './preferences';

/** Closes every document and removes everything kept on this device; resolves to each store's outcome. */
export async function forgetAll(session: Session): Promise<ForgetReport> {
  for (const id of [...workspaceStore.getState().workspace.documentOrder]) {
    workspaceStore.getState().closeDocument(id);
  }
  await session.flush();
  const report = await forgetEverything({
    session,
    signatures: createSavedSignatures(),
    pen: createPenStore(),
    inkRecents: createRecentsStore(),
    eraser: createEraserStore(),
    inputPolicy: createInputPolicyStore(),
  });
  forgetDock();
  forgetPreferences();
  forgetMarkChoice();
  return report;
}
