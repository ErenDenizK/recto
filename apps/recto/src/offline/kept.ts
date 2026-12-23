/**
 * What the service worker keeps of a build, and what it answers with (PF-40). One cache for each
 * address the app is served from (`/recto/next/`, `/recto/preview/`), over all its builds:
 *
 * - **A hashed file** (`assets/`) never changes, so what is kept is the answer, and a release
 *   brings only the files it changed. An old build's files stay until the worker that came with
 *   the next one takes over, which the browser lets it do once no tab of the old one is left.
 * - **The page** is asked of the network first, so a start is never stuck on an old build. It is
 *   kept last, once every file it needs is: the kept page always works by itself.
 * - **The samples** have names that stay the same: the network first, and the kept one without it.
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
export const cacheName = (scope: string): string => `recto2:app:${new URL(scope).pathname}`;

const isHashed = (url: string, scope: string) => url.startsWith(`${scope}assets/`);
const isPage = (url: string, scope: string) => url === scope || url === `${scope}index.html`;

/** Whether `response` is the file asked for: some servers answer a missing one with a page. */
const isFile = (response: Response) =>
  response.ok && !(response.headers.get('Content-Type') ?? '').includes('text/html');

async function bring(cache: Cache, url: string): Promise<void> {
  const response = await fetch(url, { priority: 'low' });
  if (!isFile(response)) throw new Error(`${url}: HTTP ${response.status}`);
  await cache.put(url, response);
}

/**
 * Keeps a whole build: one file after another, behind whatever else is asked for. One that is
 * broken off keeps what it has, and the next goes on from there.
 */
export async function keepBuild(cache: Cache, { scope, stamp, files }: Build): Promise<void> {
  const kept = (await cache.keys()).map((request) => request.url);
  for (const file of files) {
    if (!kept.includes(scope + file)) await bring(cache, scope + file);
  }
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
  await cache.put(scope, page);
}

/** Lets go of the files of the builds before: no tab is left that could ask for them. */
export async function dropOthers(cache: Cache, { scope, files }: Build): Promise<void> {
  const own = new Set(files.map((file) => scope + file));
  for (const { url } of await cache.keys()) {
    if (isHashed(url, scope) && !own.has(url)) await cache.delete(url);
  }
}

/** Keeps the files the page names that no build lists: the samples in the person's language. */
export async function keepToo(cache: Cache, scope: string, urls: readonly string[]): Promise<void> {
  for (const url of urls) {
    if (url.startsWith(scope) && (await cache.match(url)) === undefined) await bring(cache, url);
  }
}

/** What is asked for, as far as the answer turns on it. */
type Asked = Pick<Request, 'url' | 'method' | 'mode'>;

/** Whether the worker answers `asked`: the app's own files, and its page. */
export function isOurs({ url, method, mode }: Asked, scope: string): boolean {
  if (method !== 'GET' || !url.startsWith(scope)) return false;
  const [path = ''] = url.split(/[?#]/);
  return mode === 'navigate'
    ? isPage(path, scope)
    : /^(assets|sample)\//.test(path.slice(scope.length));
}

/** The answer to `request`, which `isOurs`. `after`: what goes on once it is given. */
export async function answer(
  cache: Cache,
  scope: string,
  request: Request,
  after: (work: Promise<unknown>) => void,
  patience = PATIENCE_MS,
): Promise<Response> {
  const page = request.mode === 'navigate';
  const key = page ? scope : request.url;
  const kept = await cache.match(key, { ignoreVary: true });
  if (kept !== undefined && isHashed(key, scope)) return kept;
  const asked = (
    page
      ? // Past the browser's own copy, which may be of the build before for some minutes.
        fetch(request.url, { cache: 'no-cache', redirect: 'manual' })
      : fetch(request)
  ).then((response) => {
    // The page is kept with its build only (`keepBuild`).
    if (!page && isFile(response)) after(cache.put(key, response.clone()).catch(() => undefined));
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
