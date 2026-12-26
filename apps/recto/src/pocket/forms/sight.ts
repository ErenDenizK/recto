/**
 * The page under an open field (DSN-177): it is moved so that the field stands over the bar and
 * the keyboard, and brought nearer where its letters are too small to read, only as far as what
 * the page calls it stays in sight (`label.ts`). What the app moved it puts back: once the last
 * field is left the page glides to the place and the nearness it had before the first, unless a
 * finger has moved it since.
 */
import type { FieldStop } from '@pdf-editor/app-core/forms';
import { userRectToCss } from '@pdf-editor/app-core/viewer';
import { activeDocument, workspaceStore } from '@pdf-editor/app-core/workspace';
import { layoutField } from '@pdf-editor/engine/forms';

import type { ReaderPlace } from '../../reader';
import { BAR } from '../bar/Bar';
import type { View } from '../edit/tool';
import { pointsOf } from '../read/column';
import { labelOf } from './label';

/** Letters smaller than this on screen are brought nearer until they are as large, px. */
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

interface Nearness {
  /** How near the page is, and how near it was before the app came nearer. */
  readonly now: number;
  readonly rest: number;
  /** How near the field and what it is called still fit the screen. */
  readonly fit: number;
}

/** How near a field wants the page whose letters are `px` high at rest. */
export function nearFor(px: number, { now, rest, fit }: Nearness): number {
  const near = Math.max(now, Math.min(NEAREST, READ / px));
  return Math.max(rest, Math.min(near, fit));
}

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
  /** Where the words on the left of the field begin, in points. */
  private label: number | undefined;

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
    if (stop !== this.stop) this.label = undefined;
    this.stop = stop;
    this.typed = typed;
    this.watched ??= this.watch();
    this.bring();
    if (typed) void this.findLabel(stop);
  }

  /** Reads what the page calls the field, and makes room for it. */
  private async findLabel(stop: FieldStop): Promise<void> {
    const on = this.placeOf(stop);
    if (this.view.handle === null || on === undefined) return;
    const label = await labelOf(stop.source, on.index, on.points.frame, on.box);
    if (label === undefined || label === this.label || this.stop !== stop) return;
    this.label = label;
    // The hand has been quicker than the page's text.
    if (!this.theirs) this.bring();
  }

  /** The page a field is on, and where on it. */
  private placeOf({ pageId, field, widget: which }: FieldStop) {
    const widget = field.widgets?.[which];
    const pages = activeDocument(workspaceStore.getState().workspace)?.pages;
    const page = pages?.findIndex(({ id }) => id === pageId) ?? -1;
    const points = pointsOf(page);
    const ref = pages?.[page]?.ref;
    if (widget === undefined || points === undefined || ref?.kind !== 'source') return undefined;
    const box = userRectToCss(points.frame, widget.rect);
    return { page, index: ref.index, widget, points, box };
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
    const on = stop && this.placeOf(stop);
    if (handle === null || stop === undefined || on === undefined) return;
    const { page, widget, points, box } = on;
    const { frame, w, h } = points;
    const screen = handle.viewport.clientWidth;
    const room = screen - 2 * AIR;
    const now = handle.times();
    const right = box.left + box.width;
    const label = this.label ?? box.left;
    const wanted = () => {
      const { size } = layoutField(stop.field, widget, (text) => text.length / 2);
      const near = nearFor((size * frame.scale * screen) / w, {
        now,
        rest: this.theirs ? now : (this.before?.times ?? now),
        fit: this.label === undefined ? Infinity : (room * w) / ((right - label) * screen),
      });
      // What the reader answers is not to the last digit what it was asked.
      return Math.abs(near - now) < 0.01 ? now : near;
    };
    const times = this.typed ? wanted() : now;
    const k = (screen * times) / w;
    const left = (right - label) * k <= room + 1 ? label : box.left;
    const wide = box.width * k > room + 1;
    const top = view.top + AIR;
    const bottom = window.innerHeight - view.foot - more - AIR;

    const moving = performance.now() - this.asked < GLIDE_MS;
    const sheet = handle.viewport.querySelector(`[data-page-index="${page}"]`);
    if (!moving && times === now && sheet !== null) {
      const at = sheet.getBoundingClientRect();
      const y = at.top + box.top * k;
      const x = at.left + left * k;
      const inside = wide ? x < screen / 2 && x > -AIR : x >= 0 && at.left + right * k <= screen;
      if (inside && y >= top && y + box.height * k <= bottom) return;
    }
    if (this.before === undefined && !this.theirs) {
      const at = { x: screen / 2, y: window.innerHeight / 2 };
      this.before =
        this.back !== undefined && performance.now() - this.back.at < GLIDE_MS
          ? this.back.to
          : { ...handle.under(at), at, times: now };
    }
    const half = (box.height * k) / 2;
    this.asked = performance.now();
    handle.show({
      page,
      // To the right: what the page calls it stands on its left, or over it.
      x: (wide ? box.left : right) / w,
      y: (box.top + box.height / 2) / h,
      times,
      at: {
        x: wide ? AIR : screen - AIR,
        // One taller than the room begins at its top.
        y: Math.max(top + half, Math.min(top + (bottom - top) * DOWN, bottom - half)),
      },
    });
  }
}
