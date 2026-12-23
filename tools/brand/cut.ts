/**
 * Makes everything of the films: `cut.ts stage` writes the stage page (one file with its films
 * inside, and the same page with its films beside it, for a server); `cut.ts readme` the README's
 * loop. Needs an ffmpeg with libvpx-vp9 and libwebp_anim.
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { ffmpeg, LOSSLESS, type Recorder } from './hand.ts';
import { OUT, out, ROOT } from './lib.ts';
import { take } from './take.ts';

const mb = (file: string) => `${(statSync(file).size / 1e6).toFixed(2)} MB`;
const films = join(OUT, 'films');

const bt709 = (width: number) =>
  [
    ['-vf', `scale=${width}:-2:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p`],
    ['-colorspace', 'bt709'],
    ['-color_primaries', 'bt709'],
    ['-color_trc', 'bt709'],
    ['-color_range', 'tv'],
  ].flat();
/** VP9 where it plays, H.264 beside it for the browsers without it. */
const CODECS = {
  webm: '-c:v libvpx-vp9 -crf 37 -b:v 0 -row-mt 1 -cpu-used 2 -g 600'.split(' '),
  mp4: '-c:v libx264 -crf 21 -preset slow -movflags +faststart'.split(' '),
} as const;

/**
 * How the take is written: whole; `-pull`, its small twin that is shown while it is pulled, since a
 * picture this size is found three times as fast (more keyframes were not faster, only heavier); and
 * `-narrow` for phones, as small as the engravings' lines stay clean. A keyframe a second.
 */
const HELD = {
  '': { width: 1600, webm: 41, mp4: 25 },
  '-pull': { width: 960, webm: 45, mp4: 29 },
  '-narrow': { width: 720, webm: 46, mp4: 29 },
} as const;

/** The take's picture when it stands still: the drop over Saturn's rings, s into that beat. */
const POSTER = { beat: 'ring', at: 1.1 };
interface Take {
  length: number;
  poster: number;
  tools: { t: number; id: string }[];
  cuts: { t: number; focus: readonly number[] }[];
}

/**
 * Joins the beats of a take as its camera cut them, and says when what happens in it. The narrow one
 * is cut 5 by 7 round what each shot is about, so that a phone is not sent what it would not show;
 * its cover is filmed from further off (`film.ts far`), so that the word on it is whole.
 */
function joinTake(id: string, narrow = false): Take | undefined {
  const film: Take = { length: 0, poster: 0, tools: [], cuts: [] };
  const inputs: string[] = [];
  const parts: string[] = [];
  let newest = 0;
  for (const { name } of take) {
    const far = join(films, `far-${name}-${id}`);
    const cover = narrow && existsSync(`${far}.json`);
    const file = cover ? far : join(films, `take-${name}-${id}`);
    if (!existsSync(`${file}.json`)) continue;
    newest = Math.max(newest, statSync(`${file}.json`).mtimeMs);
    const beat = JSON.parse(readFileSync(`${file}.json`, 'utf8')) as Pick<
      Recorder,
      'cuts' | 'tools' | 'gaps'
    >;
    // Whole pictures, so that the parts add up to what is said of them.
    const at = (ms: number) => Math.round((ms / 1000) * 30) / 30;
    const long = at(Number(readFileSync(`${file}.mkv.txt`, 'utf8')) * 1000);
    if (name === POSTER.beat) film.poster = film.length + POSTER.at;
    const gaps = beat.gaps.map(({ from, to }) => ({ from: at(from), to: Math.min(long, at(to)) }));
    /** Where the moment `t` of the beat falls in the film. */
    const place = (t: number) =>
      film.length + t - gaps.reduce((sum, g) => sum + Math.max(0, Math.min(t, g.to) - g.from), 0);
    for (const { t, id } of beat.tools) film.tools.push({ t: place(at(t)), id });
    beat.cuts.forEach(({ t, crop, focus: [fx, fy], phone }, i) => {
      const whole = narrow && phone !== undefined;
      const [x, y, w] = whole ? [0, 0, 1120] : crop;
      const x0 = cover ? 0.5 : whole ? phone : fx;
      const left = Math.round(Math.min(886, Math.max(0, x0 * 1600 - 357)) / 2) * 2;
      const from = i === 0 ? 0 : at(t);
      const to = beat.cuts[i + 1] ? at(beat.cuts[i + 1]?.t ?? 0) : long;
      const shown = gaps
        .filter((g) => g.to > from && g.from < to)
        .reduce(
          (left, g) =>
            left.flatMap(([a, b]) => [
              [a, Math.min(b, g.from)] as const,
              [Math.max(a, g.to), b] as const,
            ]),
          [[from, to] as const],
        )
        .filter(([a, b]) => b - a > 0.01);
      for (const [a, b] of shown) {
        film.cuts.push({ t: place(a), focus: [x0, fy] });
        parts.push(
          `[${inputs.length / 2}]trim=${a}:${b},setpts=PTS-STARTPTS,crop=${w * 2}:${w * 1.25}:${x * 2}:${y * 2},scale=1600:1000:flags=lanczos,setsar=1${narrow ? `,crop=714:1000:${left}:0` : ''}[p${parts.length}]`,
        );
      }
    });
    inputs.push('-i', `${file}.mkv`);
    film.length = place(long);
  }
  if (!parts.length) return undefined;
  const file = join(films, `take-${id}${narrow ? '-narrow' : ''}.mkv`);
  if (existsSync(file) && statSync(file).mtimeMs > newest) return film;
  const joined = `${parts.join(';')};${parts.map((_, i) => `[p${i}]`).join('')}concat=n=${parts.length},fps=30`;
  ffmpeg(...inputs, '-filter_complex', joined, ...LOSSLESS, file);
  return film;
}

