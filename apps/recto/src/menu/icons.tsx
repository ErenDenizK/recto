/**
 * The more menu's icons the design foundation does not have yet (a copy, the language, the
 * appearances, forgetting), drawn as `design/icons` draws: a 24-unit grid shown at 20 px, a
 * 1.75 px stroke, outline only. To be folded into `design/icons` by its lane.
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

/** Save a copy: a file with a second behind it. */
export const IconCopy = () => (
  <Svg>
    <path d="M15.5 6.5h-7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9z" />
    <path d="M4.5 16.5v-12a2 2 0 0 1 2-2h7.5" />
  </Svg>
);

/** The language: a globe. */
export const IconLanguage = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18" />
    <path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z" />
  </Svg>
);

export const IconLight = () => (
  <Svg>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
  </Svg>
);

export const IconNight = () => (
  <Svg>
    <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />
  </Svg>
);

/** As the device is: a screen. */
export const IconDevice = () => (
  <Svg>
    <rect x="3" y="4" width="18" height="12.5" rx="2" />
    <path d="M8.5 20.5h7M12 16.5v4" />
  </Svg>
);

/** Forget everything: a bin. */
export const IconForget = () => (
  <Svg>
    <path d="M4 6.5h16" />
    <path d="M9 6.5V4.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 4.5v2" />
    <path d="M6 6.5l1 13a2 2 0 0 0 2 1.5h6a2 2 0 0 0 2-1.5l1-13" />
  </Svg>
);
