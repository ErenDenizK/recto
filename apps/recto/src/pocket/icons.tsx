/** The Pocket Edition's own icons, of the interface's one family (`design/icons`, DSN-104). */
import type { ReactNode } from 'react';

function Svg({ children }: { children: ReactNode }) {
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
