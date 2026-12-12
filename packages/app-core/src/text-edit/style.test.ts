/**
 * A paragraph style change as a history entry on the real engine (`commitParagraphStyle`,
 * PF-33): one step; undo reopens the source and replays what remains, redo writes it again,
 * and the recorded payload carries the change and the look before it.
 */
import { getActiveDocument, type SourceId } from '@pdf-editor/document-model';
import { readParagraphEditPayload } from '@pdf-editor/engine/client';
import { afterEach, beforeAll, expect, it } from 'vitest';

import wordUrl from '../../../../test/fixtures/text-edit-corpus/word-tagged.pdf?url';
import { whenIdle } from '../annotations/edit-runner';
import { resetCore } from '../annotations/test-page';
import { getEngineService } from '../engine';
import { bootTestEngine } from '../workspace/test-engine';
import { workspaceStore } from '../workspace/workspace-store';
import { commitParagraphStyle } from './commit';
import { TextEditPages } from './pages';

const model = () => workspaceStore.getState();

beforeAll(() => {
  resetCore();
});

afterEach(async () => {
  await whenIdle();
  resetCore();
});

/** The render modes of the runs of the page's paragraph that starts like `text`. */
async function modesOf(source: SourceId, text: string): Promise<number[]> {
  const pages = new TextEditPages(getEngineService());
  const block = (await pages.pageParagraphs(source, 0)).find((b) => b.text.startsWith(text));
  const runs = await pages.pageRuns(source, 0);
  pages.dispose();
  if (!block) throw new Error('no paragraph');
  const paths = new Set(block.ref.runs.map((r) => r.objectPath.join('/')));
  return runs.filter((r) => paths.has(r.objectPath.join('/'))).map((r) => r.renderMode);
}

it('a bold paragraph is one step: undo takes it off, redo puts it back', async () => {
  bootTestEngine();
  const bytes = await (await fetch(wordUrl)).arrayBuffer();
  await model().openFiles([new File([bytes], 'word-tagged.pdf', { type: 'application/pdf' })]);
  const first = getActiveDocument(model().workspace)?.pages[0];
  if (first?.ref.kind !== 'source') throw new Error('not opened');
  const source = first.ref.source;
  const pages = new TextEditPages(getEngineService());
  const block = (await pages.pageParagraphs(source, 0))[1];
  pages.dispose();
  if (!block) throw new Error('no paragraph');
  const head = block.text.slice(0, 30);

  const applied = await commitParagraphStyle(block, { bold: true }, () => 'bold');
  if (!applied.ok) throw new Error(`not committed: ${String(applied.error)}`);
  const edits = model().workspace.engineEdits;
  expect(edits.map((e) => e.kind)).toEqual(['text.editParagraph']);
  expect(readParagraphEditPayload(edits[0]?.payload).restyle).toMatchObject({
    bold: true,
    before: { bold: 'none', italic: 'none' },
  });
  expect(model().history.present.label).toBe('bold');
  expect(new Set(await modesOf(source, head))).toEqual(new Set([2]));

  model().undo();
  await whenIdle();
  expect(new Set(await modesOf(source, head))).toEqual(new Set([0]));

  model().redo();
  await whenIdle();
  expect(new Set(await modesOf(source, head))).toEqual(new Set([2]));

  // Bold asked again changes nothing: no second step.
  const fresh = new TextEditPages(getEngineService());
  const again = (await fresh.pageParagraphs(source, 0)).find((b) => b.text.startsWith(head));
  fresh.dispose();
  if (!again) throw new Error('no paragraph');
  const twice = await commitParagraphStyle(again, { bold: true }, () => 'bold');
  expect(twice.ok).toBe(true);
  expect(model().workspace.engineEdits).toHaveLength(1);
});
