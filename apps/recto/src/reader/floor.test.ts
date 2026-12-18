import { describe, expect, it } from 'vitest';

import { floorRoom } from './floor';

/** The frame at 1180 × 820: pieces T = 48 thick, 16 from the edges, rows 8 apart. */
const H = 820;
const INSET = 2 * 16 + 48;
const LINE = H - 16 - 48;
const ROW_UP = LINE - 8 - 48;

describe('floorRoom', () => {
  it('keeps the frame’s room while only the page pill’s line is taken', () => {
    expect(floorRoom([], H, INSET)).toBe(INSET);
    expect(floorRoom([{ top: LINE, vertical: false }], H, INSET)).toBe(INSET);
    expect(
      floorRoom(
        [
          { top: LINE, vertical: false },
          { top: LINE, vertical: false },
        ],
        H,
        INSET,
      ),
    ).toBe(INSET);
  });

  it('grows by a row when a piece stands a row up (over a bottom rail)', () => {
    const room = floorRoom(
      [
        { top: 16, vertical: false },
        { top: LINE, vertical: false },
        { top: ROW_UP, vertical: false },
      ],
      H,
      INSET,
    );
    expect(room).toBe(INSET + 8 + 48);
    // The page's end stays as far above that piece as the frame keeps it above the line.
    expect(H - room).toBe(ROW_UP - 16);
  });

  it('leaves out the top bar and a rail at the side', () => {
    expect(
      floorRoom(
        [
          { top: 16, vertical: false },
          { top: 420, vertical: true },
          { top: LINE, vertical: false },
        ],
        H,
        INSET,
      ),
    ).toBe(INSET);
  });
});
