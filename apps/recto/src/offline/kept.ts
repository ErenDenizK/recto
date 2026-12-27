/**
 * What the service worker keeps of a build, and what it answers with (PF-40). One cache for the
 * address the app is served from, over all its builds:
 *
 * - **A hashed file** (`assets/`) never changes, so what is kept is the answer, and a release
 *   brings only the files it changed. An old build's files stay until the worker that came with
 *   the next one takes over, which the browser lets it do once no tab of the old one is left.
 * - **The page** is asked of the network first, so a start is never stuck on an old build. It is
 *   kept last, once every file it needs is: the kept page always works by itself.
 * - **The samples and the licences** (DSN-167) have names that stay the same: the network first, and
 *   the kept one without it. The licences are opened as a page of their own.
 *
 * - **The recogniser** (PF-55) is kept as the samples are, once text was first recognised; the
 *   words it knows are kept by the page itself, which checks them (`OcrPackStore`).
 *
 * Only the app's own files are kept, never anything of the person's: "Forget everything" leaves
 * them, or the page it loads again would not be there without a connection.
 *
 * Nothing here is imported by the page, and nothing of the page's is imported here: the worker is
 * one script (vite.config.ts).
 */

/** One build, as the worker that came with it knows it. */
export interface Build {
  /** Where the app is served, with its slash. */
  readonly scope: string;
  /** What its page carries in `data-build`. */
  readonly stamp: string;
  /** Its hashed files, from `scope`. */
  readonly files: readonly string[];
}

/** Without an answer for this long, a page or a sample that is kept is shown instead. */
export const PATIENCE_MS = 2000;

/** The app's prefix (`STORAGE_PREFIX`) and the address, as the old app is on the same origin. */
export const cacheName = (scope: string): string =>
  `${__STORAGE_PREFIX__}app:${new URL(scope).pathname}`;

