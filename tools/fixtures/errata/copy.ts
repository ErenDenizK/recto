/**
 * The words of "Errata / Yanlış Doğru Cetveli" (DSN-136). Each edition is written in its own
 * language, not carried over from the other. Every date, name and figure is checked against the
 * sources in SOURCES.md; what is ours to say about them is kept short.
 */
export type Locale = 'en' | 'tr';

export interface Entry {
  readonly word: string;
  readonly say?: string;
  readonly kind: string;
  readonly means: string;
  /** The cut that stands under it, and its line. */
  readonly cut?: readonly [name: 'doric' | 'dory' | 'dormer' | 'dorado' | 'dot', line: string];
}
/** A line of the slip: the page it is on (0 the cover), what is printed, what should be. */
export type Correction = readonly [page: string, wrong: string, right: string];

export interface Copy {
  readonly title: string;
  readonly subject: string;
  readonly running: string;
  readonly erratum: string;
  readonly outline: readonly string[];
  readonly cover: {
    readonly title: readonly string[];
    /** The proof's stamp: its small line and its large one. */
    readonly stamp: readonly [string, string];
    readonly line: readonly string[];
    readonly list: readonly (readonly [year: string, line: string, page: string])[];
  };
  readonly saturn: {
    readonly year: string;
    readonly head: string;
    readonly deck: string;
    readonly body: readonly string[];
    readonly figures: readonly (readonly [who: string, what: string])[];
    readonly table: string;
    readonly tableNote: string;
    readonly rows: readonly (readonly [string, string])[];
    readonly letters: string;
    readonly solved: string;
    readonly foot: string;
  };
  readonly strait: {
    readonly year: string;
    readonly head: string;
    readonly body: readonly string[];
    readonly facts: string;
    readonly rows: readonly (readonly [string, string])[];
    readonly blackSea: string;
    readonly marmara: string;
    readonly horn: string;
    readonly north: string;
    readonly south: string;
    readonly light: string;
    readonly heavy: string;
    readonly depth: string;
    readonly sill: string;
    readonly corks: string;
    readonly caption: string;
    readonly foot: string;
  };
  readonly fossil: {
    readonly year: string;
    readonly head: string;
    readonly deck: string;
    readonly body: readonly string[];
    readonly counts: string;
    readonly rows: readonly (readonly [string, number, string])[];
    readonly parts: { readonly shoulder: string; readonly paddle: string; readonly first: string };
    readonly foot: string;
  };
  readonly dord: {
    readonly year: string;
    readonly head: string;
    readonly body: readonly string[];
    readonly slip: readonly string[];
    readonly slipNote: string;
    readonly quote: string;
    readonly by: string;
    readonly guide: readonly [string, string];
    readonly entries: readonly Entry[];
    readonly foot: string;
  };
  readonly coral: {
    readonly year: string;
    readonly head: readonly string[];
    readonly body: readonly string[];
    readonly dates: readonly (readonly [string, string])[];
    readonly places: {
      readonly sea: string;
      readonly reef: string;
      readonly reef2: string;
      readonly land: string;
      readonly basin: string;
    };
    readonly note: string;
    readonly scale: string;
    readonly foot: string;
  };
  /** The leaf of a cookery book that was bound in. */
  readonly stray: {
    readonly chapter: string;
    readonly head: readonly string[];
    readonly body: readonly string[];
    readonly minutes: readonly (readonly [minutes: string, says: string])[];
    readonly minute: string;
  };
  readonly slip: {
    readonly head: string;
    readonly deck: string;
    readonly columns: readonly [string, string, string];
    readonly done: string;
    readonly rows: readonly Correction[];
    readonly yours: string;
    readonly marks: string;
    readonly signs: readonly string[];
    readonly right: string;
    readonly by: string;
    readonly date: string;
    readonly colophon: readonly string[];
  };
}

