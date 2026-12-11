/**
 * Find's icons, drawn as `design/icons` draws its own (a 24-unit grid shown in a 20 px box, a
 * 1.75 px outline, round ends; decorative, the control carries the label). They live here until
 * the design foundation takes them in.
 */
import type { ReactNode } from 'react';

import { ICON } from '../design';

const STROKE = (1.75 * 24) / ICON;

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      width={ICON}
      height={ICON}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-icon=""
    >
      {children}
    </svg>
  );
}

/** The previous match: up the document. */
export const IconPrevious = () => (
  <Svg>
    <path d="m6 15 6-6 6 6" />
  </Svg>
);

/** The next match: down the document. */
export const IconNext = () => (
  <Svg>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);
