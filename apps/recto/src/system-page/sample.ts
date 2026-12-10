/**
 * A sample contract page drawn into a canvas, as PDFium would render a real one, so the glass
 * has something to refract: two pages of the prototype's Turkish contract, with a highlight and
 * a pen circle. It is document content, not interface text, so it is not translated. Page units:
 * 1000 wide, 1414.2 tall (A4); type at 1/52 of the width.
 */
export const PW = 1000;
export const PH = 1414.2;
export const PAGES = 12;
export const FILE = 'Hizmet Sözleşmesi 2026';

const FS = PW / 52;
const LH = FS * 1.55;
const PADX = 6.4 * FS;
const PADT = 5.6 * FS;
const PADB = 3.2 * FS;
const CW = PW - 2 * PADX;
const SERIF =
  '"Iowan Old Style", "Charter", "Bitstream Charter", Georgia, "Liberation Serif", "Times New Roman", serif';
/** The page's own colours (a printed document), not interface tokens. */
const INK = '#1c1f24';
const INK2 = '#6b707a';
const RULE = '#d5d8de';
/** The marks' colours: the prototype's yellow highlighter and red pen. */
const HIGHLIGHT = '#ffd84d';
const RED = '#cf3a2c';

interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  id?: string;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const font = (r: { bold?: boolean; italic?: boolean }, size = FS) =>
  `${r.italic ? 'italic ' : ''}${r.bold ? 700 : 400} ${size}px ${SERIF}`;

class Writer {
  y = PADT;
  readonly spans: Record<string, Box[]> = {};
  private readonly bottom = PH - PADB - FS * 2.4;
  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  /** A justified paragraph; the last line ragged. */
  para(runs: Run[], opts: { justify?: boolean } = {}): void {
    const ctx = this.ctx;
    const words: { text: string; run: Run; w: number; glue: boolean }[] = [];
    let open = true;
    for (const run of runs) {
      ctx.font = font(run);
      let glue = !open && !/^\s/.test(run.text) && words.length > 0;
      open = /\s$/.test(run.text);
      for (const part of run.text.split(/(\s+)/)) {
        if (part === '') continue;
        if (/^\s+$/.test(part)) {
          glue = false;
          continue;
        }
        words.push({ text: part, run, w: ctx.measureText(part).width, glue });
        glue = true;
      }
    }
    ctx.font = font({});
    const space = ctx.measureText(' ').width;
    // Glued words (a run boundary inside a word) break as one unit.
    const units: (typeof words)[] = [];
    for (const w of words) {
      const last = units[units.length - 1];
      if (w.glue && last) last.push(w);
      else units.push([w]);
    }
    const uw = (u: typeof words) => u.reduce((a, w) => a + w.w, 0);
    const lines: (typeof words)[][] = [];
    let line: (typeof words)[] = [];
    let lw = 0;
    for (const u of units) {
      const add = (line.length ? space : 0) + uw(u);
      if (line.length && lw + add > CW) {
        lines.push(line);
        line = [u];
        lw = uw(u);
      } else {
        line.push(u);
        lw += add;
      }
    }
    if (line.length) lines.push(line);
    lines.forEach((ln, li) => {
      if (this.y + LH > this.bottom) return;
      const natural = ln.reduce((a, u) => a + uw(u), 0);
      const gaps = ln.length - 1;
      const last = li === lines.length - 1;
      const gap = opts.justify !== false && !last && gaps > 0 ? (CW - natural) / gaps : space;
      let x = PADX;
      for (const u of ln) {
        for (const w of u) {
          ctx.font = font(w.run);
          ctx.fillStyle = INK;
          ctx.fillText(w.text, x, this.y + LH * 0.72);
          if (w.run.id) {
            (this.spans[w.run.id] ??= []).push({ x, y: this.y + LH * 0.12, w: w.w, h: LH * 0.8 });
          }
          x += w.w;
        }
        x += gap;
      }
      this.y += LH;
    });
    this.y += FS * 0.75;
  }

  heading(text: string): void {
    const ctx = this.ctx;
    const size = FS * 0.92;
    ctx.font = font({ bold: true }, size);
    ctx.letterSpacing = `${size * 0.05}px`;
    ctx.fillStyle = INK;
    ctx.fillText(text, PADX, this.y + LH * 0.72);
    ctx.letterSpacing = '0px';
    this.y += LH + FS * 0.9 - (LH - size * 1.3);
  }

  rule(y: number, colour = RULE, width = 1.2): void {
    this.ctx.fillStyle = colour;
    this.ctx.fillRect(PADX, y, CW, width);
  }
}

function header(ctx: CanvasRenderingContext2D, w: Writer): void {
  const size = FS * 0.7;
  ctx.font = font({}, size);
  ctx.letterSpacing = `${size * 0.08}px`;
  ctx.fillStyle = INK2;
  ctx.fillText('HİZMET SÖZLEŞMESİ', PADX, w.y + size);
  ctx.textAlign = 'right';
  ctx.fillText('NO. KY-2026/118', PW - PADX, w.y + size);
  ctx.textAlign = 'left';
  ctx.letterSpacing = '0px';
  w.y += size * 2.2;
  w.rule(w.y);
  w.y += FS * 2.6;
}

