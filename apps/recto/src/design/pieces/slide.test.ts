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
