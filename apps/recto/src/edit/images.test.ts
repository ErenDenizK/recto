// The image tool's state (DSN-112): what the pill offers, the selection kept through a new
// listing of its page, the pages that keep a text clip (PF-29), and forgetting it all.
import type { PageImage } from '@pdf-editor/app-core/images';
import type { PageId, SourceId } from '@pdf-editor/app-core/workspace';
import { afterEach, describe, expect, test } from 'vitest';

import {
  deselectImage,
  imagePill,
  type ImagePlace,
  imageStore,
  isGround,
  noteListed,
  notePageBlocked,
  refuseImage,
  resetImages,
  selectImage,
} from './images';

afterEach(resetImages);

const place: ImagePlace = {
  source: 's' as SourceId,
  index: 2,
  pageIndex: 4,
  pageId: 'p4' as PageId,
};

/** A picture on the page, by its annotation id. */
function picture(id: string, x = 10): PageImage {
  const bounds = { x, y: 20, width: 100, height: 50 };
  return { kind: 'stamp', key: `stamp:${id}`, bounds, stamp: { id, rect: bounds } } as PageImage;
}

const state = () => imageStore.getState();

describe('the pill', () => {
  test('offers Add image with the hint while nothing is selected', () => {
    expect(imagePill(state(), 4)).toEqual({ say: 'hint', actions: ['add'] });
  });

  test('offers Replace and Delete, and nothing else, for a selection', () => {
    selectImage(place, picture('a'), 1);
    expect(imagePill(state(), 4)).toEqual({ say: null, actions: ['replace', 'delete'] });
    // A refusal is said in the same pill, the actions kept.
    const refused = { ...state(), refusal: 'too-large' as const };
    expect(imagePill(refused, 4)).toEqual({ say: 'too-large', actions: ['replace', 'delete'] });
  });

  test('says the text tool’s line and offers nothing on a page that keeps a text clip', () => {
    notePageBlocked(4, true);
    expect(imagePill(state(), 4)).toEqual({ say: 'blocked', actions: [] });
    expect(imagePill(state(), 3)).toEqual({ say: 'hint', actions: ['add'] });
    notePageBlocked(4, false);
    expect(imagePill(state(), 4)).toEqual({ say: 'hint', actions: ['add'] });
  });

  test('says why an image in a shared form is not taken, the selection gone (DSN-120)', () => {
    selectImage(place, picture('a'), 1);
    refuseImage('shared-form');
    expect(state().selected).toBeNull();
    expect(imagePill(state(), 4)).toEqual({ say: 'shared-form', actions: ['add'] });
  });
});

describe('the selection', () => {
  test('takes the image from a newer listing of its page', () => {
    selectImage(place, picture('a'), 3);
    const moved = picture('a', 60);
    noteListed(place, [picture('b'), moved], 4);
    expect(state().selected?.image).toBe(moved);
    expect(state().selected?.revision).toBe(4);
  });

  test('follows an image object an undo moved back, by its place in the content', () => {
    const object = (x: number, path = 12, pixels = 160): PageImage => {
      const bounds = { x, y: 20, width: 100, height: 50 };
      return {
        kind: 'object',
        key: `object:${path}`,
        bounds,
        image: { bounds, pixelWidth: pixels, pixelHeight: 120 },
      } as PageImage;
    };
    selectImage(place, object(60), 1);
    const back = object(10);
    noteListed(place, [object(200, 3), back], 2);
    expect(state().selected?.image).toBe(back);
    // Other pixels at that place are another image.
    noteListed(place, [object(70, 12, 80)], 3);
    expect(state().selected).toBeNull();
  });

  test('is not judged by a listing older than itself', () => {
    selectImage(place, picture('new'), 5);
    noteListed(place, [picture('b')], 4);
    expect(state().selected?.image.key).toBe('stamp:new');
  });

  test('goes when its page lists it no more, and not for another page', () => {
    selectImage(place, picture('a'), 1);
    noteListed({ ...place, pageId: 'p5' as PageId, pageIndex: 5 }, [], 9);
    expect(state().selected).not.toBeNull();
    noteListed(place, [picture('b')], 2);
    expect(state().selected).toBeNull();
  });

  test('goes when deselected', () => {
    selectImage(place, picture('a'), 1);
    deselectImage();
    expect(state().selected).toBeNull();
    expect(state().refusal).toBeNull();
  });
});

describe('forgetting', () => {
  test('clears the selection, the refusal and the blocked pages', () => {
    selectImage(place, picture('a'), 1);
    notePageBlocked(4, true);
    resetImages();
    expect(state()).toEqual({ selected: null, refusal: null, blocked: new Set() });
  });
});

describe('the ground of a page', () => {
  const page = { width: 595, height: 842 };
  const sky = { ...picture('sky'), bounds: { x: 0, y: 0, width: 595, height: 842 } } as PageImage;

  test('a picture over the whole page is left alone while others lie on it', () => {
    const sun = picture('sun');
    expect(isGround(sky, [sky, sun], page)).toBe(true);
    expect(isGround(sun, [sky, sun], page)).toBe(false);
  });

  test('a scan, alone on its page, can be taken', () => {
    expect(isGround(sky, [sky], page)).toBe(false);
  });
});
