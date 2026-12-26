/**
 * Handing some pages over (DSN-179), in the steps and the words of the whole document's Share
 * (`pocket/share.ts`): the sheet opens from the press itself where the file is made in time, else
 * the ready file waits for a second press; one the sheet refuses can be saved to the device.
 */
import {
  canShareFiles,
  downloadBlob,
  type ReadyFile,
  type ReadyResult,
  shareFile,
} from '@pdf-editor/app-core/save';

import type { Share, Sharing } from '../share';

/** Making the file is said only if it takes this long; that it was saved, for so long. */
const PREPARING_MS = 300;
const SAID_MS = 2200;

export class Handing implements Share {
  now: Sharing | undefined;
  /** It takes long enough to be said. */
  slow = false;
  readonly sheet = canShareFiles();
  private making = new AbortController();
  private timer = 0;

  constructor(
    /** The pages to hand over now, or none. */
    private readonly pages: {
      readonly make: (signal: AbortSignal, lock: boolean) => Promise<ReadyResult>;
      readonly losesPassword: () => boolean;
    },
    private readonly onChange: () => void,
  ) {}

  private set(now: Sharing | undefined): void {
    window.clearTimeout(this.timer);
    this.now = now;
    this.slow = false;
    if (now?.kind === 'preparing') {
      this.timer = window.setTimeout(() => {
        this.slow = true;
        this.onChange();
      }, PREPARING_MS);
    } else if (now?.kind === 'saved') {
      this.timer = window.setTimeout(this.close, SAID_MS);
    }
    this.onChange();
  }

  readonly begin = () => undefined;
  readonly press = (): void => {
    if (this.now?.kind === 'preparing') return;
    if (this.pages.losesPassword()) this.set({ kind: 'password', failed: false });
    else void this.make();
  };
  readonly go = (): void => {
    if (this.now?.kind === 'ready') void this.send(this.now.ready, true);
    else void this.make(!(this.now?.kind === 'password' && this.now.failed));
  };
  readonly save = (): void => {
    if (this.now?.kind === 'refused') this.keep(this.now.ready);
  };
  readonly close = (): void => {
    this.making.abort();
    if (this.now !== undefined) this.set(undefined);
  };

  private async make(lock = true): Promise<void> {
    this.making.abort();
    const { signal } = (this.making = new AbortController());
    this.set({ kind: 'preparing' });
    const made = await this.pages.make(signal, lock);
    if (signal.aborted) return;
    if (made.ok) await this.send(made.ready, false);
    else if (made.code === 'lock-failed') this.set({ kind: 'password', failed: true });
    else this.set({ kind: 'failed' });
  }

  private async send(ready: ReadyFile, second: boolean): Promise<void> {
    if (!this.sheet) {
      this.keep(ready);
      return;
    }
    const { signal } = this.making;
    this.set(undefined);
    const outcome = await shareFile(ready);
    if (signal.aborted) return;
    if (outcome === 'press' && !second) this.set({ kind: 'ready', ready });
    else if (outcome === 'press' || outcome === 'refused') this.set({ kind: 'refused', ready });
  }

  private keep({ file }: ReadyFile): void {
    try {
      downloadBlob(file, file.name);
    } catch {
      this.set({ kind: 'failed' });
      return;
    }
    this.set({ kind: 'saved' });
  }
}
