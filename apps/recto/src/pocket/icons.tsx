/** The Pocket Edition's own icons, of the interface's one family (`design/icons`, DSN-104). */
import type { ReactNode } from 'react';

export function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Two documents, one behind the other: where all of them are. */
export const IconDocuments = () => (
  <Svg>
    <path d="M8 6.5h9.5a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H9.5a2 2 0 0 1-2-2V8.5" />
    <path d="M4.5 16V5a2 2 0 0 1 2-2H15" />
  </Svg>
);

/** A sheet on its way out: to another app. */
export const IconShare = () => (
  <Svg>
    <path d="M12 15V3.5" />
    <path d="M7.8 7.4 12 3.2l4.2 4.2" />
    <path d="M8 11H6.5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H16" />
  </Svg>
);

/** The same, down onto this device. */
export const IconKeep = () => (
  <Svg>
    <path d="M12 3.5V15" />
    <path d="M7.8 11.1 12 15.3l4.2-4.2" />
    <path d="M4.5 16.5V19a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2.5" />
  </Svg>
);

export const IconDone = () => (
  <Svg>
    <path d="m5.5 12.5 4.3 4.3L18.5 7.6" />
  </Svg>
);

export const IconLeft = () => (
  <Svg>
    <path d="m15 6-6 6 6 6" />
  </Svg>
);

export const IconRight = () => (
  <Svg>
    <path d="m9 6 6 6-6 6" />
  </Svg>
);

/** A signature on its line. */
export const IconSign = () => (
  <Svg>
    <path d="m21 17-2.2-1.9a.5.5 0 0 0-.8.4v.5a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1c0-2.5-4-4-8.5-4a1 1 0 0 0 0 5c4.2 0 4.7-11.3 5.7-13.5a2.5 2.5 0 1 1 3.3 3.3" />
    <path d="M3 21h18" />
  </Svg>
);

/** The caret of a text field: edit text. The path is `edit/icons.tsx`'s. */
export const IconEditText = () => (
  <Svg>
    <path d="M17 22h-1a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4h1" />
    <path d="M7 22h1a4 4 0 0 0 4-4v-1" />
    <path d="M7 2h1a4 4 0 0 1 4 4v1" />
  </Svg>
);

export const IconBold = () => (
  <Svg>
    <path d="M7 12h7.5a4 4 0 0 1 0 8H8a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5.5a4 4 0 0 1 0 8" />
  </Svg>
);

export const IconItalic = () => (
  <Svg>
    <path d="M10.5 4H18M6 20h7.5M14.5 4l-5 16" />
  </Svg>
);

/* The pages' own, as `pages/icons.tsx` draws them; that file brings the large screen's glass. */

/** A quarter turn clockwise. */
export const IconTurn = () => (
  <Svg>
    <path d="M20 12a8 8 0 1 1-2.6-5.9" />
    <path d="M20 4v4.5h-4.5" />
  </Svg>
);

export const IconRemove = () => (
  <Svg>
    <path d="M4 6.5h16" />
    <path d="M9.5 3h5" />
    <path d="M6 6.5l.9 12.6a2 2 0 0 0 2 1.9h6.2a2 2 0 0 0 2-1.9L18 6.5" />
  </Svg>
);

/** To another place in the row. */
export const IconMove = () => (
  <Svg>
    <path d="M4 7.5h16M8 3.5l-4 4 4 4" />
    <path d="M20 16.5H4M16 12.5l4 4-4 4" />
  </Svg>
);

/** Pages, in. */
export const IconAdd = () => (
  <Svg>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5" />
    <path d="M12 11.5v6" />
    <path d="M9 14.5h6" />
  </Svg>
);

export const IconBlankPage = () => (
  <Svg>
    <path d="M14.5 2.5h-8a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-12z" />
    <path d="M14 2.5v4A1.5 1.5 0 0 0 15.5 8h4" />
  </Svg>
);

/** The page as it is, with its lines on it: two plain sheets stand beside it in the bar. */
export const IconWrittenPage = () => (
  <Svg>
    <path d="M14.5 2.5h-8a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-12z" />
    <path d="M14 2.5v4A1.5 1.5 0 0 0 15.5 8h4" />
    <path d="M8.5 12.5h7M8.5 16.5h4.5" />
  </Svg>
);
