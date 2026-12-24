import { describe, expect, it } from 'vitest';

import { matchesName } from './match-name';

describe('finding a file by its name', () => {
  it('forgives case and marks, in Turkish and in English', () => {
    expect(matchesName('Kira Sözleşmesi 2026.pdf', 'sozlesme')).toBe(true);
    expect(matchesName('KIŞ ILIK.pdf', 'kış ılık')).toBe(true);
    expect(matchesName('FILE INDEX.pdf', 'file index')).toBe(true);
    expect(matchesName('İSTANBUL.pdf', 'istanbul')).toBe(true);
    // Composed or not (a Mac writes names decomposed).
    expect(matchesName('Çiçek'.normalize('NFD'), 'çiçek')).toBe(true);
  });

  it('takes the words in any order, all of them', () => {
    expect(matchesName('fatura 2026 kasım.pdf', 'kas fatura')).toBe(true);
    expect(matchesName('fatura 2026 kasım.pdf', 'fatura ekim')).toBe(false);
    expect(matchesName('fatura.pdf', '  ')).toBe(true);
  });
});
