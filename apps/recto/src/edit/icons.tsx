/**
 * The edit rail's icons the design foundation does not have yet (edit text in place, images,
 * signing, notes, the check that marks the default signature, and the shapes tool's four kinds), drawn as `design/icons` draws: a 24-unit grid shown at 22 px, a 2 px stroke,
 * outline only. To be folded into `design/icons` by its lane.
 */
import type { ReactNode } from 'react';

import { ICON, ICON_STROKE } from '../design';

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      width={ICON}
      height={ICON}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE}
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

/** A text cursor: editing the text where it stands. */
export const IconEditText = () => (
  <Svg>
    <path d="M17 22h-1a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4h1" />
    <path d="M7 22h1a4 4 0 0 0 4-4v-1" />
    <path d="M7 2h1a4 4 0 0 1 4 4v1" />
  </Svg>
);

export const IconImage = () => (
  <Svg>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="9" cy="9" r="2" />
    <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
  </Svg>
);

export const IconSign = () => (
  <Svg>
    <path d="m21 17-2.2-1.9a.5.5 0 0 0-.8.4v.5a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1c0-2.5-4-4-8.5-4a1 1 0 0 0 0 5c4.2 0 4.7-11.3 5.7-13.5a2.5 2.5 0 1 1 3.3 3.3" />
    <path d="M3 21h18" />
  </Svg>
);

/** A sheet with its corner folded and a line of writing, as the note looks on the page. */
export const IconNote = () => (
  <Svg>
    <path d="M15 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10Z" />
    <path d="M15 21v-4a2 2 0 0 1 2-2h4" />
    <path d="M8 9h8" />
  </Svg>
);

/** The default signature's mark in the card's list. */
export const IconCheck = () => (
  <Svg>
    <path d="M20 6 9 17l-5-5" />
  </Svg>
);

/** The shapes tool's kinds (DSN-117), each drawn as the page draws it: outline only. */
export const IconRectangle = () => (
  <Svg>
    <rect x="3" y="5" width="18" height="14" />
  </Svg>
);

export const IconEllipse = () => (
  <Svg>
    <ellipse cx="12" cy="12" rx="9" ry="7" />
  </Svg>
);

export const IconLine = () => (
  <Svg>
    <path d="M4 20 20 4" />
  </Svg>
);

export const IconArrow = () => (
  <Svg>
    <path d="M4 20 20 4" />
    <path d="M11 4h9v9" />
  </Svg>
);

/** The eraser takes the whole stroke: what it met is going, all of it (DSN-131). */
export const IconEraseStroke = () => (
  <Svg>
    <path
      d="M1.6 18c1.3-4.3 2.8-6.6 5.2-7.6M17.2 13.6c2.4-1 3.9-3.3 5.2-7.6"
      strokeDasharray="0.1 3.5"
      strokeWidth={ICON_STROKE * 1.25}
    />
    <circle cx="12" cy="12" r="4.75" />
  </Svg>
);

/** The eraser takes what it passes over: the line stays on both sides of it (DSN-131). */
export const IconErasePart = () => (
  <Svg>
    <path d="M1.6 18c1.3-4.3 2.8-6.6 5.2-7.6M17.2 13.6c2.4-1 3.9-3.3 5.2-7.6" />
    <circle cx="12" cy="12" r="4.75" />
  </Svg>
);
