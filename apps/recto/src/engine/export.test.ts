// A changed document exports through the engine as the app boots it: the assembly worker builds
// the file, and the file reopens with the page changes (turn, reorder, delete, insert).
import { getEngineService } from '@pdf-editor/app-core/engine';
import { deletePages, insertPdfPages, movePagesTo, rotatePages } from '@pdf-editor/app-core/pages';
import { defaultExportDependencies, prepareExport } from '@pdf-editor/app-core/save';
import { workspaceStore } from '@pdf-editor/app-core/workspace';
import { expect, test } from 'vitest';

import rotatedUrl from '../../../../test/fixtures/rotated-pages.pdf?url';
import simpleTextUrl from '../../../../test/fixtures/simple-text.pdf?url';
import { bootEngine } from './boot';

async function fixture(url: string, name: string): Promise<File> {
  const bytes = await (await fetch(url)).arrayBuffer();
  return new File([bytes], name, { type: 'application/pdf' });
}

test('a document with its pages turned, moved, deleted and inserted exports and reopens', async () => {
  bootEngine();
  const model = () => workspaceStore.getState();
  const report = await model().openFiles([await fixture(simpleTextUrl, 'simple-text.pdf')]);
  expect(report.skipped).toEqual([]);
  const id = model().workspace.activeDocument;
  if (id === undefined) throw new Error('Nothing opened');
  const pages = () => model().workspace.documents[id]?.pages ?? [];
  const [p0, p1, p2] = pages().map((p) => p.id);
  if (p0 === undefined || p1 === undefined || p2 === undefined) throw new Error('Three pages');

  expect(rotatePages([p1], 90)).toMatchObject({ ok: true });
  expect(movePagesTo([p0], { document: id, index: 3 })).toMatchObject({ ok: true });
  expect(deletePages([p2])).toMatchObject({ ok: true });
  const inserted = await insertPdfPages([await fixture(rotatedUrl, 'rotated-pages.pdf')], {
    document: id,
    index: 1,
  });
  expect(inserted).toMatchObject({ ok: true });

  const built = await prepareExport(id, {}, defaultExportDependencies());
  if (!built.ok) throw new Error(`export failed: ${built.error.code}`);

  const service = getEngineService();
  const reopened = await service.open(new File([built.value.bytes], 'exported.pdf'));
  if (!reopened.ok) throw new Error(`reopen failed: ${reopened.error.code}`);
  const { id: file, document } = reopened.value;
  expect(document.pages.map((p) => p.rotation)).toEqual([90, 0, 90, 180, 270, 0]);
  const texts: string[] = [];
  for (let page = 0; page < document.pages.length; page++) {
    const runs = await service.getPageText(file, page);
    if (!runs.ok) throw new Error(`text failed: ${runs.error.code}`);
    texts.push(runs.value.map((run) => run.text).join(' '));
  }
  const markers = [
    'PAGE 2 OF simple-text',
    'PAGE 1 ROTATE 0 OF rotated-pages',
    'PAGE 2 ROTATE 90 OF rotated-pages',
    'PAGE 3 ROTATE 180 OF rotated-pages',
    'PAGE 4 ROTATE 270 OF rotated-pages',
    'PAGE 1 OF simple-text',
  ];
  markers.forEach((marker, i) => expect(texts[i]).toContain(marker));
});
