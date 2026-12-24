/**
 * Says once for each file shown that some of its letters are not drawn (PF-45): its fonts are not
 * in the file, and the app has none for that writing. It waits while another line stands.
 */
import { missingLettersStore } from '@pdf-editor/app-core/engine';
import { type DocumentId, documentSources, workspaceStore } from '@pdf-editor/app-core/workspace';
import { useEffect, useRef } from 'react';

import { useStore } from '../reader/use-store';

/** What the desk's line and the phone's bar both say. */
export interface LettersNotice {
  readonly kind: 'letters';
  readonly name: string;
}

/** `shown` is the document on screen, `free` whether nothing else is being said. */
export function useMissingLetters(
  shown: DocumentId | undefined,
  free: boolean,
  say: (notice: LettersNotice) => void,
): void {
  const said = useRef(new Set<DocumentId>());
  const missing = useStore(missingLettersStore, (state) => state.sources);
  const doc = useStore(workspaceStore, ({ workspace }) =>
    shown === undefined ? undefined : workspace.documents[shown],
  );
  useEffect(() => {
    if (!free || doc === undefined || said.current.has(doc.id)) return;
    if (!documentSources(doc).some((source) => missing.has(source))) return;
    said.current.add(doc.id);
    say({ kind: 'letters', name: doc.title });
  }, [doc, free, missing, say]);
}
