/**
 * The fields of a form over a page of the phone (DSN-177): each a button where it lies, in the
 * light wash of the large screen's (DSN-165). A tap opens a field in the bar, or ticks a box. While
 * a field holds words the page does not show yet they are drawn over it, in the letters and the
 * lines that are then written (`layoutField`, PF-47).
 *
 * What cannot be filled has nothing over it, and while something else is on none can be pressed.
 */
import { ensureForm, type FieldStop, formStore, pageStops } from "@pdf-editor/app-core/forms";
import { type PageFrame, userRectToCss } from "@pdf-editor/app-core/viewer";
import { activeDocument, workspaceStore } from "@pdf-editor/app-core/workspace";
import { plain } from "@pdf-editor/engine/forms";
import type { FormField } from "@pdf-editor/engine";
import { useEffect } from "react";

import { type Drafts, draftStore, fieldKey, shownValue } from "../../forms/drafts";
import { useFieldFaces } from "../../forms/face";
import { isOn, placed, stopKey } from "../../forms/place";
import { coverOf, useTextStyle } from "../../forms/TextField";
import type { PageOverlayProps } from "../../reader/overlay";
import { useStore } from "../../reader/use-store";
import { tick } from "../motion";
import type { Filling } from "./filling";
import styles from "./forms.module.css";
import { type Beyond, reach } from "./reach";

interface FieldsProps {
  readonly own: Filling;
  readonly page: PageOverlayProps;
}

export function Fields({ own, page }: FieldsProps) {
  const { sourceId, pageIndex, frame, box } = page;
  const sheet = useStore(workspaceStore, (s) => activeDocument(s.workspace)?.pages[pageIndex]);
  const sources = useStore(formStore, (s) => s.sources);
  const drafts = useStore(draftStore, (s) => s);
  const { open, allowed } = useStore(own, (s) => s);
  useEffect(() => {
    if (sourceId !== undefined) ensureForm(sourceId);
  }, [sourceId, sources]);

  const stops = sheet === undefined ? [] : pageStops(sources, sheet);
  useFieldFaces(stops);
  if (stops.length === 0) return null;
  const boxes = stops.map(({ field, widget }) =>
    userRectToCss(frame, field.widgets?.[widget]?.rect ?? field.rect),
  );
  const beyond = reach(boxes);
  const { left, top, width, height } = box;
  return (
    <div
      className={styles.layer}
      style={{ left, top, width, height }}
      data-fields={pageIndex}
      inert={!allowed}
    >
      {stops.map((stop, i) => (
        <Field
          key={stopKey(stop)}
          own={own}
          stop={stop}
          at={boxes[i]}
          beyond={beyond[i]}
          frame={frame}
          drafts={drafts}
          open={open !== undefined && stopKey(open.stop) === stopKey(stop)}
        />
      ))}
    </div>
  );
}

function Field({
  own,
  stop,
  at,
  beyond,
  frame,
  drafts,
  open,
}: {
  readonly own: Filling;
  readonly stop: FieldStop;
  readonly at: React.CSSProperties | undefined;
  readonly beyond: Beyond | undefined;
  readonly frame: PageFrame;
  readonly drafts: Drafts;
  readonly open: boolean;
}) {
  const { source, field, widget } = stop;
  const key = fieldKey(source, field.name);
  const value = shownValue(drafts, source, field);
  const box = field.kind === "checkbox" || field.kind === "radio";
  const drawn = !box && (drafts.has(key) || field.unseen === true);
  return (
    <>
      <button
        type="button"
        className={styles.field}
        style={at}
        data-field={key}
        data-stop={stopKey(stop)}
        data-open={open || undefined}
        {...said(stop, value)}
        // The keyboard stays while another field is pressed.
        onMouseDown={(event) => {
          if (own.getState().open !== undefined) event.preventDefault();
        }}
        onClick={(event) => {
          if (box) {
            if (own.press(stop)) tick();
          } else own.show(() => own.open(stop, event.detail > 0));
        }}
      >
        {beyond === undefined ? null : (
          <span
            className={styles.reach}
            style={{
              inset: `${-beyond.top}px ${-beyond.right}px ${-beyond.bottom}px ${-beyond.left}px`,
            }}
          />
        )}
      </button>
      {drawn ? (
        <Words field={field} widget={widget} value={value} frame={frame} stop={stop} />
      ) : null}
    </>
  );
}

/** What a screen reader says of a field. */
function said({ field, widget }: FieldStop, value: FormField["value"]) {
  const name = field.tooltip ?? field.name;
  if (field.kind === "checkbox" || field.kind === "radio") {
    const meaning = field.widgets?.[widget]?.exportValue;
    return {
      role: field.kind,
      "aria-checked": isOn(field, widget, value),
      "aria-label": field.kind === "radio" && meaning ? `${name}: ${plain(meaning)}` : name,
    };
  }
  const words =
    typeof value === "object" ? value.map(plain).join(", ") : plain(String(value ?? ""));
  // Never a password out loud.
  return { "aria-label": words === "" || field.password ? name : `${name}: ${words}` };
}

/** The words of a field as they are written, over what the page shows of it. */
function Words({
  field,
  widget: which,
  value,
  frame,
  stop,
}: {
  readonly field: FormField;
  readonly widget: number;
  readonly value: FormField["value"];
  readonly frame: PageFrame;
  readonly stop: FieldStop;
}) {
  const { scale } = frame;
  const widget = field.widgets?.[which] ?? { pageIndex: field.pageIndex, rect: field.rect };
  const { layout, type, topOf } = useTextStyle(field, widget, value, scale);
  const was = field.kind === "listbox" || (typeof field.value === "string" && field.value !== "");
  const { textAlign: _, ...letters } = type;
  return (
    <span
      className={styles.words}
      style={{ ...placed(frame, stop), ...(was ? coverOf(widget, scale) : {}) }}
      data-field-words=""
      aria-hidden="true"
    >
      {layout.lines.map((line, i) => (
        <span
          // A line, a row, or a comb's letter, in its place.
          key={i}
          data-chosen={line.chosen === true ? "" : undefined}
          style={{
            ...letters,
            top: topOf(line.y),
            ...(field.kind === "listbox"
              ? { left: 0, right: 0, paddingLeft: line.x * scale }
              : { left: line.x * scale }),
          }}
        >
          {plain(line.text)}
        </span>
      ))}
    </span>
  );
}
