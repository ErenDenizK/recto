/**
 * Makes everything of the films: `cut.ts stage` writes the stage page (one file with its films
 * inside, and the same page with its films beside it, for a server); `cut.ts readme` the README's
 * loops. Needs an ffmpeg with libvpx-vp9 and libwebp_anim.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { ffmpeg } from './hand.ts';
import { OUT, out, ROOT } from './lib.ts';

const mb = (file: string) => `${(statSync(file).size / 1e6).toFixed(2)} MB`;
const films = join(OUT, 'films');

const BT709 = [
  ['-vf', 'scale=1600:-2:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p'],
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

function stage(): void {
  const names = readdirSync(films)
    .filter((f) => f.endsWith('.mkv'))
    .map((f) => f.slice(0, -4));
  for (const name of names) {
    for (const [kind, codec] of Object.entries(CODECS)) {
      const file = out('out/stage/films', `${name}.${kind}`);
      const film = join(films, `${name}.mkv`);
      if (existsSync(file) && statSync(file).mtimeMs > statSync(film).mtimeMs) continue;
      ffmpeg('-i', film, ...BT709, ...codec, file);
      console.log(name, kind, mb(file));
    }
  }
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
  const page = readFileSync(join(ROOT, 'tools/brand/stage/index.html'), 'utf8').replace(
    '/*FONTS*/',
    () => fonts,
  );
  writeFileSync(out('out/stage/index.html'), page.replace('<!--FILMS-->', ''));
  const packed = names
    .map(
      (n) =>
        `<script type="text/plain" id="film-${n}">${b64(out('out/stage/films', `${n}.webm`))}</script>`,
    )
    .join('\n');
  // Before the page's own script, which looks for them as it starts.
  const whole = out('out/stage.html');
  writeFileSync(
    whole,
    page.replace('<!--FILMS-->', '').replace('<main></main>', () => `<main></main>\n${packed}`),
  );
  console.log('stage.html', mb(whole));
}

/** What each loop shows of the 1800 px film: x, y, width, height; and where it starts, in s. */
const loops = {
  saturn: { crop: [0, 560, 1800, 1240], from: 0 },
  island: { crop: [0, 330, 1360, 850], from: 0 },
  title: { crop: [0, 0, 1800, 1180], from: 0 },
  order: { crop: [0, 0, 1800, 1260], from: 0 },
} as const;
const FADE = 0.3;
/** How long the last picture stays, to be seen. */
const REST = 1;

function readme(names: readonly (keyof typeof loops)[]): void {
  for (const name of names) {
    const {
      crop: [x, y, w, h],
      from,
    } = loops[name];
    const film = join(films, `${name}-en-light.mkv`);
    const seconds = Number(readFileSync(`${film}.txt`, 'utf8')) - from + REST;
    // Each loop fades into its own first picture.
    const loop =
      `[0]trim=start=${from},setpts=PTS-STARTPTS,crop=${w}:${h}:${x}:${y},tpad=stop_mode=clone:stop_duration=${REST},split[a][b];` +
      `[a]trim=start=${FADE},setpts=PTS-STARTPTS[rest];[b]trim=end=${FADE},setpts=PTS-STARTPTS[head];` +
      `[rest][head]xfade=transition=fade:duration=${FADE}:offset=${(seconds - 2 * FADE).toFixed(3)}`;
    const webp = out('out/readme', `${name}.webp`);
    ffmpeg(
      '-i',
      film,
      '-filter_complex',
      `${loop},fps=25,scale='min(1200,iw)':-2:flags=lanczos`,
      '-c:v',
      'libwebp_anim',
      '-quality',
      '88',
      '-compression_level',
      '6',
      '-loop',
      '0',
      webp,
    );
    console.log(name, mb(webp));
  }
}

const [what, ...names] = process.argv.slice(2);
if (what === 'stage') stage();
else if (what === 'readme')
  readme((names.length ? names : Object.keys(loops)) as (keyof typeof loops)[]);
else throw new Error('stage or readme');
