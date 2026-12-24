/**
 * What edit text can point at on a page (DSN-109): each detected paragraph that takes the
 * paragraph editor, as one target over its box, and each line outside such a paragraph, as one
 * target over its line box (a line that cannot be edited still is one, and says why). A
 * paragraph's own lines are not targets of their own: a page printed one glyph per run would
 * otherwise be a target per glyph.
 */
import { blockerOfRun, runKey, type TextRefusal } from '@pdf-editor/app-core/text-edit';
import type { LocatedRun, ParagraphBlock } from '@pdf-editor/engine';

export type Target =
  | { readonly kind: 'paragraph'; readonly key: string; readonly block: ParagraphBlock }
  | {
      readonly kind: 'line';
      readonly key: string;
      readonly run: LocatedRun;
      /** Set when the line cannot be edited at all. */
      readonly refusal?: TextRefusal;
    };

type Rect = ParagraphBlock['box'];

/** The place of a block in its page's list, as a target's key. */
export const paragraphKey = (block: ParagraphBlock): string => `p${block.ref.index}`;
export const lineKey = (run: LocatedRun): string => `r${runKey(run)}`;

/** Where a target is on its page, user space. */
export function boxOf(target: Target): Rect {
  return target.kind === 'paragraph' ? target.block.box : target.run.lineBox;
}

/** A run's line box centre lies in `box` (1 pt of slop). */
function inside(box: Rect, run: LocatedRun): boolean {
  const x = run.lineBox.x + run.lineBox.width / 2;
  const y = run.lineBox.y + run.lineBox.height / 2;
  return (
    x >= box.x - 1 && x <= box.x + box.width + 1 && y >= box.y - 1 && y <= box.y + box.height + 1
  );
}

export function targetsOf(
  blocks: readonly ParagraphBlock[],
  runs: readonly LocatedRun[],
): Target[] {
  const open = blocks.filter((block) => block.refusal === undefined);
  const out: Target[] = open.map((block) => ({
    kind: 'paragraph',
    key: paragraphKey(block),
    block,
  }));
  for (const run of runs) {
    if (run.text.trim() === '' || open.some((block) => inside(block.box, run))) continue;
    const refusal = blockerOfRun(run);
    out.push({
      kind: 'line',
      key: lineKey(run),
      run,
      ...(refusal === undefined ? {} : { refusal }),
    });
  }
  return out;
}

/**
 * The one reason every target of a page is refused for (a page whose rewrite would lose a text
 * clip, PF-29, or whose text is all of one kind the editor cannot take), or none. Such a page
 * offers nothing to point at: it says why once, while it is in view.
 */
export function pageRefusal(targets: readonly Target[]): TextRefusal | undefined {
  const first = targets[0];
  if (first?.kind !== 'line' || first.refusal === undefined) return undefined;
  const one = targets.every((t) => t.kind === 'line' && t.refusal === first.refusal);
  return one ? first.refusal : undefined;
}

/** The target a key goes to from `target` along the page's blocks, or none (TXT-30). */
export function besides(targets: readonly Target[], target: Target, key: string): Target | null {
  const at = targets.findIndex((t) => t.key === target.key);
  if (key === 'ArrowDown' || key === 'ArrowRight') return targets[at + 1] ?? null;
  if (key === 'ArrowUp' || key === 'ArrowLeft') return targets[at - 1] ?? null;
  if (key === 'Home') return targets[0] ?? null;
  if (key === 'End') return targets.at(-1) ?? null;
  return null;
}

/** The first words of a target, for its accessible name. */
export function targetText(target: Target, max = 48): string {
  const text = (target.kind === 'paragraph' ? target.block.text : target.run.text)
    .replace(/\s+/g, ' ')
    .trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
