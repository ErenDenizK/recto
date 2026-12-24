/** What was asked of the selected text and could not be done (DSN-164): the shell says it. */
export type TextFailure = 'mark' | 'copy';

const listeners = new Set<(failure: TextFailure) => void>();

/** Calls `heard` with each failure, until the returned function. */
export function onTextFailed(heard: (failure: TextFailure) => void): () => void {
  listeners.add(heard);
  return () => listeners.delete(heard);
}

export function textFailed(failure: TextFailure, error: unknown): void {
  console.warn(`The selected text: ${failure} failed`, error);
  for (const heard of listeners) heard(failure);
}
