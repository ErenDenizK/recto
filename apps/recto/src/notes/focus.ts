/**
 * Where the focus goes as a note's card opens and closes (DSN-184), and which press closed one. Found
 * through the DOM: the card is mounted within the tap that opens it, when a tablet still lets the
 * keyboard come up.
 */

/** When the press that last closed a card began (its event's time). */
let closing = -1;
export function closeWith(time: number): void {
  closing = time;
}
/** Whether the press begun at `time` closed a card: it does nothing else. */
export const closedBy = (time: number): boolean => time === closing;

/** Puts the caret at the end of the open card's words, or only the focus on the card. */
export function focusCard(caret: boolean): void {
  const card = document.querySelector<HTMLElement>('[data-note-card]:not([data-leaving])');
  const field = card?.querySelector('textarea');
  if (caret && field) {
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
  } else card?.focus({ preventScroll: true });
}

/** The note that takes the focus back once its page lists it, and what holds the focus till then. */
let returning: { readonly id: string; readonly from: Element | null } | undefined;

/** Puts the focus on note `id`, now or once it is there. */
export function returnTo(id: string): void {
  const button = document.querySelector<HTMLElement>(`[data-note="${CSS.escape(id)}"]`);
  if (button) button.focus({ preventScroll: true });
  else returning = { id, from: document.activeElement };
}

/** Whether note `id`, just listed, is the one waited for, and the focus has gone nowhere since. */
export function takesFocus(id: string): boolean {
  if (returning?.id !== id) return false;
  const { from } = returning;
  returning = undefined;
  return document.activeElement === from;
}
