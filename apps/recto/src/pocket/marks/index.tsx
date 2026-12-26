/** Draw and highlight on the phone (DSN-176): their bar and what lies over the pages. */
import { useEffect, useState, useSyncExternalStore } from "react";

import { IconEraser, IconUndo } from "../../design/icons";
import { m } from "../../i18n";
import { colourName, pocketMarks, useChoice } from "../../mark/choice";
import type { Form } from "../bar/Bar";
import { Action, Control, Swatch } from "../bar/controls";
import { failedForm } from "../edit/failed";
import { useUndo } from "../edit/steps";
import { Marking, type Views } from "./marking";
import styles from "./marks.module.css";
import { Marks } from "./WordLayer";

const NAMES = {
  pen: { name: "draw", label: () => m.pocket_draw(), said: () => m.pocket_draw_on() },
  highlighter: {
    name: "highlight",
    label: () => m.pocket_highlight(),
    said: () => m.pocket_highlight_on(),
  },
} as const;

const views: Views = {
  form: (own, away): Form => {
    const { name, label } = NAMES[own.kind];
    return { name, label: label(), away, content: <Tools own={own} /> };
  },
  failed: (own) => failedForm(m.pocket_mark_failed(), () => own.back()),
  overlay: (own) => (page) => <Marks own={own} page={page} />,
};

export const draw = new Marking("pen", views);
export const highlight = new Marking("highlighter", views);

function Tools({ own }: { readonly own: Marking }) {
  const { erasing } = useSyncExternalStore(own.subscribe, own.look);
  const choice = useChoice();
  const undo = useUndo();
  const { pens, tints } = pocketMarks(choice);
  const pen = own.kind === "pen";
  const colours = pen ? pens.map(({ colour }) => colour) : tints;
  const taken = pen ? choice.pen : choice.highlight;
  return (
    <>
      <Told text={NAMES[own.kind].said()} />
      <Control label={m.undo()} disabled={undo === undefined} onClick={undo}>
        <IconUndo />
      </Control>
      <div
        role="group"
        className={styles.colours}
        aria-label={pen ? m.pens_label() : m.highlighter_style_label()}
      >
        {colours.map((colour, i) => (
          <Swatch
            key={i}
            label={colourName(colour)}
            colour={colour}
            on={!erasing && i === taken}
            onClick={() => own.take(i)}
          />
        ))}
      </div>
      <Control label={m.tool_eraser()} aria-pressed={erasing} onClick={() => own.erase()}>
        <span className={styles.eraser}>
          <IconEraser />
        </span>
      </Control>
      <Action onClick={() => own.back()}>{m.pocket_done()}</Action>
    </>
  );
}

/** Said to a screen reader as the tool starts: a status is heard when it changes, not as it comes. */
function Told({ text }: { readonly text: string }) {
  const [said, setSaid] = useState("");
  useEffect(() => {
    const frame = requestAnimationFrame(() => setSaid(text));
    return () => cancelAnimationFrame(frame);
  }, [text]);
  return (
    <p className={styles.told} role="status">
      {said}
    </p>
  );
}
