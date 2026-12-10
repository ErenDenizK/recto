// A picked image becomes image ink: a PNG kept as it is, a large or other image re-encoded.
import { expect, test } from 'vitest';

import { imageInk } from './image-ink';
import { parseSignatureInk } from './signature-ink';

async function drawn(width: number, height: number, type: string): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('No 2D context');
  g.fillStyle = '#1a237e';
  g.fillRect(0, 0, width / 2, height);
  return canvas.convertToBlob({ type });
}

test('keeps a PNG byte for byte, and makes a JPEG or a large image fit', async () => {
  const png = await drawn(40, 20, 'image/png');
  const kept = await imageInk(png);
  if (kept.kind !== 'image') throw new Error('not image ink');
  expect(kept).toMatchObject({ width: 40, height: 20 });
  expect(kept.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
  expect(atob(kept.dataUrl.split(',')[1] ?? '').length).toBe(png.size);
  expect(parseSignatureInk(kept)).toEqual(kept);

  const jpeg = await imageInk(await drawn(40, 20, 'image/jpeg'));
  expect(jpeg).toMatchObject({ kind: 'image', width: 40, height: 20 });
  expect(jpeg.kind === 'image' && jpeg.dataUrl.startsWith('data:image/jpeg;')).toBe(true);

  const wide = await imageInk(await drawn(3200, 400, 'image/png'));
  expect(wide).toMatchObject({ kind: 'image', width: 1600, height: 200 });

  await expect(imageInk(new Blob(['not an image']))).rejects.toThrow();
});
