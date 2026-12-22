/**
 * The words of the sky notebook (DSN-134). Turkish in the siz register; plain, no exclamation
 * marks. Tools carry the names the app gives them (`apps/recto/messages`).
 */
export type Locale = 'en' | 'tr';

export interface Copy {
  readonly title: string;
  readonly subject: string;
  readonly tryLabel: string;
  readonly cover: { readonly title: readonly string[]; readonly line: string };
  readonly morning: {
    readonly title: string;
    readonly note: string;
    readonly big: string;
    readonly tryLine: string;
    readonly seen: string;
    readonly rows: readonly (readonly [hour: string, name: string, page: string])[];
  };
  readonly noon: {
    readonly title: string;
    readonly line: string;
    readonly frames: readonly (readonly [name: string, line: string])[];
    readonly tryLine: string;
  };
  readonly night: {
    readonly title: string;
    readonly line: string;
    readonly record: string;
    readonly seen: string;
    readonly observer: string;
    readonly date: string;
    readonly tryLine: string;
  };
  readonly evening: {
    readonly title: string;
    readonly tryLine: string;
    readonly place: string;
  };
  readonly outline: Readonly<Record<string, string>>;
}

export const HOURS = {
  cover: '06.40',
  morning: '08.15',
  noon: '12.30',
  evening: '19.50',
  night: '22.10',
} as const;

export const COPY: Readonly<Record<Locale, Copy>> = {
  tr: {
    title: 'Gökyüzü defteri',
    subject: 'Recto’nun örnek belgesi',
    tryLabel: 'Deneyin',
    cover: {
      title: ['Gökyüzü', 'defteri'],
      line: 'Bir gün, beş sayfa. Her sayfada denenecek tek bir şey var.',
    },
    morning: {
      title: 'Sabah notu',
      note: 'Hava açık. Rüzgâr batıdan esiyor, ufukta ince bulutlar var. Öğleye doğru çoğalacak, akşama doğru yeniden dağılacaklar. Gece yıldızları görmek için güzel bir gece olacak.',
      big: 'Bugün gökyüzü mavi.',
      tryLine:
        'Metni düzenle aracıyla büyük cümleye basın, pencerenizden gördüğünüz gökyüzünü yazın. Sonra notun bir satırını fosforlu kalemle çizin.',
      seen: 'Günün geri kalanı',
      rows: [
        ['12.30', 'Bulut çizin', 'noon'],
        ['19.50', 'Akşamı kurun', 'evening'],
        ['22.10', 'Yıldızları birleştirin', 'night'],
      ],
    },
    noon: {
      title: 'Bulut çizin',
      line: 'Üç bulutun adı ve biçimi. Dördüncüsü sizin.',
      frames: [
        ['Sirrus', 'Tüy gibi, çok yüksekte'],
        ['Kümülüs', 'Pamuk gibi, altı düz'],
        ['Stratus', 'Örtü gibi, alçakta'],
        ['Sizinki', 'Pencereden bakın'],
      ],
      tryLine:
        'İkinci çerçevedeki karalamayı silgiyle silin, yerine kalemle bir kümülüs çizin. Silgi çizginin tamamını da siler, yalnız geçtiği yeri de.',
    },
    night: {
      title: 'Yıldızları birleştirin',
      line: '1’den 7’ye, sonra yeniden 4’e. Büyük Ayı’nın kepçesi çıkar.',
      record: 'Gözlem kaydı',
      seen: 'Bu gece gökyüzü açıktı. Yedi yıldızı da gördüm.',
      observer: 'Gözlemci',
      date: 'Tarih',
      tryLine: 'Yıldızları kalemle birleştirin, sonra İmzala aracıyla kaydı imzalayın.',
    },
    evening: {
      title: 'Akşamı kurun',
      tryLine:
        'Görseller aracıyla güneşi ufka, bulutu yukarıya taşıyın. Köşesinden tutup büyütün. Fazla geleni silin.',
      place:
        'Bu sayfa yerinde değil: akşam geceden önce gelir. Sayfalar modunda onu bir sayfa öne taşıyın.',
    },
    outline: {
      cover: 'Kapak',
      morning: 'Sabah notu',
      noon: 'Bulut çizin',
      night: 'Yıldızları birleştirin',
      evening: 'Akşamı kurun',
    },
  },
  en: {
    title: 'Sky notebook',
    subject: 'The sample document of Recto',
    tryLabel: 'Try it',
    cover: {
      title: ['Sky', 'notebook'],
      line: 'One day, five pages. Each page has one thing to try.',
    },
    morning: {
      title: 'Morning note',
      note: 'The air is clear. The wind is from the west, and there is thin cloud on the horizon. It will gather towards noon and clear again by evening. It should be a good night for seeing stars.',
      big: 'The sky is blue today.',
      tryLine:
        'With Edit text, press the large sentence and write the sky you see from your window. Then mark a line of the note with the highlighter.',
      seen: 'The rest of the day',
      rows: [
        ['12.30', 'Draw a cloud', 'noon'],
        ['19.50', 'Set the evening', 'evening'],
        ['22.10', 'Join the stars', 'night'],
      ],
    },
    noon: {
      title: 'Draw a cloud',
      line: 'Three clouds, their names and shapes. The fourth is yours.',
      frames: [
        ['Cirrus', 'Like a feather, very high'],
        ['Cumulus', 'Like cotton, flat below'],
        ['Stratus', 'Like a blanket, low'],
        ['Yours', 'Look out of the window'],
      ],
      tryLine:
        'Take away the scribble in the second frame with the eraser and draw a cumulus there with the pen. The eraser takes a whole line, or only what it passes over.',
    },
    night: {
      title: 'Join the stars',
      line: 'From 1 to 7, then back to 4. The Big Dipper appears.',
      record: 'Observation record',
      seen: 'The sky was clear tonight. I saw all seven stars.',
      observer: 'Observer',
      date: 'Date',
      tryLine: 'Join the stars with the pen, then sign the record with Sign.',
    },
    evening: {
      title: 'Set the evening',
      tryLine:
        'With Images, move the sun to the horizon and the cloud up high. Pull a corner to make one larger. Delete what is too much.',
      place:
        'This page is out of place: evening comes before night. In the pages mode, move it one page forward.',
    },
    outline: {
      cover: 'Cover',
      morning: 'Morning note',
      noon: 'Draw a cloud',
      night: 'Join the stars',
      evening: 'Set the evening',
    },
  },
};
