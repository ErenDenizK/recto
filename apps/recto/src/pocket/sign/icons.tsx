/** The held signature's own icons, of the interface's one family (DSN-104). */
import { Svg } from '../icons';

export const IconDelete = () => (
  <Svg>
    <path d="M4 6.5h16" />
    <path d="M9 6.5V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v1.5" />
    <path d="M6 6.5 6.8 19a2 2 0 0 0 2 1.9h6.4a2 2 0 0 0 2-1.9L18 6.5" />
    <path d="M10 11v5.5M14 11v5.5" />
  </Svg>
);

export const IconSmaller = () => (
  <Svg>
    <path d="M6 12h12" />
  </Svg>
);

export const IconLarger = () => (
  <Svg>
    <path d="M6 12h12M12 6v12" />
  </Svg>
);