function footer(ctx: CanvasRenderingContext2D, n: number): void {
  const size = FS * 0.72;
  const y = PH - PADB;
  ctx.font = font({}, size);
  ctx.fillStyle = INK2;
  ctx.fillText('Paraf', PADX, y);
  const pw = ctx.measureText('Paraf').width;
  ctx.fillStyle = RULE;
  ctx.fillRect(PADX + pw + size * 0.4, y + 2, size * 4.5, 1.2);
  ctx.fillRect(PADX + pw + size * 0.4 + size * 5.1, y + 2, size * 4.5, 1.2);
  ctx.fillStyle = INK2;
  ctx.textAlign = 'right';
  ctx.fillText(`${n} / ${PAGES}`, PW - PADX, y);
  ctx.textAlign = 'left';
}

function signatures(ctx: CanvasRenderingContext2D, w: Writer): void {
  w.y += FS * 2.6;
  const col = (CW - FS * 3.2) / 2;
  const top = w.y + FS * 2.6;
  for (const [i, who, org] of [
    [0, 'İşveren', 'Kuzey Yapı A.Ş.'],
    [1, 'Yüklenici', 'Atölye Mimarlık Ltd. Şti.'],
  ] as const) {
    const x = PADX + i * (col + FS * 3.2);
    ctx.fillStyle = INK;
    ctx.fillRect(x, top, col, 1.2);
    ctx.font = font({ bold: true }, FS * 0.9);
    ctx.fillText(who, x, top + FS * 1.6);
    ctx.font = font({}, FS * 0.85);
    ctx.fillStyle = INK2;
    ctx.fillText(org, x, top + FS * 2.9);
  }
  w.y = top + FS * 5.8;
}

function payTable(ctx: CanvasRenderingContext2D, w: Writer): void {
  const size = FS * 0.9;
  const rows: [string, string, string, string][] = [
    ['1', 'Avan proje ve ön çizimler', '15.01.2027', '46.000,00'],
    ['2', 'Uygulama projesi', '12.03.2027', '64.400,00'],
    ['3', 'Detay paftaları ve metraj', '30.04.2027', '46.000,00'],
    ['4', 'Şantiye danışmanlığı', '30.06.2027', '27.600,00'],
  ];
  const c0 = PADX;
  const c1 = PADX + size * 3.6;
  const c2 = PADX + CW * 0.57;
  const c3 = PW - PADX;
  const rh = size * 2.25;
  const cells = (cols: string[], y: number) => {
    ctx.fillText(cols[0] ?? '', c0, y);
    ctx.fillText(cols[1] ?? '', c1, y);
    ctx.fillText(cols[2] ?? '', c2, y);
    ctx.textAlign = 'right';
    ctx.fillText(cols[3] ?? '', c3, y);
    ctx.textAlign = 'left';
  };
  w.y += FS * 0.35;
  w.rule(w.y, INK, 1.4);
  ctx.font = font({ bold: true }, size * 0.92);
  ctx.fillStyle = INK;
  cells(['Aşama', 'Kapsam', 'Teslim', 'Tutar (TL)'], w.y + rh * 0.64);
  w.y += rh;
  w.rule(w.y, INK, 1.4);
  for (const r of rows) {
    ctx.font = font({}, size);
    ctx.fillStyle = INK;
    cells(r, w.y + rh * 0.64);
    w.y += rh;
    w.rule(w.y);
  }
  ctx.font = font({ bold: true }, size);
  ctx.fillStyle = INK;
  cells(['', 'Toplam', '', '184.000,00'], w.y + rh * 0.66);
  const tw = ctx.measureText('184.000,00').width;
  w.spans.total = [{ x: c3 - tw, y: w.y + rh * 0.16, w: tw, h: rh * 0.68 }];
  w.y += rh;
  w.rule(w.y, INK, 1.4);
  w.y += FS * 1.4;
}

const P = {
  devir:
    'Taraflardan biri, diğer tarafın yazılı onayı olmaksızın bu Sözleşmeden doğan hak ve yükümlülüklerini kısmen veya tamamen üçüncü kişilere devredemez.',
  fesih:
    'Fesih hâlinde Yüklenici, fesih tarihine kadar fiilen tamamladığı ve İşverence kabul edilen çalışmaların bedelini talep etme hakkını saklı tutar.',
  gecersiz:
    'Sözleşmenin herhangi bir hükmünün geçersiz sayılması, diğer hükümlerin geçerliliğini etkilemez. Taraflar, geçersiz hükmün yerine amacına en yakın geçerli hükmü koymak için iyi niyetle müzakere eder.',
  fikri:
    'Yüklenici tarafından hazırlanan proje, çizim ve raporlar üzerindeki fikrî haklar, bedelin tamamının ödenmesiyle birlikte Sözleşmede belirtilen kullanım amacıyla sınırlı olarak İşverene devredilmiş sayılır.',
};

