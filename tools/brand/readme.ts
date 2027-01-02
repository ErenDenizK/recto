/**
 * Films today's app and writes the pictures README.md shows into `.github/media/`:
 * `pnpm --filter @pdf-editor/brand-tool readme [name...]` builds the app and makes all of them, or
 * those named. The app and its engine run several times slower than life (`BRAND_SLOW`, 12) and
 * each picture is stamped with the page's own clock, so a clip plays at natural speed, waits
 * included, however slow the machine. `BRAND_KEEP=1` keeps every picture. Needs an ffmpeg with
 * libx264 and libwebp_anim.
 */
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Browser } from '@playwright/test';

import { type Clip, clips } from './clips.ts';
import { ffmpeg, Hand, LOSSLESS, Recorder, type Span } from './hand.ts';
import { launch, openApp, openDocument, out, pause, ROOT, runAt, serve, settled } from './lib.ts';
import { phone } from './phone.ts';

const FPS = 30;
const slow = Number(process.env.BRAND_SLOW ?? 12);
/** How long the last picture takes to become the first, s. */
const FADE = 0.3;

/** How well the pictures are written, and those where all of the picture moves (`Hand.rush`). */
const QUALITY = { still: 86, moving: 40 };

/** A beat on film, kept without loss, and what its recorder knows of it. */
interface Reel {
  file: string;
  seconds: number;
  recorder: Recorder;
}

/** Films what the hand does in each beat. The view is set at full speed; only the filming is slow. */
async function film(browser: Browser, name: string, clip: Clip): Promise<Reel[]> {
  const page = await openApp(browser, { theme: clip.theme, ...clip.size });
  await openDocument(page, clip.file);
  await settled(page);
  const hand = new Hand(page);
  const reels: Reel[] = [];
  for (const [i, beat] of clip.beats.entries()) {
    try {
      await beat.before(hand);
      await pause(2500);
      await settled(page);
      await runAt(page, slow);
      const recorder = await Recorder.start(page, out('frames', `${name}-${i}`));
      const filmed = new Hand(page, recorder);
      filmed.at = hand.at;
      filmed.pace = hand.pace;
      await beat.act(filmed);
      hand.at = filmed.at;
      await runAt(page, 1);
      const { list, seconds, gap } = recorder.finish();
      const file = out('films', `${name}-${i}.mkv`);
      ffmpeg(...`-f concat -safe 0 -i ${list} -vf fps=${FPS}`.split(' '), ...LOSSLESS, file);
      reels.push({ file, seconds, recorder });
      if (!process.env.BRAND_KEEP) rmSync(recorder.dir, { recursive: true });
      console.log(
        `  ${seconds.toFixed(1)} s, ${recorder.shots.length} pictures, longest gap ${gap}`,
      );
    } catch (error) {
      await page.screenshot({ path: out(`failed-${name}-${i}.png`) });
      throw error;
    }
  }
  await page.context().close();
  return reels;
}

