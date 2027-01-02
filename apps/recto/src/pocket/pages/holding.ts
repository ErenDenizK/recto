/**
 * What a finger on the pages means (DSN-179), without the DOM: a page held is lifted, then dragged
 * or, let go where it is, chosen; a finger that moves first is scrolling. While pages wait for
 * their new place (`placing`) a finger carries them from the moment it lands. A second finger, or
 * the browser taking the first, puts everything back.
 */
import { TOUCH_SLOP } from '../../pages/input';

type Stage = 'rest' | 'pressed' | 'lifted' | 'dragged';

export class Holding {
  private stage: Stage = 'rest';
  private pointer = -1;
  private at = { x: 0, y: 0 };
  /** The press was more than a tap: the click after it is not one. */
  private spent = false;

  /** Whether the finger is this grid's and no longer the browser's. */
  get own(): boolean {
    return this.stage === 'lifted' || this.stage === 'dragged';
  }
  get dragging(): boolean {
    return this.stage === 'dragged';
  }

  press(pointer: number, x: number, y: number, placing: boolean): 'back' | 'drag' | undefined {
    if (this.stage !== 'rest') return this.cancel();
    this.pointer = pointer;
    this.at = { x, y };
    this.spent = placing;
    this.stage = placing ? 'dragged' : 'pressed';
    return placing ? 'drag' : undefined;
  }

  /** The finger has stayed for as long as a hold takes: whether it lifts the page. */
  hold(): boolean {
    if (this.stage !== 'pressed') return false;
    this.stage = 'lifted';
    this.spent = true;
    return true;
  }

  move(pointer: number, x: number, y: number): 'scroll' | 'drag' | undefined {
    if (pointer !== this.pointer) return undefined;
    const far = Math.hypot(x - this.at.x, y - this.at.y) > TOUCH_SLOP;
    if (!far) return undefined;
    if (this.stage === 'pressed') {
      this.stage = 'rest';
      this.spent = true;
      return 'scroll';
    }
    if (this.stage !== 'lifted') return undefined;
    this.stage = 'dragged';
    return 'drag';
  }

  lift(pointer: number): 'choose' | 'drop' | undefined {
    if (pointer !== this.pointer) return undefined;
    const { stage } = this;
    this.stage = 'rest';
    return stage === 'lifted' ? 'choose' : stage === 'dragged' ? 'drop' : undefined;
  }

  /** Nothing comes of it; `back` when a page was in the hand. */
  cancel(): 'back' | undefined {
    const { own } = this;
    this.stage = 'rest';
    this.spent = true;
    return own ? 'back' : undefined;
  }

  /** Whether the click that comes now is the end of something else; the next one is not. */
  wasMore(): boolean {
    const { spent } = this;
    this.spent = false;
    return spent;
  }
}
