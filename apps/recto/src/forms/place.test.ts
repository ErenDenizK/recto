import type { FormField } from "@pdf-editor/engine";
import { expect, test } from "vitest";

import { isOn, pressed } from "./place";

const field = (kind: "checkbox" | "radio", ...states: string[]): FormField => ({
  name: "box",
  kind,
  pageIndex: 0,
  rect: { x: 0, y: 0, width: 10, height: 10 },
  readOnly: false,
  required: false,
  widgets: states.map((exportValue) => ({
    pageIndex: 0,
    rect: { x: 0, y: 0, width: 10, height: 10 },
    exportValue,
  })),
});

test("a checkbox is turned on and off", () => {
  const agree = field("checkbox", "Yes");
  expect(isOn(agree, 0, undefined)).toBe(false);
  expect(pressed(agree, 0, undefined)).toBe(true);
  expect(isOn(agree, 0, true)).toBe(true);
  expect(pressed(agree, 0, true)).toBe(false);
});

test("a radio button is chosen by its name, and one that is on stays", () => {
  const way = field("radio", "One", "Two");
  expect(pressed(way, 1, "One")).toBe("Two");
  expect(pressed(way, 1, "Two")).toBeUndefined();
});

test("of several boxes of one checkbox that mean different things the one pressed is named", () => {
  const kind = field("checkbox", "A", "B");
  expect(pressed(kind, 1, false)).toBe("B");
  expect(isOn(kind, 0, "B")).toBe(false);
  expect(pressed(kind, 1, "B")).toBe(false);
  // Two places of one box.
  expect(pressed(field("checkbox", "Yes", "Yes"), 1, false)).toBe(true);
});