/** Joins the reels as the camera cut them, and fades the end into the first picture: a loop. */
function cut(name: string, clip: Clip, reels: readonly Reel[]): void {
  const shape = clip.size.height / clip.size.width;
  const parts: string[] = [];
  const rushes: Span[] = [];
  let length = 0;
  // Whole pictures, so that the parts add up to what is said of them.
  const at = (ms: number) => Math.round((ms / 1000) * FPS) / FPS;
  reels.forEach(({ seconds, recorder: { cuts, gaps, rushes: moving } }, reel) => {
    const start = length;
    const end = at(seconds * 1000);
    cuts.forEach(({ t, crop: [x, y, w] }, i) => {
      const next = cuts[i + 1];
      let shown = [[i === 0 ? 0 : at(t), next ? at(next.t) : end] as const];
      for (const gap of gaps)
        shown = shown.flatMap(([a, b]) => [
          [a, Math.min(b, at(gap.from))] as const,
          [Math.max(a, at(gap.to)), b] as const,
        ]);
      for (const [a, b] of shown) {
        if (b - a < 0.01) continue;
        length += b - a;
        parts.push(
          `[${reel}]trim=${a}:${b},setpts=PTS-STARTPTS,crop=${w * 2}:${w * 2 * shape}:${x * 2}:${y * 2},scale=${clip.width}:${clip.width * shape}:flags=lanczos,setsar=1[p${parts.length}]`,
        );
      }
    });
    // A reel with a rush in it has no gap: nothing is moved up.
    for (const { from, to } of moving) rushes.push({ from: start + at(from), to: start + at(to) });
  });
  length += clip.rest;
  const graph = [
    ...parts,
    `${parts.map((_, i) => `[p${i}]`).join('')}concat=n=${parts.length},fps=${FPS},tpad=stop_mode=clone:stop_duration=${clip.rest},split[a][b]`,
    `[a]trim=start=${FADE},setpts=PTS-STARTPTS[rest]`,
    `[b]trim=end=${FADE},setpts=PTS-STARTPTS[head]`,
    `[rest][head]xfade=transition=fade:duration=${FADE}:offset=${(length - 2 * FADE).toFixed(3)}`,
  ].join(';');
  const film = out('films', `${name}.mkv`);
  ffmpeg(...reels.flatMap(({ file }) => ['-i', file]), '-filter_complex', graph, ...LOSSLESS, film);

  const pieces: string[] = [];
  const write = (from: number, to: number, quality: number) => {
    const piece = out('films', `${name}-${pieces.length}.webp`);
    const frames = `trim=start_frame=${Math.round(from * FPS)}:end_frame=${Math.round(to * FPS)},setpts=PTS-STARTPTS`;
    ffmpeg(
      ...['-i', film, '-vf', frames, '-c:v', 'libwebp_anim', '-quality', String(quality)],
      ...['-compression_level', '6', '-loop', '0', piece],
    );
    pieces.push(piece);
  };
  let done = 0;
  // The loop begins where the fade ends, so all is told a fade earlier.
  for (const { from, to } of rushes) {
    write(done, from - FADE, QUALITY.still);
    write(from - FADE, to - FADE, QUALITY.moving);
    done = to - FADE;
  }
  write(done, length - FADE, QUALITY.still);
  const file = join(ROOT, '.github/media', `${name}.webp`);
  writeFileSync(file, joined(pieces.map((piece) => readFileSync(piece))));
  console.log(
    name,
    `${(length - FADE).toFixed(1)} s, ${(statSync(file).size / 1e6).toFixed(2)} MB`,
  );
}

/**
 * Animated WebPs of one size, one after another in one file. Each begins with a whole picture, so
 * what a coarse one left behind goes when the next begins.
 */
function joined(files: readonly Buffer[]): Buffer {
  const head: Buffer[] = [];
  const pictures: Buffer[] = [];
  files.forEach((file, i) => {
    for (let at = 12; at < file.length; ) {
      const size = file.readUInt32LE(at + 4);
      const next = at + 8 + size + (size % 2);
      const kind = file.toString('latin1', at, at + 4);
      if (kind === 'ANMF') pictures.push(file.subarray(at, next));
      else if (kind === 'VP8X' || kind === 'ANIM') {
        if (i === 0) head.push(file.subarray(at, next));
      } else throw new Error(`a piece of the film stands still (${kind})`);
      at = next;
    }
  });
  const body = Buffer.concat([Buffer.from('WEBP'), ...head, ...pictures]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

const asked = process.argv.slice(2);
const names = asked.length ? asked : [...Object.keys(clips), 'phone'];
const stop = await serve();
const browser = await launch();
for (const name of names) {
  const clip = clips[name];
  if (clip) cut(name, clip, await film(browser, name, clip));
  else if (name === 'phone') await phone(browser);
  else throw new Error(`one of ${[...Object.keys(clips), 'phone'].join(', ')}`);
}
await browser.close();
stop();
process.exit(0);
