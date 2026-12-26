/**
 * Where a field lies on its page, by what name it is found there, and what a press on a box makes
 * of its field: the same for the large screen (`FieldLayer.tsx`) and the phone (`pocket/forms`).
 */
import type { FieldStop } from "@pdf-editor/app-core/forms";
import {
  orientedPlacement,
  type PageFrame,
  turnedBy,
  userRectToCss,
} from "@pdf-editor/app-core/viewer";
import type { FormField } from "@pdf-editor/engine";
import type { CSSProperties } from "react";

export const stopKey = ({
  pageId,
  field,
  widget,
}: Pick<FieldStop, "pageId" | "field" | "widget">) => `${pageId} ${widget} ${field.name}`;

/** How a widget lies on the page as it is shown: `turned` clockwise. */
export function placed(frame: PageFrame, { field, widget }: FieldStop): CSSProperties {
  const at = field.widgets?.[widget];
  if (at === undefined) return {};
  // Its words are turned anticlockwise on the page.
  const turned = turnedBy(frame, at.look?.turn ?? 0);
  const { left, top, length, thickness } = orientedPlacement(userRectToCss(frame, at.rect), turned);
  return {
    left,
    top,
    width: length,
    height: thickness,
    ...(turned === 0 ? {} : { transform: `rotate(${turned}deg)`, transformOrigin: "0 0" }),
  };
}

/** Whether one box of `field` is on while the field holds `value`. */
export const isOn = (field: FormField, widget: number, value: FormField["value"]): boolean =>
  typeof value === "string" ? value === field.widgets?.[widget]?.exportValue : value === true;

/** What a press on a box makes of its field; undefined: nothing, a radio button that is on. */
export function pressed(
  field: FormField,
  widget: number,
  value: FormField["value"],
): string | boolean | undefined {
  const own = field.widgets?.[widget]?.exportValue;
  const radio = field.kind === "radio";
  if (isOn(field, widget, value)) return radio ? undefined : false;
  // The boxes of one checkbox may stand for different things: then the one pressed is named.
  const several = new Set(field.widgets?.map((w) => w.exportValue)).size > 1;
  return (radio || several) && own ? own : true;
}
