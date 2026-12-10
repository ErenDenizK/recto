/** The recent colours of each tool (`10-ink` §2.1, G8): order, limits, storage and forget. */
import { beforeEach, describe, expect, it } from 'vitest';

import {
  createRecentsStore,
  INK_RECENT_SHOWN,
  INK_RECENTS_STORAGE_KEY,
  stripColours,
} from './recents';

let recents: ReturnType<typeof createRecentsStore>;

beforeEach(() => {
  localStorage.removeItem(INK_RECENTS_STORAGE_KEY);
  recents = createRecentsStore();
});

describe('ink recents (10-ink §2.1, G8)', () => {
  it('puts the colour a tool leaves first, never the one it takes, and persists per tool', () => {
    recents.getState().noteLeft('pen:2', '#db1c22', '#1760EE');
    recents.getState().noteLeft('pen:2', '#1760EE', '#123456');
    expect(recents.getState().list('pen:2')).toEqual(['#1760EE', '#DB1C22']);
    // Back to red: it leaves the list, the colour it left goes first.
    recents.getState().noteLeft('pen:2', '#123456', '#DB1C22');
    expect(recents.getState().list('pen:2')).toEqual(['#123456', '#1760EE']);
    // Another tool keeps its own.
    expect(recents.getState().list('pen:0')).toEqual([]);
    recents.getState().reload();
    expect(recents.getState().list('pen:2')).toEqual(['#123456', '#1760EE']);
  });

  it('ignores a pick of the same colour and an invalid one', () => {
    recents.getState().noteLeft('text', '#1A1A1A', '#1a1a1a');
    recents.getState().noteLeft('text', 'red', '#1A1A1A');
    expect(recents.getState().list('text')).toEqual([]);
  });

  it('shows at most four, leaving out the current colour', () => {
    const colours = ['#000001', '#000002', '#000003', '#000004', '#000005', '#000006'];
    for (let i = 0; i < colours.length - 1; i++) {
      recents.getState().noteLeft('shape', colours[i] as string, colours[i + 1] as string);
    }
    expect(recents.getState().list('shape')).toHaveLength(INK_RECENT_SHOWN + 1);
    expect(stripColours(recents.getState().list('shape'), '#000006')).toEqual([
      '#000005',
      '#000004',
      '#000003',
      '#000002',
    ]);
    expect(stripColours(recents.getState().list('shape'), '#000004')).toEqual([
      '#000005',
      '#000003',
      '#000002',
      '#000001',
    ]);
  });

  it('shows a pen its recents alone; a tool with no dock pens fills from its palette (G8)', () => {
    // A pen: its recents only, none before it has changed colour.
    expect(stripColours([], '#111111')).toEqual([]);
    expect(stripColours(['#CC2222', '#111111'], '#111111')).toEqual(['#CC2222']);
    // A shape, text box or note: its recents first, then its palette, never the current colour.
    const palette = ['#111111', '#00AA00', '#2222aa', '#7700AA', '#FF8800'];
    expect(stripColours(['#123456'], '#00AA00', palette)).toEqual([
      '#123456',
      '#111111',
      '#2222AA',
      '#7700AA',
    ]);
  });

  it('keeps only known tools and valid colours from storage', () => {
    localStorage.setItem(
      INK_RECENTS_STORAGE_KEY,
      JSON.stringify({
        'pen:1': ['#abcdef', 7, 'nope', '#ABCDEF', '#00ff00'],
        eraser: ['#111111'],
      }),
    );
    recents.getState().reload();
    expect(recents.getState().list('pen:1')).toEqual(['#ABCDEF', '#00FF00']);
    localStorage.setItem(INK_RECENTS_STORAGE_KEY, '[1,2]');
    recents.getState().reload();
    expect(recents.getState().list('pen:1')).toEqual([]);
  });
});

describe('forgetting the recents', () => {
  it('clears every tool on this device, in the store and in storage', () => {
    recents.getState().noteLeft('pen:1', '#DB1C22', '#1760EE');
    expect(localStorage.getItem(INK_RECENTS_STORAGE_KEY)).not.toBeNull();
    recents.getState().forget();
    expect(recents.getState().list('pen:1')).toEqual([]);
    expect(localStorage.getItem(INK_RECENTS_STORAGE_KEY)).toBeNull();
    expect(createRecentsStore().getState().list('pen:1')).toEqual([]);
  });
});