/** The films, for the page and beside it. Those already cut from the same take are left. */
function encode(): { takes: Record<string, Take>; names: string[]; poster: string } {
  const takes: Record<string, Take> = {};
  for (const id of ['en-light', 'en-night', 'tr-light', 'tr-night']) {
    const film = joinTake(id);
    const narrow = joinTake(id, true);
    if (film) takes[`take-${id}`] = film;
    if (narrow) takes[`take-${id}-narrow`] = narrow;
  }
  const [first] = Object.keys(takes);
  if (!first) throw new Error('no beat of the take is filmed');
  const poster = out('out/stage/films/take.webp');
  const still = ['-frames:v', '1', '-c:v', 'libwebp', '-quality', '84'];
  ffmpeg('-ss', String(takes[first]?.poster), '-i', join(films, `${first}.mkv`), ...still, poster);
  const names = readdirSync(films)
    .filter((f) =>
      /^(?!take-)[a-z]+-(en|tr)-(light|night)\.mkv$|^take-(en|tr)-[\w-]+\.mkv$/.test(f),
    )
    .map((f) => f.slice(0, -4));
  const written: string[] = [];
  for (const name of names) {
    const narrow = name.endsWith('-narrow');
    const kinds = !name.startsWith('take-')
      ? [undefined]
      : narrow
        ? (['-narrow'] as const)
        : (['', '-pull'] as const);
    for (const held of kinds) {
      const id = held === '-pull' ? `${name}-pull` : name;
      written.push(id);
      for (const [kind, codec] of Object.entries(CODECS)) {
        const file = out('out/stage/films', `${id}.${kind}`);
        const film = join(films, `${name}.mkv`);
        if (existsSync(file) && statSync(file).mtimeMs > statSync(film).mtimeMs) continue;
        const how = held === undefined ? undefined : HELD[held];
        const more = how
          ? [
              ...['-g', '30', '-crf', String(how[kind as keyof typeof CODECS])],
              ...(kind === 'mp4' ? ['-bf', '0'] : []),
            ]
          : [];
        // Under its own name only when whole: a run that is stopped goes on where it was.
        const half = out('out/stage', `half.${kind}`);
        ffmpeg('-i', film, ...bt709(how?.width ?? 1600), ...codec, ...more, half);
        renameSync(half, file);
        console.log(id, kind, mb(file));
      }
    }
  }
  return { takes, names: written, poster };
}

const brief = (what: unknown) =>
  JSON.stringify(what, (_, v: unknown) =>
    typeof v === 'number' ? Math.round(v * 1000) / 1000 : v,
  );

