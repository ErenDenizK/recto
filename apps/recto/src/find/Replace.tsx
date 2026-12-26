/**
 * Replace, find's second row (DSN-182): the word to stand in the matches' place, Replace for the
 * one in view and All for every one. It is there while find is open in the edit mode and nowhere
 * else, so no control opens it; it comes and goes as every popup does (`Beside`, DSN-123).
 *
 * - **All** goes on by itself: its button reads Stop, both fields stand still, and find's count
 *   falls as the words are written. Stop, Escape, closing find and leaving the mode end it.
 * - **Keys.** Enter in the field is Replace; Escape stops All, else closes find; Mod+Z right after a
 *   replacement, the field unchanged since, takes the replacement back.
 * - What it says is in the offer's line (`write.ts`).
 */
import { Toolbar } from '@base-ui/react/toolbar';
import { searchStore } from '@pdf-editor/app-core/search';
import { type KeyboardEvent, type RefObject, useEffect, useState } from 'react';

import { Beside, capLength, type Rect, textWidth, useStage } from '../design';
import pieceStyles from '../design/pieces/pieces.module.css';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import styles from './find.module.css';
import { IconReplace } from './icons';
import { replacePlace } from './layout';
import {
  forgetMade,
  replaceAll,
  replaceOne,
  replacing,
  stopReplacing,
  undoReplacement,
} from './replacing';

interface ReplaceProps {
  /** Find is open, and the edit mode is on with it. */
  readonly finding: boolean;
  readonly editing: boolean;
  /** Find's piece, which it stands under, and the rail where it is docked right. */
  readonly under: Rect;
  readonly railRight: Rect | null;
  readonly fieldRef: RefObject<HTMLInputElement | null>;
  /** Mod+H asked for the field before the row was there: it takes the focus as it comes. */
  readonly wantedRef: RefObject<boolean>;
  readonly onClose: () => void;
}

export function Replace({
  finding,
  editing,
  under,
  railRight,
  fieldRef,
  wantedRef,
  onClose,
}: ReplaceProps) {
  const { sys: s } = useStage();
  const [words, setWords] = useState('');
  // The word goes with find, as find's own does.
  if (!finding && words !== '') setWords('');
  const open = finding && editing;
  useEffect(() => (open ? stopReplacing : undefined), [open]);

  // As long as the longer of its two words, so nothing moves as All turns into Stop.
  const oneCap = capLength(textWidth(m.replace_one()));
  const allCap = capLength(Math.max(textWidth(m.replace_all()), textWidth(m.replace_stop())));
  const place = replacePlace(s, under, [oneCap, allCap], railRight);
  return (
    <Beside
      name="replace"
      label={m.replace_piece()}
      at={
        open
          ? {
              anchor: under,
              rect: place.rect,
              items: place.items,
              content: () => (
                <Row
                  words={words}
                  onWords={(next) => {
                    forgetMade();
                    setWords(next);
                  }}
                  caps={[oneCap, allCap]}
                  fieldRef={fieldRef}
                  wantedRef={wantedRef}
                  onClose={onClose}
                />
              ),
            }
          : null
      }
    />
  );
}

interface RowProps extends Pick<ReplaceProps, 'fieldRef' | 'wantedRef' | 'onClose'> {
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly caps: readonly [one: number, all: number];
}

function Row({ words, onWords, caps, fieldRef, wantedRef, onClose }: RowProps) {
  const running = useStore(replacing, (r) => r.running);
  const count = useStore(searchStore, (f) => f.hits.length);
  const none = useStore(searchStore, (f) => f.current < 0);
  const searching = useStore(searchStore, (f) => f.status === 'searching');
  useEffect(() => {
    if (!wantedRef.current) return;
    wantedRef.current = false;
    fieldRef.current?.focus({ preventScroll: true });
  }, [fieldRef, wantedRef]);
  const all = running === 'all';

  const onKeyDown = (event: KeyboardEvent) => {
    const inField = event.target === fieldRef.current;
    const z = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (all) stopReplacing();
      else onClose();
    } else if (event.key === 'Enter' && inField) {
      event.preventDefault();
      if (!none) replaceOne(words);
    } else if (z && event.key.toLowerCase() === 'z' && inField && undoReplacement()) {
      event.preventDefault();
    }
  };

  return (
    <>
      <label className={`${styles.field} ${styles.fills}`}>
        <span className={styles.lead}>
          <IconReplace />
        </span>
        <span className={styles.said}>{m.replace_field()}</span>
        <Toolbar.Input
          ref={fieldRef}
          className={styles.input}
          data-replace-field=""
          type="text"
          value={words}
          placeholder={m.replace_field()}
          autoComplete="off"
          spellCheck={false}
          readOnly={running !== null}
          onChange={(event) => onWords(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </label>
      <Toolbar.Button
        className={`${pieceStyles.cap} ${styles.act}`}
        data-cap=""
        data-replace="one"
        style={{ width: caps[0] }}
        disabled={none || running !== null}
        onClick={() => replaceOne(words)}
        onKeyDown={onKeyDown}
      >
        {m.replace_one()}
      </Toolbar.Button>
      <Toolbar.Button
        className={`${pieceStyles.cap} ${styles.act}`}
        data-cap=""
        data-replace={all ? 'stop' : 'all'}
        style={{ width: caps[1] }}
        disabled={!all && (count === 0 || searching || running !== null)}
        aria-label={all ? undefined : m.replace_all_label({ count })}
        onClick={() => (all ? stopReplacing() : replaceAll(words))}
        onKeyDown={onKeyDown}
      >
        {all ? m.replace_stop() : m.replace_all()}
      </Toolbar.Button>
    </>
  );
}
