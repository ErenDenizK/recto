/**
 * The image tool's pill (DSN-112): with nothing selected, a short line and Add image in the
 * bottom band; with an image selected, Replace and Delete beside the image (DSN-128); a refused
 * change says why in it. Both Add image and Replace open the file picker for the formats the
 * image core takes (`IMAGE_ACCEPT`).
 */
import { IMAGE_ACCEPT } from '@pdf-editor/app-core/images';
import { viewStore } from '@pdf-editor/app-core/viewer';
import { type ChangeEvent, useRef } from 'react';

import type { Rect } from '../design';
import { m } from '../i18n';
import { useStore } from '../reader/use-store';
import { type BandAction, BandPiece } from './BandPiece';
import styles from './edit.module.css';
import {
  addToPage,
  deleteSelected,
  type ImageAction,
  imagePill,
  imageStore,
  replaceSelected,
} from './images';
import { imageRefusalWords } from './words';

const LABEL: Record<ImageAction, () => string> = {
  add: () => m.edit_image_add(),
  replace: () => m.edit_image_replace(),
  delete: () => m.edit_image_delete(),
};

export function ImagePiece({ pill }: { readonly pill: Rect }) {
  const state = useStore(imageStore, (s) => s);
  const page = useStore(viewStore, (s) => s.currentPage);
  const file = useRef<HTMLInputElement>(null);
  /** What the picked file is for. */
  const purpose = useRef<'add' | 'replace'>('add');
  const { say, actions } = imagePill(state, page);

  const choose = (action: ImageAction) => {
    if (action === 'delete') {
      void deleteSelected();
      return;
    }
    purpose.current = action;
    file.current?.click();
  };
  const picked = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    // The same file may be picked again.
    input.value = '';
    if (!chosen) return;
    void (purpose.current === 'add' ? addToPage(chosen) : replaceSelected(chosen));
  };

  const message =
    say === null
      ? null
      : say === 'hint'
        ? m.edit_image_hint()
        : say === 'blocked'
          ? m.edit_refused_design()
          : imageRefusalWords(say);
  const offered: BandAction[] = actions.map((id) => ({
    id,
    label: LABEL[id](),
    run: () => choose(id),
  }));

  return (
    <>
      <BandPiece
        pill={pill}
        label={m.edit_image_piece()}
        message={message}
        actions={offered}
        anchored={false}
        beside={state.selected !== null}
      />
      <input
        ref={file}
        className={styles.file}
        type="file"
        accept={IMAGE_ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        data-image-file=""
        onChange={picked}
      />
    </>
  );
}
