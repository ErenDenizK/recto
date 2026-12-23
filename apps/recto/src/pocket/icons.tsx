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
