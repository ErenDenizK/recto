/**
 * A hand on the app: a drawn pointer that moves as a hand does, presses, writes and drags. With a
 * recorder it takes a picture of the page at each of its steps, stamped with the page's own clock,
 * so a slow machine still gives a clip at natural speed (`runAt`).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { CDPSession, Locator, Page } from '@playwright/test';

import type { Point } from './lib.ts';

/** Slow at both ends, as an arm is. */
const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);

/** The pointer: the page's own cursor image where it has one, else an arrow, a bar or a hand. */
function drawPointer(): void {
  const svg = (w: number, h: number, body: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 1.25}" height="${h * 1.25}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
  const arrow = svg(
    22,
    26,
    '<path d="M3 2v18.2l4.7-4.4 3 7 3.3-1.4-3-6.9h6.4z" fill="#0b1a2e" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>',
  );
  const bar = svg(
    12,
    24,
    '<g fill="none" stroke-linecap="round"><path d="M3 3c2 0 3 .8 3 2.2v13.6c0 1.4-1 2.2-3 2.2M9 3c-2 0-3 .8-3 2.2M9 21c-2 0-3-.8-3-2.2" stroke="#fff" stroke-width="3.6"/><path d="M3 3c2 0 3 .8 3 2.2v13.6c0 1.4-1 2.2-3 2.2M9 3c-2 0-3 .8-3 2.2M9 21c-2 0-3-.8-3-2.2" stroke="#0b1a2e" stroke-width="1.6"/></g>',
  );
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    pointerEvents: 'none',
    zIndex: '2147483647',
    translate: '-200px -200px',
    filter: 'drop-shadow(0 1px 2px rgb(11 26 46 / .35))',
  });
  let kind = '';
  const show = (event: MouseEvent) => {
    const at = event.target instanceof Element ? event.target : document.body;
    const cursor = getComputedStyle(at).cursor;
    const own = /^url\("(.+?)"\)\s+([\d.]+)\s+([\d.]+)/.exec(cursor);
    const next = own ? cursor : cursor === 'text' ? 'text' : 'arrow';
    if (next !== kind) {
      kind = next;
      if (own) {
        const img = new Image();
        img.src = own[1] as string;
        el.replaceChildren(img);
      } else el.innerHTML = next === 'text' ? bar : arrow;
    }
    const hot = own ? [Number(own[2]), Number(own[3])] : next === 'text' ? [7.5, 15] : [3.75, 2.5];
    el.style.translate = `${event.clientX - (hot[0] as number)}px ${event.clientY - (hot[1] as number)}px`;
  };
  addEventListener('pointermove', show, { capture: true, passive: true });
  addEventListener('DOMContentLoaded', () => document.documentElement.append(el));
}

export const withPointer = (page: Page) => page.addInitScript(drawPointer);

interface Shot {
  t: number;
  file: string;
}

/** How the camera stands from `t` ms on: what it shows (left, top, width, in window px), and the
 * point of that, 0 to 1, which a narrow screen keeps in sight. */
export interface Cut {
  t: number;
  crop: readonly [x: number, y: number, w: number];
  focus: readonly [x: number, y: number];
  /** Where a close shot is too close for a phone: that part of the whole window instead, 0 to 1. */
  phone?: number | undefined;
}

export class Recorder {
  readonly shots: Shot[] = [];
  readonly cuts: Cut[] = [];
  /** When each tool is taken up, ms. */
  readonly tools: { t: number; id: string }[] = [];
  /** What the film leaves out, ms from and to: a walk no one need see. */
  readonly gaps: { from: number; to: number }[] = [];
  readonly dir: string;
  private readonly size: { width: number; height: number };
  private readonly page: Page;
  private readonly cdp: CDPSession;
  private constructor(page: Page, cdp: CDPSession, dir: string) {
    this.page = page;
    this.cdp = cdp;
    this.dir = dir;
    this.size = page.viewportSize() ?? { width: 900, height: 900 };
  }

  static async start(page: Page, dir: string): Promise<Recorder> {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    return new Recorder(page, await page.context().newCDPSession(page), dir);
  }

  async shoot(): Promise<void> {
    const t = await this.page.evaluate(() => performance.now());
    const { data } = await this.cdp.send('Page.captureScreenshot', {
      format: 'png',
      optimizeForSpeed: true,
      // Without a clip the picture comes at one px per CSS px, whatever the page's own ratio.
      clip: { x: 0, y: 0, ...this.size, scale: 2 },
    });
    const file = join(this.dir, `${String(this.shots.length).padStart(4, '0')}.png`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    this.shots.push({ t, file });
  }

  /** Now, ms from the first picture. */
  async clock(): Promise<number> {
    const now = await this.page.evaluate(() => performance.now());
    return this.shots[0] ? now - this.shots[0].t : 0;
  }

  /** The list ffmpeg's concat reader plays: each picture for as long as it stood. */
  finish(): { list: string; seconds: number; gap: string } {
    const lines = ['ffconcat version 1.0'];
    let gap = 0;
    let where = 0;
    this.shots.forEach((shot, i) => {
      const next = this.shots[i + 1];
      const ms = next ? next.t - shot.t : 40;
      if (ms > gap) [gap, where] = [ms, shot.t - (this.shots[0]?.t ?? 0)];
      lines.push(`file '${shot.file}'`, `duration ${(ms / 1000).toFixed(4)}`);
    });
    const list = join(this.dir, 'list.txt');
    writeFileSync(list, `${lines.join('\n')}\n`);
    const first = this.shots[0]?.t ?? 0;
    const seconds = ((this.shots.at(-1)?.t ?? 0) - first) / 1000;
    return { list, seconds, gap: `${gap.toFixed(0)} ms at ${(where / 1000).toFixed(1)} s` };
  }
}

export class Hand {
  at: Point = { x: 0, y: 0 };
  /** How long it takes over a way, a press and a letter: 1 is unhurried. */
  pace = 1;
  /** The take's cover is filmed for a phone, from further off. */
  far = false;
  readonly page: Page;
  readonly recorder: Recorder | undefined;
  private held = false;
  constructor(page: Page, recorder?: Recorder) {
    this.page = page;
    this.recorder = recorder;
  }

