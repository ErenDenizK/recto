// What a finger on the pages means: a scroll, a tap, a page chosen, one dragged, one put back.
import { beforeEach, expect, test } from "vitest";

import { Holding } from "./holding";

let hand: Holding;
beforeEach(() => {
  hand = new Holding();
});

test("a finger that moves before the hold is scrolling, and lifts nothing", () => {
  hand.press(1, 100, 100, false);
  expect(hand.move(1, 100, 104)).toBeUndefined();
  expect(hand.move(1, 100, 120)).toBe("scroll");
  expect(hand.hold()).toBe(false);
  expect(hand.own).toBe(false);
  expect(hand.lift(1)).toBeUndefined();
});

test("a tap is a click", () => {
  hand.press(1, 100, 100, false);
  expect(hand.lift(1)).toBeUndefined();
  expect(hand.wasMore()).toBe(false);
});

test("held and let go it is chosen, and the click after it is none", () => {
  hand.press(1, 100, 100, false);
  expect(hand.hold()).toBe(true);
  expect(hand.own).toBe(true);
  expect(hand.move(1, 103, 100)).toBeUndefined();
  expect(hand.lift(1)).toBe("choose");
  expect(hand.wasMore()).toBe(true);
  expect(hand.wasMore()).toBe(false);
});

test("held and moved it is dragged, and dropped where the finger lifts", () => {
  hand.press(1, 100, 100, false);
  hand.hold();
  expect(hand.move(1, 130, 100)).toBe("drag");
  expect(hand.dragging).toBe(true);
  expect(hand.move(1, 160, 100)).toBeUndefined();
  expect(hand.lift(1)).toBe("drop");
  expect(hand.wasMore()).toBe(true);
});

test("a second finger puts it back, and neither finger does anything more", () => {
  hand.press(1, 100, 100, false);
  hand.hold();
  hand.move(1, 130, 100);
  expect(hand.press(2, 200, 200, false)).toBe("back");
  expect(hand.move(1, 160, 100)).toBeUndefined();
  expect(hand.lift(1)).toBeUndefined();
  expect(hand.lift(2)).toBeUndefined();
});

test("taken by the browser it goes back; a press that lifted nothing has nothing to put back", () => {
  hand.press(1, 100, 100, false);
  expect(hand.cancel()).toBeUndefined();
  hand.press(1, 100, 100, false);
  hand.hold();
  expect(hand.cancel()).toBe("back");
  expect(hand.own).toBe(false);
});

test("while pages wait for their place the finger carries them from where it lands", () => {
  expect(hand.press(1, 100, 100, true)).toBe("drag");
  expect(hand.hold()).toBe(false);
  expect(hand.lift(1)).toBe("drop");
  expect(hand.wasMore()).toBe(true);
});