const en: Copy = {
  title: 'Errata',
  subject: 'Five famous mistakes, left as they were made',
  running: 'Errata',
  erratum: 'Erratum',
  outline: [
    'Cover',
    '2  Saturn has ears',
    '3  The Bosphorus runs one way',
    '5  Dord means density',
    '4  The head goes on the tail',
    '6  There is an island here',
    '112  Eggs, boiled',
    '7  Errata',
  ],
  cover: {
    title: ['Erata'],
    stamp: ['CORRECTOR’S COPY', 'PROOF'],
    line: ['Five famous mistakes,', 'left as they were made'],
    list: [
      ['1610', 'Saturn has ears', '2'],
      ['1679', 'The Bosphorus runs one way', '3'],
      ['1869', 'The head goes on the tail', '4'],
      ['1934', 'Dord means density', '5'],
      ['2012', 'There is an island here', '6'],
    ],
  },
  saturn: {
    year: '1610',
    head: 'Saturn has ears',
    deck: 'For nearly fifty years the best eyes in Europe drew exactly what they saw. It was not what was there.',
    body: [
      'In July 1610 Galileo turned his telescope on Saturn and found three bodies where there should have been one: a large one with a small one on either side, almost touching. To claim the discovery without giving it away he published thirty-seven scrambled letters. Kepler could not wait. He found a Latin line that nearly fitted and announced that Mars has two moons. The reading was wrong. The moons are real, as the world learned in 1877.',
      'In 1612 Saturn’s companions were gone. Had Saturn, Galileo asked, devoured his own children? By 1616 they were back, now as two handles. Others drew horns, arms and crowns, until Christiaan Huygens saw that one thing could be all of these: a flat ring that touches the planet nowhere and leans as it goes round the Sun.',
      'It still disappears. About every fifteen years the ring turns its edge to us, and it is thinner than any telescope can show. The last time was 23 March 2025.',
    ],
    figures: [
      ['Galileo, 1610', 'Three bodies'],
      ['Galileo, 1612', 'One, alone'],
      ['Galileo, 1616', 'With handles'],
      ['Hevelius, 1656', 'With horns'],
      ['Wren, 1658', 'With a crown'],
      ['Huygens, 1659', 'With a ring'],
    ],
    table: 'The ring, from its inside out',
    tableNote: 'Kilometres from the centre of the planet',
    rows: [
      ['Saturn itself', '60,268'],
      ['Ring C begins', '74,658'],
      ['Ring B begins', '92,000'],
      ['Cassini Division', '117,580'],
      ['Ring A begins', '122,170'],
      ['Ring A ends', '136,775'],
    ],
    letters: 'Galileo’s letters, and what they hide',
    solved: 'I have observed the highest planet threefold.',
    foot: 'For ears, read a ring. Huygens’s planet, the last of the six, is still without one.',
  },
  strait: {
    year: '1679',
    head: 'The Bosphorus runs one way',
    body: [
      'Anyone on the shore can see it. The water goes south, from the Black Sea to the Marmara, at three knots and more, and a boat bound north keeps to the bays to get round it.',
      'In 1679 Luigi Ferdinando Marsigli, twenty-one years old and new to Istanbul, heard from fishermen that a net let down deep was carried the other way. He lowered a weighted line with pieces of cork tied along it, painted white so that he could follow them down. The upper corks swung south. The lower ones swung back, towards the Black Sea.',
      'Then he showed why, with a box of water divided in two. Salt water is heavy and slides in under fresh. The Black Sea is half as salt as the Mediterranean, so each runs into the other, one above, one below.',
    ],
    facts: 'The strait in figures',
    rows: [
      ['Length', 'about 31 km'],
      ['Narrowest', 'about 700 m'],
      ['Deepest', 'about 110 m'],
      ['Salt, above and below', '18 and 37 g/kg'],
    ],
    blackSea: 'BLACK SEA',
    marmara: 'SEA OF MARMARA',
    horn: 'Golden Horn',
    north: 'Black Sea',
    south: 'Marmara',
    light: 'lighter water, southward',
    heavy: 'heavier water',
    depth: 'Kandilli, 110 m',
    sill: 'southern sill, 34 m',
    corks: 'Marsigli’s line',
    caption: 'The strait cut along its length. Depth is drawn about fifty times too large.',
    foot: 'For one current, read two. The lower one has no arrow yet.',
  },
  fossil: {
    year: '1869',
    head: 'The head goes on the tail',
    deck: 'A sea reptile ten metres long, put together with care, back to front.',
    body: [
      'In the spring of 1868 crates of bones reached Edward Drinker Cope in Philadelphia. An army surgeon, Theophilus Turner, had dug them up in western Kansas. Cope named the animal Elasmosaurus and set about its shape. One end of the spine was short and the other enormously long. Lizards have long tails. So he gave it one, put the skull at the short end, and had the plate engraved.',
      'In March 1870 Joseph Leidy told the Academy in Philadelphia what he had noticed: the animal was the wrong way round. The long end was a neck, and there are seventy-two bones in it. Cope printed a corrected plate and offered to buy back every copy of the first. He did not get them all.',
    ],
    counts: 'Bones in the neck',
    rows: [
      ['You', 7, '7'],
      ['Giraffe', 7, '7'],
      ['Mute swan', 23, '23'],
      ['Elasmosaurus', 72, '72'],
    ],
    parts: { shoulder: 'shoulders', paddle: 'fore paddle', first: 'the 72nd' },
    foot: 'For tail, read neck. The skull is not fixed.',
  },
  dord: {
    year: '1934',
    head: 'Dord means density',
    body: [
      'On 31 July 1931 a chemistry editor at Webster’s New International Dictionary, Austin M. Patterson, sent in a slip for the abbreviations. It said that D, or d, can stand for density. The slip went into the wrong pile, with the words. There, D or d looked like a headword set with spaces between its letters, and that is how it was read.',
      'Dord was given a pronunciation and a part of speech, and in 1934 it took its place on page 771, between Dorcopsis and doré. It stood there for five years before an editor noticed, on 28 February 1939, that this one word came from nowhere: it had no etymology.',
    ],
    slip: ['D or d, cont./density'],
    slipNote: 'The slip, as it was written',
    quote: '“Probably too bad, for why shouldn’t dord mean density?”',
    by: 'Philip B. Gove, a later editor of the dictionary, 1954',
    guide: ['dorado', 'dotage'],
    entries: [
      {
        word: 'do·ra′do',
        kind: 'n.',
        means:
          'A large, quick sea fish, gold along the flank, which fades within minutes of being landed.',
      },
      {
        word: 'Do·ra′do',
        kind: 'n.',
        means:
          'Astron. A southern constellation, the Goldfish, holding most of the Large Magellanic Cloud.',
        cut: ['dorado', 'Dorado, by its five chief stars'],
      },
      { word: 'dor′bee′tle', kind: 'n.', means: 'A beetle that flies at dusk with a loud hum.' },
      {
        word: 'dor′cas',
        kind: 'n.',
        means: 'A small gazelle of the Sahara, hardly taller than a table.',
      },
      { word: 'Dor·cop′sis', kind: 'n.', means: 'Zool. The forest wallabies of New Guinea.' },
      { word: 'dord', say: '(dôrd)', kind: 'n.', means: 'Physics & Chem. Density.' },
      {
        word: 'do·ré′',
        say: '(dô·rā′)',
        kind: 'adj.',
        means: 'Golden; gilt. Of silver, holding some gold.',
      },
      { word: 'dor′hawk′', kind: 'n.', means: 'The nightjar, which hunts the dorbeetle at dusk.' },
      {
        word: 'Do′ri·an',
        kind: 'adj.',
        means: 'Of the Dorians, one of the peoples of ancient Greece.',
      },
      {
        word: 'Dor′ic',
        kind: 'adj.',
        means:
          'Arch. Of the oldest and plainest of the Greek orders: a fluted shaft with no base, a cushion, a slab.',
        cut: ['doric', 'Doric. Twenty flutes to a shaft'],
      },
      { word: 'dor′king', kind: 'n.', means: 'A hen with five toes, where other hens have four.' },
      {
        word: 'dor′mant',
        kind: 'adj.',
        means: 'Asleep, or as if asleep; of a window, see dormer.',
      },
      {
        word: 'dor′mer',
        kind: 'n.',
        means: 'A window that stands upright in a sloping roof, once that of a sleeping room.',
        cut: ['dormer', 'Dormer, in a slate roof'],
      },
      {
        word: 'dor′mouse′',
        kind: 'n.',
        means: 'A small rodent that may sleep for half the year. Not a mouse.',
      },
      { word: 'dor′sal', kind: 'adj.', means: 'Of the back, or on it. Opposed to ventral.' },
      {
        word: 'do′ry',
        kind: 'n.',
        means:
          'A flat-bottomed boat with flaring sides. With the seats out, dories stack like cups.',
        cut: ['dory', 'Dory'],
      },
      {
        word: 'do′ry',
        kind: 'n.',
        means: 'A flat sea fish with a dark spot on each side; the John Dory.',
      },
      { word: 'dos′age', kind: 'n.', means: 'How much of a medicine, and how often.' },
      { word: 'dose', kind: 'n.', means: 'As much of a medicine as is taken at one time.' },
      {
        word: 'dos′si·er′',
        kind: 'n.',
        means: 'A bundle of papers about one person or one matter.',
      },
      { word: 'dost', kind: 'v.', means: 'What thou doest. No longer in use.' },
      {
        word: 'dot',
        kind: 'n.',
        means: 'A small round mark; a point.',
        cut: ['dot', 'Dot, actual size'],
      },
      {
        word: 'dot′age',
        kind: 'n.',
        means: 'The state of one who dotes; foolish fondness, or old age.',
      },
    ],
    foot: 'For dord, read D or d. The word is still in its column.',
  },
  coral: {
    year: '2012',
    head: ['There is an', 'island here'],
    body: [
      'Twenty-four kilometres long and five wide, Sandy Island lay in the Coral Sea between Australia and New Caledonia. The whaling ship Velocity reported it in 1876, the Admiralty put it on a chart, and one map after another took it from the last.',
      'In November 2012 the research ship Southern Surveyor sailed there to look. There was no island. There was no shoal. The sea was more than 1,300 metres deep. The scientists on board published an obituary.',
      'This sheet is drawn from a public model of the sea floor, issued in 2009. The island was still in it. We took it out of the depths and left its shore in ink, exactly where the data has it.',
    ],
    dates: [
      ['1876', 'Reported by the Velocity'],
      ['1908', 'On an Admiralty chart'],
      ['1970s', 'Off the French charts'],
      ['2012', 'Undiscovered'],
      ['2013', 'Obituary, in Eos'],
    ],
    places: {
      sea: 'CORAL SEA',
      reef: 'Chesterfield Reefs',
      reef2: 'Bellona Reefs',
      land: 'New Caledonia',
      basin: 'New Caledonia Basin',
    },
    note: 'Depths in metres, to the nearest ten.',
    scale: '100 km',
    foot: 'For land, read water, and plenty of it. The island is only ink.',
  },
  stray: {
    chapter: 'Breakfast',
    head: ['Eggs,', 'boiled'],
    body: [
      'Straight from the refrigerator into water that is already boiling. Count from there. Then into cold water, or they go on cooking.',
      'The minutes are for a large egg at the seaside. On a mountain water boils cooler, and an egg wants longer.',
    ],
    minutes: [
      ['5', 'runs'],
      ['7', 'like jam'],
      ['9', 'just set'],
      ['12', 'hard'],
    ],
    minute: 'Minutes',
  },
  slip: {
    head: 'Errata',
    deck: 'The slip that printers used to tuck into a book when it was too late to mend it.',
    columns: ['Page', 'For', 'Read'],
    done: 'Done',
    rows: [
      ['Cover', 'Erata', 'Errata'],
      ['Cover', 'a shell that winds to the left', 'one that winds to the right, as below'],
      ['2', 'ears', 'a ring'],
      ['3', 'one way', 'both ways, one above the other'],
      ['4', 'at the end of the tail', 'at the end of the neck'],
      ['5', 'dord', 'D or d'],
      ['5, 4', 'bound in this order', '4, 5. The binder has been told'],
      ['6', 'an island', '1,300 metres of water'],
    ],
    yours: 'and the one that you found and we did not:',
    marks: 'Signs a corrector makes in the margin',
    signs: [
      'put in',
      'take out',
      'change places',
      'close up',
      'make a space',
      'new paragraph',
      'run on',
      'let it stand',
    ],
    right:
      'The cover’s shell, the right way round. Rembrandt etched the same shell in 1650 and made the same slip: what is drawn on a plate prints in reverse.',
    by: 'Corrected by',
    date: 'Date',
    colophon: [
      'The drawings are worked out, not traced: the shell from a law of growth, Saturn from its measured rings, the maps from public surveys of the ground.',
      'Heights: SRTM, courtesy of the U.S. Geological Survey. Sea floor: ETOPO1, U.S. National Oceanic and Atmospheric Administration. Set in Newsreader and Funnel Sans.',
    ],
  },
};

