// Starts the engine in an idle moment of the first screen, where that is cheap (PF-24).
/**
 * Starts the engine in an idle moment of the first screen (PF-24, perf audit R33 item 1), so
 * the first open finds its worker running: the wasm fetched and compiled and the worker
 * instantiated were 340 ms of the sample's first page, paid after the open began. The app
 * calls it from a chunk outside the first paint's closure (V1-P1), and says what its first
 * screen is (`PrewarmOptions`).
 *
 * Only where it is cheap, and never ahead of the first paint. Not on the phone's compact
 * edition (its caller decides), not with `deviceMemory` under 4 GB (a worker with its wasm
 * heap is 100 to 200 MB), not under `saveData` or on a slow connection (the wasm is 4.6 MB
 * raw), not in a hidden tab.
 */

import { getEngineService } from './engine-service';

interface NetworkInformation {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
}

/** The browser's hints that the engine should wait for a real open. */
export function prewarmAllowed(
  nav: Navigator & { deviceMemory?: number; connection?: NetworkInformation } = navigator,
): boolean {
  if (nav.deviceMemory !== undefined && nav.deviceMemory < 4) return false;
  const link = nav.connection;
  if (link?.saveData === true) return false;
  return link?.effectiveType === undefined || !/^(slow-2g|2g|3g)$/.test(link.effectiveType);
}

/** What the app tells the pre-warm about its first screen. */
export interface PrewarmOptions {
  /** A document is about to open (the address asks for one): start at the next idle moment. */
  readonly openComing?: boolean;
  /**
   * The `performance` mark the first screen records once it has painted (the old app's desk:
   * `desk:painted`, DSN-87): the pre-warm waits for it after the first contentful paint, so
   * nothing starts ahead of it. Without one the first contentful paint decides.
   */
  readonly paintedMark?: string;
}

/** Whether a performance entry of `type` and `name` exists, or one arrives (`PerformanceObserver`). */
function whenEntry(type: 'paint' | 'mark', name: string, run: () => void): void {
  if (performance.getEntriesByName(name).length > 0) {
    run();
    return;
  }
  try {
    const observer = new PerformanceObserver((list) => {
      if (list.getEntriesByName(name).length === 0) return;
      observer.disconnect();
      run();
    });
    observer.observe({ type, buffered: true });
  } catch {
    // No such timing here: the caller's timer decides.
  }
}

/**
 * Calls `run` once the first content has painted and the first screen has (its mark is the
 * paint budget, so nothing starts ahead of it); after 3 s anyway where nothing tells.
 */
function afterFirstPaint(run: () => void, paintedMark: string | undefined): void {
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    run();
  };
  setTimeout(go, 3_000);
  whenEntry('paint', 'first-contentful-paint', () => {
    // Wait for the first screen's own paint; the timeout covers a start that opens a document
    // instead.
    if (paintedMark === undefined) go();
    else whenEntry('mark', paintedMark, go);
  });
}

/**
 * Schedules the pre-warm for an idle moment: right away when a document is about to open
 * (the engine then starts beside the editor's own scripts), else once the first screen has
 * painted, so it never competes with the first paint.
 */
export function scheduleEnginePrewarm(options: PrewarmOptions = {}): void {
  if (!prewarmAllowed()) return;
  const run = () => {
    if (document.visibilityState === 'hidden') return;
    getEngineService().prewarm();
  };
  const idle = () => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1_500 });
    else setTimeout(run, 500);
  };
  if (options.openComing === true) idle();
  else afterFirstPaint(idle, options.paintedMark);
}

let ahead: Promise<void> | undefined;

/**
 * Brings the engine's files (`urls`) into the browser's own cache, one after another and behind
 * anything else the page asks for, and starts nothing: for a phone, where the worker would cost
 * memory (PF-37) but the download is most of what a first open waits for (DSN-149). Asked once per
 * page; not where the person saves data or the page is hidden. A failure is no matter: the first
 * open asks again. The caller says when its first screen has settled.
 */
export function downloadEngineAhead(
  urls: readonly string[],
  nav: Navigator & { connection?: NetworkInformation } = navigator,
): Promise<void> {
  if (nav.connection?.saveData === true || document.visibilityState === 'hidden') {
    return Promise.resolve();
  }
  ahead ??= (async () => {
    for (const url of urls) {
      const response = await fetch(url, { priority: 'low' });
      // Read to its end, or the browser keeps nothing; no chunk is held.
      await response.body?.pipeTo(new WritableStream());
    }
  })().catch(() => {
    ahead = undefined;
  });
  return ahead;
}