  /** The camera cuts to `crop`. */
  async cut(crop: Cut['crop'], focus: Cut['focus'], phone?: number): Promise<void> {
    if (this.recorder)
      this.recorder.cuts.push({ t: await this.recorder.clock(), crop, focus, phone });
  }
  /** The part of the take that belongs to a tool begins. */
  async takes(id: string): Promise<void> {
    if (this.recorder) this.recorder.tools.push({ t: await this.recorder.clock(), id });
  }

  /** Done as ever, and left out of the film; only where the camera cuts, or the hand would jump. */
  async unseen(act: () => Promise<void>): Promise<void> {
    const from = await this.recorder?.clock();
    await act();
    const to = await this.recorder?.clock();
    if (from !== undefined && to !== undefined) this.recorder?.gaps.push({ from, to });
  }

  private now = () => this.page.evaluate(() => performance.now());

  /** Runs `step` with the share of `ms` gone by, taking a picture after each, until it is over. */
  private async during(ms: number, step: (share: number) => Promise<void>): Promise<void> {
    if (!this.recorder) {
      // A drag is only seen as one when it passes through somewhere.
      for (const share of [0.3, 0.7, 1]) {
        await step(share);
        await new Promise((r) => setTimeout(r, ms / 4));
      }
      return;
    }
    const from = await this.now();
    for (let share = 0; share < 1; ) {
      share = Math.min(1, ((await this.now()) - from) / ms);
      await step(share);
      await this.recorder.shoot();
    }
  }

  hold(ms: number): Promise<void> {
    return this.during(ms, () => Promise.resolve());
  }

  /** Follows `points`, spread by their lengths; with the button down every point is passed. */
  async follow(points: readonly Point[], ms: number, pace = ease): Promise<void> {
    const line = [this.at, ...points];
    const far = [0];
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1] as Point, line[i] as Point];
      far.push((far[i - 1] as number) + Math.hypot(b.x - a.x, b.y - a.y));
    }
    const whole = far.at(-1) ?? 0;
    let next = 1;
    await this.during(ms, async (share) => {
      const gone = pace(share) * whole;
      while (next < line.length && (far[next] as number) <= gone + 1e-6) {
        await this.to(line[next] as Point);
        next++;
      }
      const [a, b] = [line[next - 1], line[next]];
      if (!a || !b) return;
      const [d0, d1] = [far[next - 1] as number, far[next] as number];
      const k = (gone - d0) / Math.max(d1 - d0, 1e-6);
      await this.to({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
    });
  }

  private async to(p: Point): Promise<void> {
    this.at = p;
    await this.page.mouse.move(p.x, p.y);
  }

  /** Goes to `p` on a slight bow, in about as long as a hand takes for the distance. */
  async move(p: Point, ms?: number): Promise<void> {
    const { at } = this;
    const [dx, dy] = [p.x - at.x, p.y - at.y];
    const far = Math.hypot(dx, dy);
    const bow = this.held ? 0 : 0.07;
    const points = Array.from({ length: 24 }, (_, i) => {
      const k = (i + 1) / 24;
      const side = Math.sin(k * Math.PI) * bow;
      return { x: at.x + dx * k - dy * side, y: at.y + dy * k + dx * side };
    });
    await this.follow(points, ms ?? (320 + far * 0.75) * this.pace);
  }

  async moveTo(what: Locator, ms?: number): Promise<void> {
    const box = await what.boundingBox();
    if (!box) throw new Error('nothing to point at');
    await this.move({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, ms);
  }

  async down(count = 1): Promise<void> {
    this.held = true;
    await this.page.mouse.down({ clickCount: count });
  }
  async up(count = 1): Promise<void> {
    this.held = false;
    await this.page.mouse.up({ clickCount: count });
  }
  async click(what?: Locator | Point): Promise<void> {
    if (what) await ('x' in what ? this.move(what) : this.moveTo(what));
    await this.hold(90 * this.pace);
    await this.down();
    await this.hold(70 * this.pace);
    await this.up();
  }

  async type(text: string): Promise<void> {
    for (const [i, letter] of text.split('').entries()) {
      await this.page.keyboard.type(letter);
      await this.hold((95 + ((i * 37) % 60)) * this.pace);
    }
  }
}

export const LOSSLESS = ['-c:v', 'libx264rgb', '-qp', '0', '-preset', 'veryfast'];

/** Runs ffmpeg, or says what it said. */
export function ffmpeg(...args: string[]): void {
  const run = spawnSync('ffmpeg', ['-y', '-v', 'error', ...args]);
  if (run.status !== 0) throw new Error(run.stderr.toString());
}
