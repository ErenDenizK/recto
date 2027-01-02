/**
 * Writes `licenses.txt` into a build of the new app (PRC-49): the full licence of everything that
 * is in it. The list is the bundle's own, not a hand-kept one: every module and every font and wasm
 * file of the page and of its workers leads to the package or the folder it came from. The build
 * fails when one of them has no licence text, or when NOTICE does not name it.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const repo = fileURLToPath(new URL('..', import.meta.url));
const app = join(repo, 'apps/recto');
/** Texts that packages leave out, by `<name>@<version>`; its README says where each is from. */
const kept = join(app, 'licenses');

interface Part {
  readonly title: string;
  /** How NOTICE names it. */
  readonly name: string;
  /** The files that hold its licence. */
  readonly files: readonly string[];
}

const read = (path: string) => readFileSync(path, 'utf8');

/** The package in `folder`, with its own licence files and those kept here for it. */
function packagePart(folder: string): Part {
  const { name, version, license } = JSON.parse(read(join(folder, 'package.json'))) as {
    name: string;
    version: string;
    license?: string;
  };
  const own = readdirSync(folder)
    .filter((file) => /^(licen[cs]e|copying|notice)/i.test(file))
    .map((file) => join(folder, file));
  const ours = join(kept, `${name}@${version}`);
  const beside = existsSync(dirname(ours)) ? readdirSync(dirname(ours)) : [];
  if (!existsSync(ours) && beside.some((other) => other.startsWith(`${basename(name)}@`)))
    throw new Error(`licenses: ${name} is now ${version}: see to its folder in ${kept}`);
  const more = existsSync(ours) ? readdirSync(ours).map((file) => join(ours, file)) : [];
  const files = [...own, ...more.sort()];
  if (files.length === 0) throw new Error(`licenses: ${name}@${version} has no licence text`);
  return { title: `${name} ${version} (${license ?? 'see below'})`, name, files };
}

/** qpdf, compiled by us (`packages/engine/qpdf`): its licences and those of what is in it. */
const QPDF = 'qpdf@12.4.2';
function qpdfPart(dist: string): Part {
  const [name = '', version = ''] = QPDF.split('@');
  if (!read(join(dist, 'BUILD-INFO.txt')).startsWith(`qpdf v${version},`))
    throw new Error(`licenses: ${dist} is no longer ${version}: see to its folder in ${kept}`);
  const files = readdirSync(join(kept, QPDF)).sort();
  // Its own two first.
  const own = files.filter((file) => /^(license|notice)/i.test(file));
  return {
    title: `${name} ${version} (Apache-2.0)`,
    name,
    files: [...own, ...files.filter((file) => !own.includes(file))].map((file) =>
      join(kept, QPDF, file),
    ),
  };
}

/** What the module or file at `id` belongs to besides Recto, if anything. */
function partOf(id: string): Part | undefined {
  // The bundler's own helpers have no file.
  const vite = realpathSync(join(repo, 'node_modules/vite'));
  if (/^(\0vite\/|__vite-)/.test(id)) return packagePart(vite);
  if (id.startsWith('\0rolldown/')) return packagePart(join(vite, '../rolldown'));

  const path = resolve(app, id.replace(/^\0|\?.*$/g, ''));
  const folder = /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(path)?.[0];
  if (folder !== undefined) return packagePart(folder);
  if (!existsSync(path)) throw new Error(`licenses: cannot tell where ${id} comes from`);
  // Paraglide's runtime is written among our files by its compiler.
  if (path.includes('/src/i18n/paraglide/'))
    return packagePart(join(app, 'node_modules/@inlang/paraglide-js'));
  if (dirname(path) === join(repo, 'packages/engine/qpdf/dist')) return qpdfPart(dirname(path));
  if (/\.(woff2?|ttf|otf|wasm)$/.test(path)) {
    const text = join(dirname(path), 'OFL.txt');
    if (!existsSync(text)) throw new Error(`licenses: ${id} has no OFL.txt beside it`);
    // "FunnelDisplay-latin.woff2" is one of the files of "FunnelDisplay".
    const name = basename(path)
      .replace(/-.*/, '')
      .replace(/(?<!Jet)(?<=[a-z])(?=[A-Z])/g, ' ');
    return { title: `${name} (OFL-1.1)`, name, files: [text] };
  }
  const notice = join(dirname(path), 'NOTICE.md');
  if (existsSync(notice)) {
    const name = relative(app, dirname(path));
    return { title: `Work of others in ${name}`, name, files: [notice] };
  }
  return undefined;
}

/** The recogniser's core and its languages, which `ocrAssetsPlugin` puts beside the bundle. */
function recognizerParts(): Part[] {
  const from = createRequire(join(repo, 'packages/engine/package.json'));
  const core = dirname(from.resolve('tesseract.js-core/package.json'));
  const title = 'tessdata_fast language packs and the glyphless font (Apache-2.0)';
  return [packagePart(core), { title, name: 'tessdata_fast', files: [join(core, 'LICENSE')] }];
}

/** The text itself. Vite's file goes on with what only its own package holds. */
const textOf = (file: string) =>
  read(file).split('\n# Licenses of bundled dependencies')[0]?.replace(/\r\n?/g, '\n').trim() ?? '';

/** `gather` goes into the workers' build and the page's, `write` into the page's only. */
export function licenses(title: string): { gather: () => Plugin; write: () => Plugin } {
  const parts = new Map<string, Part>();
  // The recogniser is served beside the bundle (PF-55), so no module leads to it.
  for (const part of recognizerParts()) parts.set(part.title, part);
  const add = (id: string) => {
    const part = partOf(id);
    if (part !== undefined) parts.set(part.title, part);
  };
  const gather = (): Plugin => ({
    name: 'recto-licenses-gather',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        const from =
          file.type === 'chunk'
            ? file.moduleIds
            : file.originalFileNames.filter((name) => /\.(woff2?|ttf|otf|wasm)$/.test(name));
        from.forEach(add);
      }
    },
  });
  const write = (): Plugin => ({
    name: 'recto-licenses-write',
    apply: 'build',
    generateBundle: {
      // Once the page's own files are gathered; its workers were built before them.
      order: 'post',
      handler() {
        const list = [...parts.values()].sort((a, b) => a.title.localeCompare(b.title, 'en'));
        const [shipped = ''] = read(join(repo, 'NOTICE')).split('\nOnly in the old app\n');
        const missing = list.filter(({ name }) => {
          // As a word of its own: "react-dom" does not name "react".
          const word = `(?<![\\w@/-])${name.replace(/[.+]/g, '\\$&')}(?![\\w/-])`;
          return !new RegExp(word).test(shipped);
        });
        if (missing.length > 0) {
          const names = missing.map((part) => part.name).join(', ');
          throw new Error(`licenses: NOTICE does not name what the new app ships: ${names}`);
        }
        const rule = '='.repeat(80);
        const source = [
          `${title}\n\n${textOf(join(repo, 'LICENSE'))}`,
          `This build also holds the work of others, each under its own licence:\n\n${list
            .map((part) => `- ${part.title}`)
            .join('\n')}`,
          ...list.map(
            (part) =>
              `${part.title}\n\n${part.files
                .map((file) => `[${basename(file)}]\n\n${textOf(file)}`)
                .join('\n\n')}`,
          ),
        ].join(`\n\n${rule}\n`);
        this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: `${source}\n` });
      },
    },
  });
  return { gather, write };
}
