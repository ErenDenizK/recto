/**
 * Tools for the tests of the shell alone (`use-tools.test.tsx`, `tray.test.tsx`), in the place of
 * the entries: each is on, off, and says what it was told. No build of the app has them.
 */
import type { DocumentId } from '@pdf-editor/app-core/workspace';
import type { ReactNode } from 'react';

import { IconPen } from '../../design/icons';
import { Action } from '../bar/controls';
import type { Entry, Resident, Tool, ToolState, View } from './tool';
import { OFF } from './tool';

export const fake = {
  loads: [] as string[],
  missing: false,
  /** What the code of a tool waits for before it is there. */
  slow: undefined as Promise<void> | undefined,
  reset(): void {
    fake.loads.length = 0;
    fake.missing = false;
    fake.slow = undefined;
    for (const tool of Object.values(tools)) tool.reset();
  },
};

class Fake implements Tool {
  private state: ToolState = OFF;
  private readonly heard = new Set<() => void>();
  seen: View | undefined;
  ends = true;

  constructor(
    private readonly name: string,
    private readonly screen?: ReactNode,
  ) {}

  readonly getState = () => this.state;
  readonly subscribe = (heard: () => void) => {
    this.heard.add(heard);
    return () => this.heard.delete(heard);
  };
  set(next: Partial<ToolState>): void {
    const { depth = this.state.depth } = next;
    const { screen } = this;
    const form = { name: this.name, label: this.name, content: this.bar() };
    this.state = depth === 0 ? OFF : { ...this.state, holds: true, form, screen, ...next };
    for (const heard of this.heard) heard();
  }
  private bar() {
    return <Action onClick={() => void this.leave()}>End {this.name}</Action>;
  }
  see(view: View): void {
    this.seen = view;
  }
  start(): void {
    this.set({ depth: 1 });
  }
  back(): void {
    this.set({ depth: this.state.depth === 2 ? 1 : 0 });
  }
  leave(): Promise<boolean> {
    if (this.ends) this.set({ depth: 0 });
    return Promise.resolve(this.ends);
  }
  reset(): void {
    this.state = OFF;
    this.ends = true;
    this.seen = undefined;
  }
}

class FakeFields extends Fake implements Resident {
  followed: readonly [DocumentId | undefined, boolean] | undefined;
  follow(document: DocumentId | undefined, allowed: boolean): void {
    this.followed = [document, allowed];
  }
  tap(): boolean {
    return true;
  }
}

export const tools = {
  draw: new Fake('draw'),
  highlight: new Fake('highlight'),
  fields: new FakeFields('fields'),
  pages: new Fake('pages', <div data-testid="grid" />),
};

const entry = <T extends Tool>(name: string, tool: T): Entry<T> => ({
  label: () => name,
  Icon: () => <IconPen />,
  load: async () => {
    fake.loads.push(name);
    if (fake.missing) throw new TypeError('not here');
    await fake.slow;
    return tool;
  },
});

export const marks = {
  draw: entry('draw', tools.draw),
  highlight: entry('highlight', tools.highlight),
};
export const fields = { forms: entry('fields', tools.fields) };
export const grid = { pages: entry('pages', tools.pages) };
