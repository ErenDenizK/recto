/**
 * Pending password questions for encrypted files. The engine service asks through the prompt
 * the app sets (`getEngineService().setPasswordPrompt(requestPassword)`); questions queue up
 * when several locked files are opened at once, and the app's dialog answers them one at a
 * time (`answerPassword`). Passwords are never stored here: an answer goes straight to the
 * engine, which keeps it in memory only.
 *
 * Ported from the old app's `state/password-store.ts`, on `zustand/vanilla`.
 */
import { createStore } from 'zustand/vanilla';

export interface PasswordRequest {
  readonly id: number;
  readonly fileName: string;
  /** A password was already tried and rejected. */
  readonly incorrect: boolean;
}

export interface PasswordState {
  readonly queue: readonly PasswordRequest[];
}

export const passwordStore = createStore<PasswordState>()(() => ({ queue: [] }));

const resolvers = new Map<number, (password: string | null) => void>();
let counter = 0;

/** Asks the person for a password; resolves to null when they skip the file. */
export function requestPassword(request: {
  readonly fileName: string;
  readonly incorrect: boolean;
}): Promise<string | null> {
  counter += 1;
  const id = counter;
  return new Promise((resolve) => {
    resolvers.set(id, resolve);
    // A retry after a wrong password goes first, so the person stays on the same file.
    const entry: PasswordRequest = { id, ...request };
    passwordStore.setState((s) => ({
      queue: request.incorrect ? [entry, ...s.queue] : [...s.queue, entry],
    }));
  });
}

/** Answers question `id`: the password, or null to skip the file. */
export function answerPassword(id: number, password: string | null): void {
  const resolve = resolvers.get(id);
  resolvers.delete(id);
  passwordStore.setState((s) => ({ queue: s.queue.filter((r) => r.id !== id) }));
  resolve?.(password);
}

/** Skips every pending question (each resolves to null) and empties the queue (tests). */
export function resetPasswords(): void {
  const pending = [...resolvers.values()];
  resolvers.clear();
  passwordStore.setState({ queue: [] });
  for (const resolve of pending) resolve(null);
}
