/** The colour a swatch is painted with (`.swatch`, mark.module.css). */
import type { CSSProperties } from 'react';

export const paint = (colour: string) => ({ '--paint': colour }) as CSSProperties;
