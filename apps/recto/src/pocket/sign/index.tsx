/** Signing on the phone (DSN-156), loaded with the first press on Sign: its forms of the bar. */
import { useRef, useState } from 'react';

import { IconPen, IconClose } from '../../design/icons';
import { m } from '../../i18n';
import { setPageOverlay } from '../../reader/overlay';
import type { Form } from '../bar/Bar';
import bar from '../bar/bar.module.css';
import { Action, Control } from '../bar/controls';
import { IconDelete, IconLarger, IconSmaller } from './icons';
import { PAD } from './ink';
import { LaidOn } from './Laid';
import { Pad } from './Pad';
import { type Signing, signing } from './signing';
import styles from './sign.module.css';

/** Signing begins: what is held shows over the pages from now on. */
export function sign(): Signing {
  const own = signing();
  laid ??= setPageOverlay((page) => <LaidOn sign={own} page={page} />);
  return own;
}
let laid: (() => void) | undefined;

/** The bar's form while signing. */
export function signForm(own: Signing, mode: 'pad' | 'held'): Form {
  if (mode === 'pad') {
    return {
      name: 'pad',
      label: m.sign_pad(),
      tray: true,
      wide: true,
      content: <PadForm sign={own} />,
    };
  }
  return {
    name: 'held-sign',
    label: m.sign_selected(),
    content: (
      <>
        <Control label={m.sign_delete()} onClick={() => own.remove()}>
          <IconDelete />
        </Control>
        {/* One that is on the page already is moved, sized or deleted, not written anew. */}
        {own.held?.was ? null : (
          <Control label={m.sign_new()} onClick={() => own.renew()}>
            <IconPen />
          </Control>
        )}
        <Control label={m.pocket_sign_smaller()} onClick={() => own.size(-1)}>
          <IconSmaller />
        </Control>
        <Control label={m.pocket_sign_larger()} onClick={() => own.size(1)}>
          <IconLarger />
        </Control>
        <Action onClick={() => own.done()}>{m.pocket_sign_done()}</Action>
      </>
    ),
  };
}

function PadForm({ sign: own }: { readonly sign: Signing }) {
  const [inked, setInked] = useState(() => !own.ink.empty);
  const sheet = useRef<HTMLCanvasElement>(null);
  const place = () => {
    const box = sheet.current?.getBoundingClientRect();
    if (!box) return;
    const k = box.width / PAD.width;
    void own.placeInk({ left: box.left, top: box.top - PAD.top * k, k });
  };
  return (
    <>
      <Pad sign={own} sheet={sheet} inked={inked} onInk={setInked} />
      <p className={styles.honest} data-item="">
        {m.sign_honest()}
      </p>
      <div className={bar.answers}>
        <Control label={m.notice_close()} onClick={() => own.close()}>
          <IconClose />
        </Control>
        <Action
          quiet
          disabled={!inked}
          onClick={() => {
            own.ink.clear();
            setInked(false);
          }}
        >
          {m.sign_clear()}
        </Action>
        <Action disabled={!inked} onClick={place}>
          {m.pocket_sign_place()}
        </Action>
      </div>
    </>
  );
}
