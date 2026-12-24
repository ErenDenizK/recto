/** What a press can pick up is read from the row itself (DSN-140), and where the drop then goes. */
import { afterEach, expect, test } from 'vitest';

import { Spring } from '../../glass';
import { Drop, gripAt, type Puck } from './slide';

const SPEC = { stiffness: 200, damping: 20 };
const choice = '<button data-control aria-pressed="false"></button>';
const off = '<button data-control aria-pressed="false" data-disabled></button>';
const bold = '<button data-control data-switch aria-pressed="true"></button>';
const act = '<button data-control></button>';
const divider = '<i data-divider></i>';

afterEach(() => document.body.replaceChildren());

/** A piece holding `items`, each 40 long, with a puck at each of `homes` (null: not shown). */
function row(items: string[], homes: (number | null)[]) {
  const el = document.createElement('div');
  el.style.cssText = 'position: absolute; display: flex';
  el.innerHTML = items.join('');
  for (const item of el.children) {
    (item as HTMLElement).style.cssText =
      'box-sizing: border-box; flex: none; width: 40px; height: 40px; margin: 0; padding: 0';
  }
  const pucks: Puck[] = homes.map((at) => ({
    at: new Spring((at ?? 0) * 40, SPEC),
    shown: at !== null,
    home: (at ?? 0) * 40,
  }));
  const nodes = homes.map(() => {
    const node = document.createElement('span');
    node.style.cssText = 'position: absolute; width: 40px; height: 40px';
    return node;
  });
  document.body.append(el);
  el.prepend(...nodes);
  /** The items a press on item `i` can slide its puck to. */
  return (i: number) =>
    gripAt(el, pucks, nodes, false, i * 40 + 20)?.choices.map((c) => c.at / 40) ?? null;
}

test('one fill goes among all its choices, over dividers, never onto an action', () => {
  const at = row([choice, choice, divider, choice, divider, act, act], [0]);
  expect(at(0)).toEqual([0, 1, 3]);
  expect(at(3)).toEqual([0, 1, 3]);
  expect(at(5)).toBeNull();
});

test('of several fills, each goes among the choices between its own dividers', () => {
  const at = row([choice, choice, divider, choice, choice], [1, 3]);
  expect(at(0)).toEqual([0, 1]);
  expect(at(4)).toEqual([3, 4]);
});

test('switches, a disabled choice, a row with nothing chosen and a lone choice are left', () => {
  const style = row([choice, off, choice, divider, bold, bold], [0, 4, null]);
  expect(style(1)).toEqual([0, 2]);
  expect(style(4)).toBeNull();
  expect(row([choice, choice], [null])(0)).toBeNull();
  expect(row([choice, act], [0])(0)).toBeNull();
});

test('let go, it waits at its choice until that is taken, and goes back if it never is', () => {
  row([choice, choice, choice], [0]);
  const el = document.body.firstElementChild as HTMLElement;
  const puck: Puck = { at: new Spring(0, SPEC), shown: true, home: 0 };
  const grip = gripAt(el, [puck], [el.querySelector('span')], false, 20);
  if (!grip) throw new Error('nothing to pick up');
  const run = (seconds: number, drop: Drop) => {
    let on = true;
    for (let t = 0; on && t < seconds; t += 1 / 60) on = drop.step(1 / 60, null);
    return on;
  };
  const slide = () => {
    const drop = new Drop(el, false, grip);
    drop.take(grip, puck.at.x + 20, true);
    drop.follow(100);
    run(0.3, drop);
    expect(drop.drop(0)).toBe(el.querySelectorAll('button')[2]);
    // On its choice and still going on, though that is not chosen yet.
    expect(run(0.7, drop)).toBe(true);
    expect(puck.at.x).toBeCloseTo(80, 0);
    return drop;
  };
  const refused = slide();
  expect(run(5, refused)).toBe(false);
  expect(puck.at.x).toBeCloseTo(0, 1);
  refused.end();

  const taken = slide();
  puck.home = 80;
  taken.travel();
  expect(run(5, taken)).toBe(false);
  expect(puck.at.x).toBeCloseTo(80, 1);
  taken.end();
});

test('landing, it lies under the controls as soon as its fill is whole, and settles there', () => {
  row([choice, choice], [0]);
  const el = document.body.firstElementChild as HTMLElement;
  const node = el.querySelector('span');
  const puck: Puck = { at: new Spring(0, SPEC), shown: true, home: 0 };
  const grip = gripAt(el, [puck], [node], false, 20);
  if (!grip) throw new Error('nothing to pick up');
  const drop = new Drop(el, false, grip);
  drop.take(grip, 20, true);
  drop.follow(60);
  for (let i = 0; i < 30; i++) drop.step(1 / 60, null);
  expect(drop.drop(0)).toBe(el.querySelectorAll('button')[1]);
  // The choice is taken.
  puck.home = 40;
  const over = () => el.querySelector(':scope > canvas') !== null;
  const wide = () => {
    drop.paint();
    return Number(/scale\(([\d.]+)/.exec(node?.style.transform ?? '')?.[1]);
  };
  let t = 0;
  while (over() && t < 5) {
    drop.step(1 / 60, null);
    t += 1 / 60;
  }
  // Its picture has gone from over the icon while the fill is still a little large...
  expect(drop.laid).toBe(true);
  expect(node?.hasAttribute('data-slid')).toBe(false);
  expect(el.querySelector('[data-passed]')).toBeNull();
  expect(wide()).toBeGreaterThan(1.05);
  // ...and it goes on to its size.
  while (drop.step(1 / 60, null) && t < 5) t += 1 / 60;
  expect(t).toBeLessThan(5);
  expect(wide()).toBeCloseTo(1, 2);
});

test('sent by a tap, the fill glides flat to its choice, never larger nor past it (DSN-154)', () => {
  row([choice, choice, choice], [0]);
  const el = document.body.firstElementChild as HTMLElement;
  const node = el.querySelector('span');
  const puck: Puck = { at: new Spring(0, SPEC), shown: true, home: 0 };
  const grip = gripAt(el, [puck], [node], false, 20);
  if (!grip) throw new Error('nothing to send');
  puck.home = 80;
  const drop = new Drop(el, false, grip);
  drop.travel();
  const ats = [0];
  let t = 0;
  while (drop.step(1 / 60, null) && t < 5) {
    t += 1 / 60;
    drop.paint();
    expect(node?.style.transform).toMatch(/scale\(1, 1\)$/);
    // Lying under the controls again, it is all but there: the chosen icon is covered whole.
    if (drop.laid) expect(80 - puck.at.x).toBeLessThan(3);
    ats.push(puck.at.x);
  }
  expect(puck.at.x).toBe(80);
  expect(ats).toEqual([...ats].sort((a, b) => a - b));
  expect(drop.laid).toBe(true);
});