/** Draws page `n` (3 or 4) into `ctx` scaled so 1000 units fill `pxWidth`, with its marks. */
export function drawPage(ctx: CanvasRenderingContext2D, n: 3 | 4, pxWidth: number): void {
  const s = pxWidth / PW;
  ctx.setTransform(s, 0, 0, s, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PW, PH);
  ctx.textBaseline = 'alphabetic';
  const w = new Writer(ctx);
  header(ctx, w);
  if (n === 3) {
    w.heading('4. ÜCRET VE ÖDEME KOŞULLARI');
    w.para([
      { text: '4.1. ', bold: true },
      {
        text: 'İşveren, işbu Sözleşme kapsamında verilecek hizmetler karşılığında Yükleniciye toplam 184.000,00 TL (yüz seksen dört bin Türk lirası) artı KDV ödemeyi kabul eder. Bu bedel, Ek-1’de tanımlanan iş kalemlerinin tamamını kapsar.',
      },
    ]);
    w.para([
      { text: '4.2. ', bold: true },
      {
        text: 'Ödemeler aşağıdaki plana göre, ilgili aşamanın İşveren tarafından yazılı olarak onaylanmasından itibaren ',
      },
      { text: '30 gün içinde', id: 'hl' },
      { text: ' Yüklenicinin bildirdiği banka hesabına yapılır.' },
    ]);
    payTable(ctx, w);
    w.para([
      { text: '4.3. ', bold: true },
      {
        text: 'Ödemenin gecikmesi hâlinde Yüklenici, gecikilen her gün için ödenmeyen tutarın binde biri oranında gecikme bedeli talep edebilir; ancak toplam gecikme bedeli ilgili aşama tutarının yüzde onunu geçemez.',
      },
    ]);
    w.para([
      { text: '4.4. ', bold: true },
      {
        text: 'Fiyatlar Sözleşme süresince sabittir. Kapsam dışı ek işler ancak Tarafların yazılı mutabakatıyla ve ayrıca fiyatlandırılarak yapılır.',
      },
    ]);
    w.y += FS * 0.6;
    w.para(
      [
        {
          text: 'Taraflar, 4. maddeyi ayrıca okuduklarını, müzakere ettiklerini ve kabul ettiklerini beyan eder.',
          italic: true,
        },
      ],
      { justify: false },
    );
    signatures(ctx, w);
    w.heading('5. GİZLİLİK');
    w.para([
      { text: '5.1. ', bold: true },
      {
        text: 'Taraflar, Sözleşmenin müzakeresi ve ifası sırasında birbirleri hakkında edindikleri ticari, teknik ve mali bilgileri gizli tutar; bu bilgileri Sözleşmenin amacı dışında kullanamaz ve üçüncü kişilerle paylaşamaz.',
      },
    ]);
  } else {
    w.para([{ text: P.fesih }]);
    w.para([{ text: P.gecersiz }]);
    w.heading('6. FİKRÎ HAKLAR');
    w.para([{ text: '6.1. ', bold: true }, { text: P.fikri }]);
    w.para([{ text: '6.2. ', bold: true }, { text: P.devir }]);
    w.para([{ text: '6.3. ', bold: true }, { text: P.gecersiz }]);
  }
  footer(ctx, n);
  if (n === 3) drawMarks(ctx, w.spans);
}

/** The prototype's two marks on page 3: a highlight over "30 gün içinde", a circle round the total. */
function drawMarks(ctx: CanvasRenderingContext2D, spans: Record<string, Box[]>): void {
  for (const b of spans.hl ?? []) {
    const x0 = b.x - 3;
    const x1 = b.x + b.w + 3;
    const yc = b.y + b.h * 0.52;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = HIGHLIGHT;
    ctx.lineWidth = b.h * 0.95;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const x = x0 + (x1 - x0) * t;
      const y = yc + 0.8 - 1.6 * t + Math.sin(t * 5) * 0.5;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }
  const t = spans.total?.[0];
  if (!t) return;
  const cx = t.x + t.w / 2 + 2;
  const cy = t.y + t.h / 2 + 1;
  const rx = t.w / 2 + 16;
  const ry = t.h / 2 + 10;
  ctx.strokeStyle = RED;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const N = 72;
  for (let i = 0; i <= N; i++) {
    const sN = i / N;
    const a = -2.5 + sN * Math.PI * 2 * 1.13;
    const g = 1 + 0.05 * Math.sin(a * 1.7 + 0.9) + 0.025 * Math.sin(a * 3.1) + sN * 0.11;
    const x = rx * g * Math.cos(a);
    const y = ry * g * Math.sin(a);
    const px = cx + x * Math.cos(-0.07) - y * Math.sin(-0.07);
    const py = cy + x * Math.sin(-0.07) + y * Math.cos(-0.07);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}
