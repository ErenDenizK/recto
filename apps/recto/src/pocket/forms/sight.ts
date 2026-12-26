/**
 * The page under an open field (DSN-177): it is moved so that the field stands over the bar and
 * the keyboard, and brought nearer where its letters are too small to read. What the app moved it
 * puts back: once the last field is left the page glides to the place and the nearness it had
 * before the first, unless a finger has moved it since.
 */
import type { FieldStop } from '@pdf-editor/app-core/forms';
import { userRectToCss } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import { layoutField } from '@pdf-editor/engine/forms';

import type { ReaderPlace } from '../../reader';
import { BAR } from '../bar/Bar';
import type { View } from '../edit/tool';
import { pointsOf } from '../read/column';

/** Letters smaller than this on screen are brought nearer, until they are as large as that, px. No
 * nearer: the words are read in the bar, and what the page prints beside the field stays in sight. */
const SMALL = 10;
const READ = 11;
/** The page is never brought nearer than this many screen widths. */
const NEAREST = 2.4;
/** Where a field stands: this far down what is left of the screen over the bar. */
const DOWN = 0.55;
/** Room round it, CSS px. */
const AIR = 12;
/** A page asked for this recently may still be on its way. */
const GLIDE_MS = 700;
/** A finger that went this far has moved the page, CSS px. */
const MOVED = 10;

/** How near a field wants the page whose letters are `px` high at rest, `now` being how near it is. */
export const nearFor = (px: number, now: number): number =>
  px * now >= SMALL ? now : Math.max(now, Math.min(NEAREST, READ / px));

export class Sight {
  private view: View = { handle: null, top: 0, foot: 0 };
  /** The bar's height as the open field's form makes it, over that of one row. */
  private more = 0;
  /** Where the page was before the first field; undefined while the app has not moved it. */
  private before: ReaderPlace | undefined;
  /** Where it was sent back to, and when: the next field may open on the way there. */
  private back: { readonly to: ReaderPlace; readonly at: number } | undefined;
  /** A finger has moved the page since. */
  private theirs = false;
  private asked = -Infinity;
  private watched: (() => void) | undefined;
  private stop: FieldStop | undefined;
  private typed = false;

  /** The screen may have changed: the keyboard came or went. */
  see(view: View): void {
    const { handle, top, foot } = this.view;
    this.view = view;
    if (view.handle !== handle || view.top !== top || view.foot !== foot) this.bring();
  }

  /** The bar is this tall now. */
  tall(height: number): void {
    const more = Math.max(0, height - BAR);
    if (more === this.more) return;
    this.more = more;
    this.bring();
  }

  /** A field opens; `typed`: its letters are to be read as they are typed. */
  open(stop: FieldStop, typed: boolean): void {
    this.stop = stop;
    this.typed = typed;
    this.watched ??= this.watch();
    this.bring();
  }

  /** No field is open any more; `back`: the page goes back to where it was. */
  close(back: boolean): void {
    const { before, theirs } = this;
    this.stop = undefined;
    this.before = undefined;
    this.theirs = false;
    this.more = 0;
    this.watched?.();
    this.watched = undefined;
    this.back = undefined;
    if (!back || theirs || before === undefined) return;
    this.back = { to: before, at: performance.now() };
    this.view.handle?.show(before);
  }

  private watch(): (() => void) | undefined {
    const el = this.view.handle?.viewport;
    if (el === undefined) return undefined;
    let from: Touch | undefined;
    const down = ({ touches }: TouchEvent) => {
      from = touches[0];
    };
    const mine = () => {
      this.theirs = true;
      this.asked = -Infinity;
    };
    const move = ({ touches }: TouchEvent) => {
      const at = touches[0];
      if (at === undefined || from === undefined) return;
      const far = Math.hypot(at.clientX - from.clientX, at.clientY - from.clientY) > MOVED;
      if (far || touches.length > 1) mine();
    };
    const own = new AbortController();
    const how = { passive: true, signal: own.signal };
    el.addEventListener('touchstart', down, how);
    el.addEventListener('touchmove', move, how);
    el.addEventListener('wheel', mine, how);
    return () => own.abort();
  }

  /** Brings the open field where it can be seen; one that stands there is left where it is. */
  private bring(): void {
    const { stop, view, more } = this;
    const { handle } = view;
    const widget = stop?.field.widgets?.[stop.widget];
    if (handle === null || stop === undefined || widget === undefined) return;
    const pages = activeDocument(workspaceStore.getState().workspace)?.pages;
    const page = pages?.findIndex(({ id }) => id === stop.pageId) ?? -1;
    const points = pointsOf(page);
    if (points === undefined) return;
    const { frame, w, h } = points;
    const box = userRectToCss(frame, widget.rect);
    const screen = handle.viewport.clientWidth;
    const now = handle.times();
    const { size } = layoutField(stop.field, widget, (text) => text.length / 2);
    const times = this.typed ? nearFor((size * frame.scale * screen) / w, now) : now;
    const top = view.top + AIR;
    const bottom = window.innerHeight - view.foot - more - AIR;

    const moving = performance.now() - this.asked < GLIDE_MS;
    const sheet = handle.viewport.querySelector(`[data-page-index="${page}"]`);
    if (!moving && times === now && sheet !== null) {
      const at = sheet.getBoundingClientRect();
      const k = at.width / w;
      const y = at.top + box.top * k;
      const x = at.left + box.left * k;
      const wide = box.width * k > screen;
      const inside = wide ? x < screen / 2 && x > -AIR : x >= 0 && x + box.width * k <= screen;
      if (inside && y >= top && y + box.height * k <= bottom) return;
    }
    if (this.before === undefined && !this.theirs) {
      const at = { x: screen / 2, y: window.innerHeight / 2 };
      this.before =
        this.back !== undefined && performance.now() - this.back.at < GLIDE_MS
          ? this.back.to
          : { ...handle.under(at), at, times: now };
    }
    const k = (screen * times) / w;
    const half = (box.height * k) / 2;
    const wide = box.width * k > screen - 3 * AIR;
    this.asked = performance.now();
    handle.show({
      page,
      // To the right: what the page calls it stands on its left, or over it.
      x: (wide ? box.left : box.left + box.width) / w,
      y: (box.top + box.height / 2) / h,
      times,
      at: {
        x: wide ? AIR : screen - 2 * AIR,
        // One taller than the room begins at its top.
        y: Math.max(top + half, Math.min(top + (bottom - top) * DOWN, bottom - half)),
      },
    });
  }
}
