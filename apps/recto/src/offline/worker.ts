/**
 * The new app's service worker, served as `<base>sw.js` (PF-40); what it does is in `kept.ts`. It
 * has the scope of its own folder. The old app's worker is served from the folder above and so
 * covers this one too, but the browser gives a page to the worker with the longest scope: from
 * here on this one, and the old app's own pages stay with theirs. Served where the old app was,
 * it takes that worker's place (PF-43).
 */
import {
  answer,
  type Build,
  cacheName,
  dropMoved,
  dropOthers,
  isOurs,
  keepBuild,
  keepToo,
  tryRoom,
} from './kept';

/** The hashed files of the build, written into the script as it is built (vite.config.ts). */
declare const __BUILD_FILES__: readonly string[];

/** The parts of a service worker used here: TypeScript has them apart from the page's types. */
interface Lasting extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface Fetching extends Lasting {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}
interface Messaging extends Lasting {
  readonly data: unknown;
}
interface Worker {
  readonly registration: {
    readonly scope: string;
    readonly installing: unknown;
    readonly waiting: unknown;
    readonly active: unknown;
  };
  readonly clients: {
    claim(): Promise<void>;
    matchAll(options: { includeUncontrolled: boolean }): Promise<readonly { url: string }[]>;
  };
  readonly navigator: {
    readonly connection?: { readonly saveData?: boolean };
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', heard: (event: Lasting) => void): void;
  addEventListener(type: 'fetch', heard: (event: Fetching) => void): void;
  addEventListener(type: 'message', heard: (event: Messaging) => void): void;
}

const worker = globalThis as unknown as Worker;
const { registration } = worker;
const { scope } = registration;
const build: Build = {
  scope,
  stamp: `${__APP_COMMIT__} ${__BUILD_DATE__}`,
  files: __BUILD_FILES__,
};
const cache = () => caches.open(cacheName(scope));

/** Whether the worker here before keeps no build of ours: the old app's, which must not stay. */
async function replacesOther(): Promise<boolean> {
  if (registration.active === null) return false;
  const kept = await cache()
    .then((own) => own.match(scope))
    .catch(() => undefined);
  return kept === undefined;
}

worker.addEventListener('install', (event) => {
  const keep = async () => {
    // This one gives up, and a worker that is here already goes on with the build it has.
    if (worker.navigator.connection?.saveData === true) throw new Error('Data is being saved');
    const own = await cache();
    await tryRoom(own, scope);
    await keepBuild(own, build);
  };
  event.waitUntil(
    keep().catch(async (error: unknown) => {
      // In the old app's place it goes on with nothing kept, and answers from the network (PF-43).
      if (!(await replacesOther())) throw error;
    }),
  );
});

// It waits for the tabs of the build before, and no one is asked to reload: the page is always the
// newest, and what it needs is kept under names of its own.
worker.addEventListener('activate', (event) => {
  event.waitUntil(
    // The old app's build, where it was served here: its pages are answered by this worker now.
    caches
      .delete(`workbox-precache-v2-${scope}`)
      .catch(() => false)
      .then(cache)
      .then((own) =>
        dropOthers(own, build, () => Boolean(registration.installing ?? registration.waiting)),
      )
      .finally(() => worker.clients.claim()),
  );
});

worker.addEventListener('message', (event) => {
  // The old app's own Reload button, pressed in its page (PF-43). No page of ours sends this.
  if ((event.data as { readonly type?: unknown } | null)?.type === 'SKIP_WAITING') {
    event.waitUntil(worker.skipWaiting());
    return;
  }
  const urls = Array.isArray(event.data) ? event.data.filter((one) => typeof one === 'string') : [];
  event.waitUntil(cache().then((own) => keepToo(own, scope, urls)));
  // The page sends them at each start: often enough.
  if (__STORAGE_PREFIX__ === 'recto2:') {
    event.waitUntil(
      worker.clients.matchAll({ includeUncontrolled: true }).then((open) =>
        dropMoved(
          scope,
          open.map(({ url }) => url),
        ),
      ),
    );
  }
});

worker.addEventListener('fetch', (event) => {
  const { request } = event;
  if (!isOurs(request, scope)) return;
  event.respondWith(
    cache().then(
      (own) => answer(own, scope, request, (work) => event.waitUntil(work)),
      // No room for a cache, or none allowed: as without a worker.
      () => fetch(request),
    ),
  );
});
