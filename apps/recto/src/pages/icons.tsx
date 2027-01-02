/**
 * The pages mode's icons, drawn as `design/icons` draws its own (a 24-unit grid shown in a 20 px
 * box, a 2 px outline, round ends; decorative, the control carries the label). They live here
 * until the design foundation takes them in.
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

/** A quarter turn clockwise. */
export const IconRotate = () => (
  <Svg>
    <path d="M20 12a8 8 0 1 1-2.6-5.9" />
    <path d="M20 4v4.5h-4.5" />
  </Svg>
);

/** The two corners of a frame, one over the other. */
export const IconCrop = () => (
  <Svg>
    <path d="M7 2.5V15a2 2 0 0 0 2 2h12.5" />
    <path d="M2.5 7H15a2 2 0 0 1 2 2v12.5" />
  </Svg>
);

export const IconDuplicate = () => (
  <Svg>
    <rect width="12" height="12" x="9" y="9" rx="2" />
    <path d="M5 15a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2" />
  </Svg>
);

/** The pages out into a file of their own. */
export const IconExtract = () => (
  <Svg>
    <path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    <path d="M13 11l8-8" />
    <path d="M15.5 3H21v5.5" />
  </Svg>
);

export const IconDelete = () => (
  <Svg>
    <path d="M4 6.5h16" />
    <path d="M9.5 3h5" />
    <path d="M6 6.5l.9 12.6a2 2 0 0 0 2 1.9h6.2a2 2 0 0 0 2-1.9L18 6.5" />
  </Svg>
);

/** A page with nothing on it: `IconFile` without its lines. */
export const IconBlank = () => (
  <Svg>
    <path d="M14.5 2.5h-8a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-12z" />
    <path d="M14 2.5v4A1.5 1.5 0 0 0 15.5 8h4" />
  </Svg>
);

/** Pages, in. */
export const IconInsert = () => (
  <Svg>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5" />
    <path d="M12 11.5v6" />
    <path d="M9 14.5h6" />
  </Svg>
);

/** Every page: a frame's corners round a check. */
export const IconSelectAll = () => (
  <Svg>
    <path d="M4 8V6a2 2 0 0 1 2-2h2" />
    <path d="M16 4h2a2 2 0 0 1 2 2v2" />
    <path d="M20 16v2a2 2 0 0 1-2 2h-2" />
    <path d="M8 20H6a2 2 0 0 1-2-2v-2" />
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </Svg>
);