const tr: Copy = {
  title: 'Yanlış Doğru Cetveli',
  subject: 'Beş ünlü yanlış, yapıldıkları gibi',
  running: 'Yanlış Doğru Cetveli',
  erratum: 'Düzeltme',
  outline: [
    'Kapak',
    '2  Satürn’ün kulakları var',
    '3  Boğaz tek yöne akar',
    '5  “Dord” yoğunluk demektir',
    '4  Baş, kuyruğun ucundadır',
    '6  Burada bir ada var',
    '112  Haşlanmış yumurta',
    '7  Yanlış doğru cetveli',
  ],
  cover: {
    title: ['Yalnış', 'Doğru Cetveli'],
    stamp: ['DÜZELTİ NÜSHASI', 'PROVA'],
    line: ['Beş ünlü yanlış,', 'yapıldıkları gibi'],
    list: [
      ['1610', 'Satürn’ün kulakları var', '2'],
      ['1679', 'Boğaz tek yöne akar', '3'],
      ['1869', 'Baş, kuyruğun ucundadır', '4'],
      ['1934', '“Dord” yoğunluk demektir', '5'],
      ['2012', 'Burada bir ada var', '6'],
    ],
  },
  saturn: {
    year: '1610',
    head: 'Satürn’ün kulakları var',
    deck: 'Avrupa’nın en keskin gözleri elli yıla yakın bir süre tam olarak gördüklerini çizdi. Orada olan başkaydı.',
    body: [
      'Galileo 1610 Temmuzunda teleskobunu Satürn’e çevirdi ve bir yerine üç cisim gördü: ortada büyüğü, iki yanında ona değdi değecek iki küçük. Buluşunu hem sahiplenmek hem saklamak için otuz yedi karışık harf yayımladı. Kepler bekleyemedi, harflerden aşağı yukarı Latince bir dize çıkardı ve Mars’ın iki uydusu olduğunu ilan etti. Okuması yanlıştı. Söylediği ise doğruydu; ama bunu 1877’ye kadar kimse bilemezdi.',
      '1612’de Satürn’ün yanındakiler ortadan kayboldu. Galileo sordu: Satürn kendi çocuklarını mı yuttu? 1616’da geri geldiler, bu kez iki kulp biçiminde. Başkaları boynuz, kol, taç çizdi. Sonunda Christiaan Huygens bunların hepsinin tek bir şey olabileceğini gördü: gezegene hiçbir yerde değmeyen, Güneş’in çevresinde eğik dolanan yassı bir halka.',
      'Halka bugün de kaybolur. Aşağı yukarı on beş yılda bir bize kenarını döner, o zaman hiçbir teleskobun göstermeyeceği kadar incedir. Son kez 23 Mart 2025’te oldu.',
    ],
    figures: [
      ['Galileo, 1610', 'Üç cisim'],
      ['Galileo, 1612', 'Tek başına'],
      ['Galileo, 1616', 'Kulplu'],
      ['Hevelius, 1656', 'Boynuzlu'],
      ['Wren, 1658', 'Taçlı'],
      ['Huygens, 1659', 'Halkalı'],
    ],
    table: 'Halka, içten dışa',
    tableNote: 'Gezegenin merkezinden kilometre olarak',
    rows: [
      ['Satürn’ün kendisi', '60.268'],
      ['C halkası başlar', '74.658'],
      ['B halkası başlar', '92.000'],
      ['Cassini Boşluğu', '117.580'],
      ['A halkası başlar', '122.170'],
      ['A halkası biter', '136.775'],
    ],
    letters: 'Galileo’nun harfleri ve sakladıkları',
    solved: 'En yüksek gezegeni üçlü gözledim.',
    foot: '“Kulak” yerine “halka” okunacak. Altı şeklin sonuncusu, Huygens’inki, hâlâ halkasız.',
  },
  strait: {
    year: '1679',
    head: 'Boğaz tek yöne akar',
    body: [
      'Kıyıda duran herkes görür. Su Karadeniz’den Marmara’ya, güneye akar; hızı üç mili bulur, geçer. Kuzeye çıkan kayık akıntıya karşı koymaz, koy koy dolaşır.',
      'Luigi Ferdinando Marsigli 1679’da yirmi bir yaşındaydı, İstanbul’a yeni gelmişti. Balıkçılardan, derine salınan ağın ters yöne sürüklendiğini duydu. Ucuna ağırlık bağladığı bir ipe mantar parçaları dizdi, aşağı inerken gözden yitmesinler diye beyaza boyadı. Üstteki mantarlar güneye savruldu. Alttakiler geri döndü, Karadeniz’e doğru.',
      'Nedenini de ikiye bölünmüş bir su kutusuyla gösterdi. Tuzlu su ağırdır, tatlının altına süzülür. Karadeniz, Akdeniz’in yarısı kadar tuzludur. Bu yüzden biri üstten, öbürü alttan, ikisi de birbirine akar.',
    ],
    facts: 'Rakamlarla Boğaz',
    rows: [
      ['Uzunluğu', '31 km kadar'],
      ['En dar yeri', '700 m kadar'],
      ['En derin yeri', '110 m kadar'],
      ['Tuz, üstte ve altta', '18 ve 37 g/kg'],
    ],
    blackSea: 'KARADENİZ',
    marmara: 'MARMARA',
    horn: 'Haliç',
    north: 'Karadeniz',
    south: 'Marmara',
    light: 'hafif su, güneye',
    heavy: 'ağır su',
    depth: 'Kandilli, 110 m',
    sill: 'güney eşiği, 34 m',
    corks: 'Marsigli’nin ipi',
    caption: 'Boğaz’ın boyuna kesiti. Derinlik elli kat kadar büyütülmüştür.',
    foot: '“Tek akıntı” yerine “iki akıntı” okunacak. Alttakinin oku henüz çizilmedi.',
  },
  fossil: {
    year: '1869',
    head: 'Baş, kuyruğun ucundadır',
    deck: 'On metrelik bir deniz sürüngeni, özenle ve tersinden bir araya getirildi.',
    body: [
      '1868 baharında Philadelphia’ya, Edward Drinker Cope’un adresine sandıklar dolusu kemik geldi. Onları Kansas’ın batısında askerî hekim Theophilus Turner çıkarmıştı. Cope hayvana Elasmosaurus adını verdi, sonra biçimini düşündü. Omurganın bir ucu kısa, öbür ucu alabildiğine uzundu. Kertenkelenin kuyruğu uzun olur. O da öyle yaptı, kafatasını kısa uca koydu, levhayı da bastırdı.',
      'Joseph Leidy 1870 Martında, Philadelphia’daki Akademi’de fark ettiğini söyledi: hayvan ters duruyordu. Uzun uç boyundu ve içinde yetmiş iki kemik vardı. Cope düzeltilmiş bir levha bastırdı, ilkinin bütün nüshalarını geri satın almaya kalktı. Hepsini toplayamadı.',
    ],
    counts: 'Boyundaki kemikler',
    rows: [
      ['Siz', 7, '7'],
      ['Zürafa', 7, '7'],
      ['Kuğu', 23, '23'],
      ['Elasmosaurus', 72, '72'],
    ],
    parts: { shoulder: 'omuz', paddle: 'ön yüzgeç', first: '72.' },
    foot: '“Kuyruk” yerine “boyun” okunacak. Kafatası yerine tutturulmadı.',
  },
  dord: {
    year: '1934',
    head: '“Dord” yoğunluk demektir',
    body: [
      'Webster’s New International sözlüğünün kimya editörü Austin M. Patterson 31 Temmuz 1931’de kısaltmalar bölümü için bir fiş yolladı. Fişte büyük ya da küçük d harfinin yoğunluk anlamına gelebileceği yazıyordu. Fiş yanlış yığına, sözcüklerin arasına düştü. “D or d” orada, harfleri aralıklı dizilmiş bir madde başına benziyordu; öyle de okundu.',
      'Dord’a bir okunuş, bir de sözcük türü verildi. 1934’te 771. sayfada, Dorcopsis ile doré arasında yerini aldı. Beş yıl orada durdu. 28 Şubat 1939’da bir editör, bu tek sözcüğün hiçbir yerden gelmediğini fark etti: kökeni yazılmamıştı.',
    ],
    slip: ['D or d, cont./density'],
    slipNote: 'Fişin aslında yazan',
    quote: '“Yazık oldu galiba; dord neden yoğunluk demek olmasın ki?”',
    by: 'Philip B. Gove, sözlüğün sonraki editörlerinden, 1954',
    guide: ['dorado', 'dotage'],
    entries: [
      {
        word: 'do·ra′do',
        kind: 'i.',
        means:
          'Yanları altın rengi, hızlı bir açık deniz balığı; rengi sudan çıkınca dakikalar içinde söner.',
      },
      {
        word: 'Do·ra′do',
        kind: 'i.',
        means:
          'Astr. Güney göğünde Kılıçbalığı takımyıldızı; Büyük Macellan Bulutu’nun çoğu buradadır.',
        cut: ['dorado', 'Dorado, beş ana yıldızıyla'],
      },
      { word: 'dor′bee′tle', kind: 'i.', means: 'Akşam alacasında vızıldayarak uçan bir böcek.' },
      {
        word: 'dor′cas',
        kind: 'i.',
        means: 'Büyük Sahra’nın küçük ceylanı; boyu bir masa kadardır.',
      },
      { word: 'Dor·cop′sis', kind: 'i.', means: 'Zool. Yeni Gine’nin orman valabileri.' },
      { word: 'dord', say: '(dôrd)', kind: 'i.', means: 'Fizik ve Kim. Yoğunluk.' },
      {
        word: 'do·ré′',
        say: '(dô·rā′)',
        kind: 's.',
        means: 'Altın yaldızlı. Gümüş için: içinde biraz altın bulunan.',
      },
      { word: 'dor′hawk′', kind: 'i.', means: 'Çobanaldatan; akşam alacasında dorbeetle avlar.' },
      { word: 'Do′ri·an', kind: 's.', means: 'Eski Yunan halklarından Dorlarla ilgili.' },
      {
        word: 'Dor′ic',
        kind: 's.',
        means:
          'Mim. Yunan düzenlerinin en eskisi ve en yalını: kaidesiz, yivli bir gövde, bir yastık, bir tabla.',
        cut: ['doric', 'Dor düzeni. Gövdede yirmi yiv'],
      },
      { word: 'dor′king', kind: 'i.', means: 'Beş parmaklı bir tavuk; öbür tavuklarınki dörttür.' },
      {
        word: 'dor′mant',
        kind: 's.',
        means: 'Uyuyan ya da uyur gibi duran; pencere için bkz. dormer.',
      },
      {
        word: 'dor′mer',
        kind: 'i.',
        means: 'Eğik çatıda dik duran pencere; eskiden yatak odasının penceresi.',
        cut: ['dormer', 'Dormer, arduvaz çatıda'],
      },
      {
        word: 'dor′mouse′',
        kind: 'i.',
        means: 'Yılın yarısını uyuyarak geçirebilen kemirgen, yediuyur. Fare değildir.',
      },
      { word: 'dor′sal', kind: 's.', means: 'Sırtla ilgili, sırtta bulunan. Karşıtı: ventral.' },
      {
        word: 'do′ry',
        kind: 'i.',
        means: 'Altı düz, yanları açılan kayık. Oturakları çıkarılınca bardak gibi iç içe dizilir.',
        cut: ['dory', 'Dory'],
      },
      {
        word: 'do′ry',
        kind: 'i.',
        means: 'İki yanında birer koyu benek taşıyan yassı balık; dülger.',
      },
      { word: 'dos′age', kind: 'i.', means: 'İlacın ne kadar ve ne sıklıkta alınacağı.' },
      { word: 'dose', kind: 'i.', means: 'Bir ilacın bir kerede alınan miktarı; doz.' },
      {
        word: 'dos′si·er′',
        kind: 'i.',
        means: 'Bir kişiyle ya da konuyla ilgili kâğıtlar; dosya.',
      },
      {
        word: 'dost',
        kind: 'f.',
        means: 'Eski İngilizcede “edersin”. Türkçedeki dostla ilgisi yoktur.',
      },
      {
        word: 'dot',
        kind: 'i.',
        means: 'Küçük yuvarlak im; nokta.',
        cut: ['dot', 'Nokta, gerçek boyutunda'],
      },
      { word: 'dot′age', kind: 'i.', means: 'Aşırı düşkünlük; bir de bunaklık.' },
    ],
    foot: '“Dord” yerine “D or d” okunacak. Sözcük hâlâ sütunda duruyor.',
  },
  coral: {
    year: '2012',
    head: ['Burada bir', 'ada var'],
    body: [
      'Sandy Adası, Mercan Denizi’nde, Avustralya ile Yeni Kaledonya arasındaydı; boyu yirmi dört, eni beş kilometre. 1876’da balina gemisi Velocity bildirdi, İngiliz Amiralliği haritasına koydu, sonra her harita onu bir öncekinden aldı.',
      'Araştırma gemisi Southern Surveyor 2012 Kasımında gidip baktı. Ada yoktu. Sığlık da yoktu. Denizin derinliği 1.300 metreden fazlaydı. Gemideki bilim insanları adaya bir ölüm ilanı yayımladı.',
      'Bu pafta, deniz tabanının 2009’da yayımlanmış açık bir modelinden çizildi. Ada hâlâ oradaydı. Derinliklerden biz çıkardık, kıyısını verideki yerinde mürekkeple bıraktık.',
    ],
    dates: [
      ['1876', 'Velocity bildirdi'],
      ['1908', 'Amirallik haritasına girdi'],
      ['1970’ler', 'Fransız haritalarından çıktı'],
      ['2012', 'Yokluğu keşfedildi'],
      ['2013', 'Eos dergisinde ölüm ilanı'],
    ],
    places: {
      sea: 'MERCAN DENİZİ',
      reef: 'Chesterfield Resifleri',
      reef2: 'Bellona Resifleri',
      land: 'Yeni Kaledonya',
      basin: 'Yeni Kaledonya Havzası',
    },
    note: 'Derinlikler metredir, onluğa yuvarlanmıştır.',
    scale: '100 km',
    foot: '“Kara” yerine “su” okunacak, hem de bol su. Ada yalnızca mürekkep.',
  },
  stray: {
    chapter: 'Kahvaltı',
    head: ['Haşlanmış', 'yumurta'],
    body: [
      'Buzdolabından çıkar çıkmaz kaynayan suya. Süre o anda başlar. Sonra soğuk suya, yoksa içten içe pişmeyi sürdürür.',
      'Süreler deniz kıyısında, iri bir yumurta içindir. Dağda su daha düşük sıcaklıkta kaynar, yumurta daha uzun ister.',
    ],
    minutes: [
      ['5', 'rafadan'],
      ['7', 'kayısı'],
      ['9', 'toparlanmış'],
      ['12', 'katı'],
    ],
    minute: 'Dakika',
  },
  slip: {
    head: 'Yanlış Doğru Cetveli',
    deck: 'Matbaacının, iş işten geçtikten sonra kitabın arasına koyduğu kâğıt.',
    columns: ['Sayfa', 'Yanlış', 'Doğru'],
    done: 'Oldu',
    rows: [
      ['Kapak', 'Yalnış', 'Yanlış'],
      ['Kapak', 'sola dolanan kabuk', 'sağa dolanan, aşağıdaki gibi'],
      ['2', 'kulak', 'halka'],
      ['3', 'tek yöne', 'iki yöne, biri üstte biri altta'],
      ['4', 'kuyruğun ucunda', 'boynun ucunda'],
      ['5', 'dord', 'D or d'],
      ['5, 4', 'bu sırayla ciltlenmiş', '4, 5. Ciltçiye söylendi'],
      ['6', 'bir ada', '1.300 metre su'],
    ],
    yours: 've sizin bulup bizim göremediğimiz:',
    marks: 'Düzeltmenin kenara koyduğu işaretler',
    signs: [
      'ekle',
      'çıkar',
      'yer değiştir',
      'bitiştir',
      'ara aç',
      'paragraf yap',
      'sürdür',
      'kalsın',
    ],
    right:
      'Kapaktaki kabuk, doğru yönde. Rembrandt aynı kabuğu 1650’de kazıdı, aynı yanlışı yaptı: levhaya çizilen, kâğıda ters çıkar.',
    by: 'Düzelten',
    date: 'Tarih',
    colophon: [
      'Çizimler kopya değil, hesap işidir: kabuk bir büyüme yasasından, Satürn ölçülmüş halkalarından, haritalar açık arazi verisinden.',
      'Yükseklikler: SRTM, ABD Jeoloji Araştırmaları Kurumu. Deniz tabanı: ETOPO1, ABD Ulusal Okyanus ve Atmosfer Dairesi. Yazı: Newsreader ve Funnel Sans.',
    ],
  },
};

export const COPY: Record<Locale, Copy> = { en, tr };
