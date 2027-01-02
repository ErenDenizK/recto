/** The words of a note as a field holds them: a file may break lines with a carriage return. */
import type { Annotation } from '@pdf-editor/engine';

export const wordsOf = (note: Annotation): string => (note.contents ?? '').replace(/\r\n?/g, '\n');
