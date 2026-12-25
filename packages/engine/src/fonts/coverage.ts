/**
 * The characters a bundled face can write, read from its bytes without fontkit: the interface asks
 * at every key, before the engine is asked anything (TXT-31). Every bundled face maps its
 * characters in a format 4 `cmap` and has none beyond it; another file is an error, not a face
 * that has every letter.
 */
export function charactersOfFace(bytes: Uint8Array): ReadonlySet<number> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at);
  const cmap = tableAt(view, 0x636d6170); // 'cmap'
  for (let i = 0; i < u16(cmap + 2); i++) {
    const table = cmap + view.getUint32(cmap + 8 + i * 8);
    if (u16(table) !== 4) continue;
    const characters = new Set<number>();
    const segments = u16(table + 6); // Twice their number: the length of each of the four lists.
    for (let s = 0; s < segments; s += 2) {
      const end = u16(table + 14 + s);
      const start = u16(table + 16 + segments + s);
      const delta = u16(table + 16 + segments * 2 + s);
      const offsetAt = table + 16 + segments * 3 + s;
      const offset = u16(offsetAt);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        const listed = offset === 0 ? c : u16(offsetAt + offset + (c - start) * 2);
        const glyph = offset !== 0 && listed === 0 ? 0 : (listed + delta) & 0xffff;
        if (glyph !== 0) characters.add(c);
      }
    }
    return characters;
  }
  throw new Error('A bundled face without a format 4 cmap');
}

function tableAt(view: DataView, tag: number): number {
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + i * 16;
    if (view.getUint32(record) === tag) return view.getUint32(record + 8);
  }
  throw new Error('A bundled face without a cmap');
}
