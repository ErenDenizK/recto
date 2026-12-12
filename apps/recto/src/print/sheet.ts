/**
 * The print document's page boxes (PF-32): each printed page takes its own size and orientation
 * from a named `@page` rule of its size, and the paper has no margin of ours, so a page fills
 * its sheet as in the file. A browser without named pages prints them all on the paper the
 * dialog chose.
 */
import type { Size } from '@pdf-editor/app-core/workspace';

/** Points, to two places: what the rules and the images are sized in. */
const pt = (n: number) => `${Math.round(n * 100) / 100}pt`;

/** The `@page` name of a page size. */
export function pageName(size: Size): string {
  return `recto-${Math.round(size.width * 100)}x${Math.round(size.height * 100)}`;
}

/** The print document's `@page` rules: no margin, and one named size per size the pages use. */
export function pageRules(sizes: readonly Size[]): string {
  const named = new Map(sizes.map((size) => [pageName(size), size]));
  return [
    '@page { margin: 0 }',
    ...[...named].map(
      ([name, size]) => `@page ${name} { size: ${pt(size.width)} ${pt(size.height)}; margin: 0 }`,
    ),
  ].join('\n');
}

/** How one page's image sits in the print document: on its named page, at its size. */
export function pageStyle(size: Size): { page: string; width: string; height: string } {
  return { page: pageName(size), width: pt(size.width), height: pt(size.height) };
}
