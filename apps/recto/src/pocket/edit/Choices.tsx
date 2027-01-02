/**
 * What Edit opens (DSN-174): the bar grows into the tools there are, an icon over a word each, Sign
 * last and so at the lower right, under the thumb. Four stand two by two, fewer in one row, and
 * all in one row on a phone lying down. The tray stands until the chosen one is on, so nothing
 * comes between them; what is chosen keeps the ground of a press meanwhile.
 */
import { type ReactNode, useState } from 'react';

import { m } from '../../i18n';
import type { Form } from '../bar/Bar';
import { IconSign } from '../icons';
import type { Sign } from '../use-sign';
import styles from './edit.module.css';
import type { Tools } from './use-tools';

type Offered = Pick<Tools, 'choices' | 'load' | 'start'>;
type Signing = Pick<Sign, 'load' | 'start'>;

export const editForm = (tools: Offered, signing: Signing): Form => ({
  name: 'edit',
  label: m.pocket_edit(),
  tray: true,
  wide: true,
  content: <Choices tools={tools} signing={signing} />,
});

interface ChoiceProps {
  readonly name: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly load: () => void;
  readonly start: () => void;
}

function Choices({ tools, signing }: { readonly tools: Offered; readonly signing: Signing }) {
  /** One answer to one tray, however often it is pressed while its tool comes. */
  const [taken, setTaken] = useState<string | undefined>(undefined);
  const all: readonly ChoiceProps[] = [
    ...tools.choices.map(({ name, entry: { label, Icon } }) => ({
      name,
      label: label(),
      icon: <Icon />,
      load: () => tools.load(name),
      start: () => tools.start(name),
    })),
    {
      name: 'sign',
      label: m.pocket_sign(),
      icon: <IconSign />,
      load: signing.load,
      start: signing.start,
    },
  ];
  return (
    <div className={styles.choices} data-count={all.length}>
      {all.map(({ name, label, icon, load, start }) => (
        <button
          key={name}
          type="button"
          className={styles.choice}
          data-item=""
          data-choice={name}
          data-taken={taken === name || undefined}
          onPointerDown={load}
          onClick={() => {
            if (taken !== undefined) return;
            setTaken(name);
            start();
          }}
        >
          {icon}
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
