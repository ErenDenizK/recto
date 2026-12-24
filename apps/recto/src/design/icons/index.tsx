/**
 * The interface's icons (DSN-104): one family, drawn on a 24-unit grid and shown in a 22 px box,
 * its line 2 px wide as shown. Outline only; a selected control changes its ink, not
 * its icon. Decorative: the control that holds an icon carries the label.
 */
import type { ReactNode } from 'react';

import { ICON, ICON_STROKE } from '../system';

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

export const IconRead = () => (
  <Svg>
    <path d="M12 7v14" />
    <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
  </Svg>
);

export const IconMark = () => (
  <Svg>
    <path d="M15.7 21.3a1 1 0 0 1-1.4 0l-1.6-1.6a1 1 0 0 1 0-1.4l5.6-5.6a1 1 0 0 1 1.4 0l1.6 1.6a1 1 0 0 1 0 1.4z" />
    <path d="m18 13-1.4-6.9a1 1 0 0 0-.7-.8L3.2 2a1 1 0 0 0-1.2 1.2l3.3 12.7a1 1 0 0 0 .8.7L13 18" />
    <path d="m2.3 2.3 7.3 7.3" />
    <circle cx="11" cy="11" r="2" />
  </Svg>
);

export const IconPages = () => (
  <Svg>
    <rect width="7" height="7" x="3" y="3" rx="1.5" />
    <rect width="7" height="7" x="14" y="3" rx="1.5" />
    <rect width="7" height="7" x="14" y="14" rx="1.5" />
    <rect width="7" height="7" x="3" y="14" rx="1.5" />
  </Svg>
);

export const IconSearch = () => (
  <Svg>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.9-3.9" />
  </Svg>
);

export const IconMore = () => (
  <Svg>
    <circle cx="5" cy="12" r="1" fill="currentColor" />
    <circle cx="12" cy="12" r="1" fill="currentColor" />
    <circle cx="19" cy="12" r="1" fill="currentColor" />
  </Svg>
);

export const IconUndo = () => (
  <Svg>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Svg>
);

export const IconRedo = () => (
  <Svg>
    <path d="m15 14 5-5-5-5" />
    <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  </Svg>
);

export const IconPen = () => (
  <Svg>
    <path d="M21.2 6.8a2.8 2.8 0 0 0-4-4L3.8 16.2a2 2 0 0 0-.5.8L2 21.4a.5.5 0 0 0 .6.6L7 20.7a2 2 0 0 0 .8-.5z" />
    <path d="m15 5 4 4" />
  </Svg>
);

export const IconHighlighter = () => (
  <Svg>
    <path d="m9 11-6 6v3h9l3-3" />
    <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
  </Svg>
);

export const IconUnderline = () => (
  <Svg>
    <path d="M6 4v6a6 6 0 0 0 12 0V4" />
    <path d="M4 20h16" />
  </Svg>
);

export const IconStrikethrough = () => (
  <Svg>
    <path d="M16 4H9a3 3 0 0 0-2.8 4" />
    <path d="M14 12a4 4 0 0 1 0 8H6" />
    <path d="M4 12h16" />
  </Svg>
);

export const IconCopy = () => (
  <Svg>
    <rect x="8" y="8" width="14" height="14" rx="2" />
    <path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2" />
  </Svg>
);

export const IconText = () => (
  <Svg>
    <path d="M12 4v16" />
    <path d="M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2" />
    <path d="M9 20h6" />
  </Svg>
);

export const IconShapes = () => (
  <Svg>
    <rect x="3" y="12" width="9" height="9" rx="1.5" />
    <circle cx="16" cy="8" r="5" />
  </Svg>
);

export const IconEraser = () => (
  <Svg>
    <path d="M21 21H8a2 2 0 0 1-1.4-.6l-4-4a2 2 0 0 1 0-2.8l10-10a2 2 0 0 1 2.8 0l6 6a2 2 0 0 1 0 2.8L12.8 21" />
    <path d="m5.1 11.1 8.8 8.8" />
  </Svg>
);

/** A lasso: the select tool draws one round what it takes (DSN-131). */
export const IconSelect = () => (
  <Svg>
    <path d="M7 14.9C4.6 13.9 3 12.1 3 10c0-3.3 4-6 9-6s9 2.7 9 6-4 6-9 6c-.7 0-1.3 0-2-.1" />
    <circle cx="8.3" cy="16" r="1.7" />
    <path d="M8.3 17.700c.1 1.5-.7 2.5-2.3 3.3" />
  </Svg>
);

export const IconLock = () => (
  <Svg>
    <rect width="16" height="11" x="4" y="11" rx="2.5" />
    <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
  </Svg>
);

export const IconFile = () => (
  <Svg>
    <path d="M14.5 2.5h-8a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-12z" />
    <path d="M14 2.5v4A1.5 1.5 0 0 0 15.5 8h4" />
    <path d="M8.5 13h7M8.5 17h5" />
  </Svg>
);

export const IconSample = () => (
  <Svg>
    <path d="M14.5 2.5h-8a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-12z" />
    <path d="M14 2.5v4A1.5 1.5 0 0 0 15.5 8h4" />
    <path d="m9 15 2 2 4-4" />
  </Svg>
);

export const IconInfo = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 16v-4" />
    <path d="M12 8h.01" />
  </Svg>
);

export const IconPrint = () => (
  <Svg>
    <path d="M6 9V3h12v6" />
    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
    <rect x="6" y="14" width="12" height="7" rx="1" />
  </Svg>
);

export const IconClose = () => (
  <Svg>
    <path d="M17 7 7 17M7 7l10 10" />
  </Svg>
);
