/** The text of a page that can be changed (`edit/targets.ts`), as the page is now. */
import { getEngineService } from '@pdf-editor/app-core/engine';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { pageTargets } from '../../edit/state';
import type { Target } from '../../edit/targets';

/** Undefined until the page has been read; read again whenever it changes, the last ones till then. */
export function useTargets(
  source: SourceId | undefined,
  index: number,
): readonly Target[] | undefined {
  const service = getEngineService();
  const revision = useSyncExternalStore(service.subscribeRevisions, () =>
    source === undefined ? 0 : service.pageRevision(source, index),
  );
  const [read, setRead] = useState<{
    readonly source: SourceId;
    readonly index: number;
    readonly targets: readonly Target[];
  }>();
  useEffect(() => {
    if (source === undefined) return;
    let live = true;
    void pageTargets(source, index).then((targets) => {
      if (live) setRead({ source, index, targets });
    });
    return () => {
      live = false;
    };
  }, [source, index, revision]);
  return read?.source === source && read?.index === index ? read.targets : undefined;
}