function stage(): void {
  const { takes, names, poster } = encode();
  const b64 = (file: string) => readFileSync(file).toString('base64');
  const face = (family: string, file: string, more: string) =>
    `@font-face{font-family:'${family}';${more};src:url(data:font/${file.endsWith('ttf') ? 'ttf' : 'woff2'};base64,${b64(join(ROOT, file))})}`;
  const fonts = [
    face('Newsreader', 'tools/fixtures/errata/fonts/Display-Regular.ttf', 'font-weight:400'),
    face(
      'Newsreader',
      'tools/fixtures/errata/fonts/Display-Italic.ttf',
      'font-weight:400;font-style:italic',
    ),
    face(
      'Funnel Sans',
      'apps/recto/src/design/fonts/FunnelSans-latin.woff2',
      'font-weight:300 800',
    ),
    face(
      'Funnel Sans',
      'apps/recto/src/design/fonts/FunnelSans-tr.woff2',
      'font-weight:300 800;unicode-range:U+011E-011F,U+0130-0131,U+015E-015F',
    ),
  ].join('\n');
  // How long before its end each scene's correction is made, s: the words beside it follow.
  const right: Record<string, number> = {};
  for (const name of names) {
    const file = join(films, `${name}.json`);
    if (name.startsWith('take-') || !existsSync(file)) continue;
    const { tools } = JSON.parse(readFileSync(file, 'utf8')) as Pick<Recorder, 'tools'>;
    const seconds = Number(readFileSync(join(films, `${name}.mkv.txt`), 'utf8'));
    right[name] = seconds - (tools[0]?.t ?? 0) / 1000;
  }
  const page = readFileSync(join(ROOT, 'tools/brand/stage/index.html'), 'utf8')
    .replace('/*FONTS*/', () => fonts)
    .replace('/*TAKE*/ {}', () => brief(takes))
    .replace('/*RIGHT*/ {}', () => brief(right));
  writeFileSync(out('out/stage/index.html'), page.replace('<!--FILMS-->', ''));
  const packed = names
    .filter((name) => !name.endsWith('-narrow'))
    .map((name) => `${name}.mp4`)
    .map(
      (file) =>
        `<script type="text/plain" id="film-${file.replace('.', '-')}">${b64(out('out/stage/films', file))}</script>`,
    )
    .join('\n');
  // Before the page's own script, which looks for them as it starts.
  const whole = out('out/stage.html');
  writeFileSync(
    whole,
    page
      .replace('<!--FILMS-->', '')
      .replace('films/take.webp', () => `data:image/webp;base64,${b64(poster)}`)
      .replace('</main>', () => `</main>\n${packed}`),
  );
  console.log('stage.html', mb(whole));
}

/** What the README shows of the English take, from one tool up to another: the word, the drop and
 * the ring, and the skull. What is large enough to be read in a column of text. */
const LOOP = [
  ['text', 'textbox'],
  ['image', 'style'],
] as const;
const FADE = 0.3;
/** How long the last picture stays, to be seen. */
const REST = 1;

function readme(): void {
  const film = join(films, 'take-en-light.mkv');
  const whole = joinTake('en-light');
  if (!whole) throw new Error('the English take is not filmed');
  const when = (tool: string) => whole.tools.find(({ id }) => id === tool)?.t ?? 0;
  const spans = LOOP.map(([from, to]) => [when(from), when(to)] as const);
  const parts = spans.map(([a, b], i) => `[0]trim=${a}:${b},setpts=PTS-STARTPTS[p${i}]`).join(';');
  const seconds = spans.reduce((sum, [a, b]) => sum + b - a, REST);
  // The loop fades into its own first picture.
  const loop =
    `${parts};${LOOP.map((_, i) => `[p${i}]`).join('')}concat=n=${LOOP.length},tpad=stop_mode=clone:stop_duration=${REST},split[a][b];` +
    `[a]trim=start=${FADE},setpts=PTS-STARTPTS[rest];[b]trim=end=${FADE},setpts=PTS-STARTPTS[head];` +
    `[rest][head]xfade=transition=fade:duration=${FADE}:offset=${(seconds - 2 * FADE).toFixed(3)}`;
  const webp = out('out/readme', 'take.webp');
  ffmpeg(
    ...['-i', film, '-filter_complex', `${loop},scale=1200:-2:flags=lanczos`],
    ...['-c:v', 'libwebp_anim', '-quality', '88', '-compression_level', '6', '-loop', '0', webp],
  );
  const still = out('out/readme', 'take-poster.webp');
  const first = ['-ss', String(whole.poster), '-i', film, '-frames:v', '1'];
  ffmpeg(...first, '-c:v', 'libwebp', '-quality', '90', still);
  console.log('take.webp', mb(webp), `${seconds.toFixed(1)} s`, JSON.stringify(spans), mb(still));
}

const [what] = process.argv.slice(2);
if (what === 'stage') stage();
else if (what === 'films') encode();
else if (what === 'readme') readme();
else throw new Error('stage, films or readme');
