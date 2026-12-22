/**
 * Taking a document's cover (DSN-133): its first page as it is now, drawn small by the engine and
 * kept with its Recents entry, for the sheet the opening screen shows. Taken once the document is
 * open and again as it is closed, so the sheet carries what was drawn on it. A file that asks for
 * a password leaves no cover: its first page must not lie open on the device.
 */
import { getEngineService, RENDER_PRIORITY } from '@pdf-editor/app-core/engine';
import { loadCovers, putCover, recentOf } from '@pdf-editor/app-core/files';
import { thumbnailRequest } from '@pdf-editor/app-core/pages';
import { type DocumentId, workspaceStore } from '@pdf-editor/app-core/workspace';

/** A cover's width, px: a sheet of the opening screen at two device pixels per CSS px. */
const WIDTH = 480;

export async function takeCover(id: DocumentId): Promise<void> {
  const ws = workspaceStore.getState().workspace;
  const page = ws.documents[id]?.pages[0];
  if (page?.ref.kind !== 'source') return;
  const source = ws.sources[page.ref.source];
  if (source === undefined || source.flags.encrypted) return;
  const recent = recentOf(id, source.name);
  const request = thumbnailRequest(ws, page, WIDTH, 1, RENDER_PRIORITY.offscreen);
  if (recent === undefined || request === undefined) return;
  await loadCovers();
  const drawn = await getEngineService().renderPage(request);
  if (!drawn.ok || drawn.value.bitmap.width === 0) return;
  const { bitmap } = drawn.value;
  const scale = Math.min(1, WIDTH / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) return;
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const { width, height } = canvas;
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.86));
  if (blob !== null) await putCover(recent.id, { blob, width, height });
}