const isHashed = (url: string, scope: string) => url.startsWith(`${scope}assets/`);
const isPage = (url: string, scope: string) => url === scope || url === `${scope}index.html`;
const isLicences = (url: string, scope: string) => url.split(/[?#]/)[0] === `${scope}licenses.txt`;

/** Whether `response` is the file asked for: some servers answer a missing one with a page. */
const isFile = (response: Response) =>
  response.ok && !(response.headers.get('Content-Type') ?? '').includes('text/html');

async function bring(cache: Cache, url: string): Promise<void> {
  const response = await fetch(url, { priority: 'low' });
  if (!isFile(response)) throw new Error(`${url}: HTTP ${response.status}`);
  await cache.put(url, response);
}

/** The room there must be, in MB: a build is 14, and what is over is left to the person's work. */
const ROOM_MB = 64;

/**
 * Fails where the device has less than `ROOM_MB` left. It is found by writing that much and taking
 * it away again (0.2 s): Chromium's `storage.estimate()` says 10 GB, however little there is.
 */
export async function tryRoom(cache: Cache, scope: string): Promise<void> {
  let left = ROOM_MB;
  const body = new ReadableStream({
    pull(stream) {
      if (left-- > 0) stream.enqueue(new Uint8Array(1_000_000));
      else stream.close();
    },
  });
  try {
    await cache.put(`${scope}room`, new Response(body));
  } finally {
    await cache.delete(`${scope}room`);
  }
}

/**
 * Keeps a whole build: one file after another, behind whatever else is asked for. One that fails
 * takes away what it brought, so that a full device has its room back for the person's own work.
 */
export async function keepBuild(cache: Cache, { scope, stamp, files }: Build): Promise<void> {
  const urls = async () => (await cache.keys()).map((request) => request.url);
  const kept = await urls();
  const brought = new Set<string>();
  const fill = async () => {
    const here = new Set(await urls());
    for (const url of files.map((file) => scope + file).filter((one) => !here.has(one))) {
      brought.add(url);
      await bring(cache, url);
    }
  };
  try {
    await fill();
    // The samples kept before may be others in this build.
    for (const url of kept.filter((one) => !isHashed(one, scope) && !isPage(one, scope))) {
      const now = await fetch(url, { cache: 'no-cache', priority: 'low' });
      if (isFile(now)) await cache.put(url, now);
      else await cache.delete(url);
    }
    const page = await fetch(scope, { cache: 'no-cache' });
    if (!page.ok || !(await page.clone().text()).includes(`data-build="${stamp}"`)) {
      throw new Error(`The page at ${scope} is not of the build ${stamp}`);
    }
    // Looked at again: the worker of a build before may have let go of some of them meanwhile.
    await fill();
    await cache.put(scope, page);
  } catch (error) {
    for (const url of brought) await cache.delete(url).catch(() => false);
    throw error;
  }
}

/**
 * Lets go of the files of the builds before: no tab is left that could ask for them. Not once
 * `nextComes`: a newer build is being kept, whose files this one does not know; its own worker
 * lets go of the rest.
 */
export async function dropOthers(
  cache: Cache,
  { scope, files }: Build,
  nextComes: () => boolean,
): Promise<void> {
  const own = new Set(files.map((file) => scope + file));
  for (const { url } of await cache.keys()) {
    if (nextComes()) return;
    if (isHashed(url, scope) && !own.has(url)) await cache.delete(url);
  }
}

/**
 * Lets go of what `next/` kept while it had the storage the released app has now (PRC-50): once its
 * page has gone (`moved.ts`), and no tab (`open`) is there that may still ask for the files.
 */
export async function dropMoved(scope: string, open: readonly string[]): Promise<void> {
  const next = `${scope}next/`;
  const name = `recto2:app:${new URL(next).pathname}`;
  if (open.some((url) => url.startsWith(next)) || !(await caches.has(name))) return;
  if ((await caches.match(next, { cacheName: name })) === undefined) await caches.delete(name);
}

/** Keeps the files the page names that no build lists (`register.ts`). */
export async function keepToo(cache: Cache, scope: string, urls: readonly string[]): Promise<void> {
  for (const url of urls) {
    if (url.startsWith(scope) && (await cache.match(url)) === undefined) await bring(cache, url);
  }
}

/** What is asked for, as far as the answer turns on it. */
type Asked = Pick<Request, 'url' | 'method' | 'mode'>;

/** Whether the worker answers `asked`: the app's own files, its page and its licences. */
export function isOurs({ url, method, mode }: Asked, scope: string): boolean {
  if (method !== 'GET' || !url.startsWith(scope)) return false;
  const [path = ''] = url.split(/[?#]/);
  if (isLicences(url, scope)) return true;
  return mode === 'navigate'
    ? isPage(path, scope)
    : /^(assets|sample|ocr\/tesseract-[^/]+)\//.test(path.slice(scope.length));
}

/** The answer to `request`, which `isOurs`. `after`: what goes on once it is given. */
export async function answer(
  cache: Cache,
  scope: string,
  request: Request,
  after: (work: Promise<unknown>) => void,
  patience = PATIENCE_MS,
): Promise<Response> {
  const page = request.mode === 'navigate' && !isLicences(request.url, scope);
  const key = page ? scope : request.url;
  // A cache that cannot be read is as one without the file.
  const kept = await cache.match(key, { ignoreVary: true }).catch(() => undefined);
  if (kept !== undefined && isHashed(key, scope)) return kept;
  const asked = (
    page
      ? // Past the browser's own copy, which may be of the build before for some minutes.
        fetch(request.url, { cache: 'no-cache', redirect: 'manual' })
      : fetch(request)
  ).then((response) => {
    // The page and the hashed files are kept with their build only (`keepBuild`): what is seen of
    // a build that is not, as where the person came to save data, would never be let go of.
    if (!page && !isHashed(key, scope) && isFile(response))
      after(cache.put(key, response.clone()).catch(() => undefined));
    return response;
  });
  if (kept === undefined) return asked;
  return Promise.race([
    asked.then(
      (response) => (response.status >= 500 ? kept : response),
      () => kept,
    ),
    new Promise<Response>((resolve) => setTimeout(() => resolve(kept), patience)),
  ]);
}
