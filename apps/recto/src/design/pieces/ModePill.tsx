/**
 * The mode pill: the three modes (read, mark up, pages) as icons in one piece at the top
 * (DSN-101 item 2). One is selected; its fill slides to the next one chosen. A mode not built
 * yet is shown disabled, its name still in its tooltip (DSN-105).
 */
import type { ReactNode } from 'react';

import { ctls, type Rect } from '../system';
import { IconButton } from './IconButton';
import { Piece } from './Piece';

export interface Mode<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon: ReactNode;
  readonly disabled?: boolean;
}

interface ModePillProps<T extends string> {
  label: string;
  rect: Rect;
  modes: readonly Mode<T>[];
  value: T;
  onChange: (value: T) => void;
}

export function ModePill<T extends string>({
  label,
  rect,
  modes,
  value,
  onChange,
}: ModePillProps<T>) {
  const index = modes.findIndex((m) => m.value === value);
  return (
    <Piece
      name="mode"
      label={label}
      rect={rect}
      items={ctls(modes.length)}
      selected={[index < 0 ? null : index]}
    >
      {modes.map((m) => (
        <IconButton
          key={m.value}
          label={m.label}
          selected={m.value === value}
          disabled={m.disabled}
          onClick={() => onChange(m.value)}
        >
          {m.icon}
        </IconButton>
      ))}
    </Piece>
  );
}
