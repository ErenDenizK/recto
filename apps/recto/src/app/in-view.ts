/**
 * Whether the work that waits is in view on the opening screen (DSN-150). Its sheet says that it
 * is not saved, opens it and lets it go, so a line says the same only while a sheet of it is out
 * of sight.
 */
import { type RefObject, useEffect, useRef } from 'react';

import type { HomeFile } from './home-files';

/** Scrolling past a sheet is not looking for it: what is out of view counts once it stays so. */
const RESTS_MS = 400;

/**
 * Tells `report` whether a waiting file of `files` is out of view in `root`, where a sheet has its
 * file's id as `attribute`. Nothing is told before the sheets were looked at, nor while `off`.
 */
export function useWaitingAway(
  root: RefObject<HTMLElement | null>,
  files: readonly HomeFile[],
  attribute: string,
  off: boolean,
  report: (away: boolean) => void,
): void {
  const told = useRef(report);
  useEffect(() => {
    told.current = report;
  });
  const ids = files.flatMap(({ id, waiting }) => (waiting === undefined ? [] : [id])).join('\n');
  useEffect(() => {
    if (off || ids === '') return;
    const wanted = new Set(ids.split('\n'));
    const sheets = [...(root.current?.querySelectorAll(`[${attribute}]`) ?? [])].filter((sheet) =>
      wanted.has(sheet.getAttribute(attribute) ?? ''),
    );
    const seen = new Set<Element>();
    let timer = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) seen.add(target);
          else seen.delete(target);
        }
        window.clearTimeout(timer);
        timer = window.setTimeout(() => told.current(seen.size < wanted.size), RESTS_MS);
      },
      { threshold: 0.5 },
    );
    for (const sheet of sheets) observer.observe(sheet);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [root, ids, attribute, off]);
}
