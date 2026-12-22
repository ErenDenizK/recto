# Errata: what it is made from

Everything the sample needs is in this folder; a build fetches nothing.

## Ground and sea floor

`data/strait.bin` and `data/coral.bin` are heights in metres, cut by `prepare.ts` from the Terrain
Tiles open data set on AWS (`elevation-tiles-prod`, terrarium encoding, assembled by Mapzen, now
Tilezen; https://registry.opendata.aws/terrain-tiles/).

| File         | Place                                       | Underlying data                     | Licence                                      |
| ------------ | ------------------------------------------- | ----------------------------------- | -------------------------------------------- |
| `strait.bin` | The Bosphorus, zoom 12                      | SRTM (U.S. Geological Survey, NASA) | Public domain; credit asked, given on page 7 |
| `coral.bin`  | The Coral Sea west of New Caledonia, zoom 8 | ETOPO1 (NOAA, 2009)                 | Public domain; credit asked, given on page 7 |

ETOPO1 still holds Sandy Island as cells at sea level. `art/coral.ts` takes them out, draws the
floor across from what lies about them (never shallower than 1,310 m, since the ship found more
than 1,300), and keeps their shore as the ink a person erases. The water's contours in the strait
are distances from the shore, not depths.

## Drawings

All are worked out by the code in `art/`; no picture was traced or copied.

- The shell: a helical spiral (a radius that grows by a constant share a turn) with a cone's tent
  pattern. On the cover its hand is wrong on purpose, as in Rembrandt's etching of 1650 (B. 159).
- Saturn: the globe's flattening and the rings' radii as in the table on page 2 (NASA Planetary
  Fact Sheets, public domain).
- The six small figures: redrawn from their descriptions, after the plate in Huygens, _Systema
  Saturnium_ (1659), public domain.
- The skeleton: 72 neck bones, counted; the rest is a plesiosaur's plan, not a specimen's.
- Dorado: star places and magnitudes, Hipparcos catalogue (ESA 1997), rounded.
- The strait's section: sills and depths rounded from the literature; its height is drawn about
  fifty times too large, as the page says.
- The corrector's hand (`hand.ts`): an alphabet of pen strokes made for this sample, no font; each
  letter has more than one form, and they join, drift and thin with speed as a pen's do.
- The stamp, the eggs and their yolks: drawn here. The minutes are common kitchen practice for
  a large, cold egg put into boiling water; no source was read for them.

## Faces

Newsreader (Production Type) and Funnel Sans (Dicotype), SIL Open Font License 1.1
(`fonts/OFL.txt`), cut to static faces by `fonts/cut.py`.

## Facts

- Galileo's anagram and Kepler's reading: letters of 1610; the letters are checked in the test.
- Ring plane crossing of 23 March 2025: NASA.
- Marsigli, _Osservazioni intorno al Bosforo Tracio_ (Rome, 1681), on observations of 1679.
- Cope's plate and Leidy's correction: _Proceedings of the Academy of Natural Sciences of
  Philadelphia_, March 1870.
- "Dord": P. B. Gove, "The History of 'Dord'", _American Speech_ 29 (1954).
- Sandy Island: M. Seton, S. Williams, S. Zahirovic, "Obituary: Sandy Island (1876-2012)",
  _Eos_ 94 (2013).

Read again against second sources on 2026-12-22 (web search summaries, not the papers themselves):
the Dord slip, page and date; seventy-two neck bones (Sachs, Kear and Everhart 2013) and Leidy's
remarks of 8 March 1870; the Velocity in 1876 and the chart of 1908; Marsigli's white corks, the
fishermen's nets and the divided box; the ring plane crossing of 2025; Rembrandt's reversed shell.
Not found a second time: the depth of 1,300 m at Sandy Island (one report gives about 1,400, which
agrees with "more than"), Galileo's line about Saturn's children, and the dates of Hevelius and
Wren.
