/** The outline's icon, drawn as `design/icons` draws its own: headings, one under another. */
import { ICON, ICON_STROKE } from '../design/system';

export const IconOutline = () => (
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
    <path d="M4 6h16" />
    <path d="M9 12h11" />
    <path d="M9 18h11" />
    <path d="M4 12h.01" />
    <path d="M4 18h.01" />
  </svg>
);
