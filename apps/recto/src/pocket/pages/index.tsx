/** Arranging the pages (DSN-179), loaded with the first press on All pages: its forms of the bar. */
import { workspaceStore } from '@pdf-editor/app-core/workspace';
import type { ReactNode } from 'react';

import { IconClose, IconFile, IconUndo } from '../../design/icons';
import { m } from '../../i18n';
import { remove, rotate } from '../../pages/actions';
import { type PagesNotice, pagesUi } from '../../pages/ui';
import type { Form } from '../bar/Bar';
import bar from '../bar/bar.module.css';
import { Action, Control } from '../bar/controls';
import { shareForm } from '../bar/trays';
import { failedForm } from '../edit/failed';
import { useUndo } from '../edit/steps';
import { IconAdd, IconBlankPage, IconMove, IconRemove, IconShare, IconTurn } from '../icons';
import { Arranging, type Stand } from './arranging';
import { Grid } from './Grid';

function noticeText(notice: PagesNotice): string {
  switch (notice.kind) {
    case 'every-page':
      return m.pages_every_page();
    case 'duplicate-failed':
      return m.pages_duplicate_failed();
    case 'insert-failed':
      return m.pages_insert_failed({ name: notice.name });
  }
}

/** One sentence, and the way out of what it asks for. */
const asks = (name: string, text: string, onClose: () => void): Form => ({
  name,
  label: text,
  wide: true,
  content: (
    <>
      <span className={bar.offer} data-item="">
        {text}
      </span>
      <Control label={m.notice_close()} onClick={onClose}>
        <IconClose />
      </Control>
    </>
  ),
});

function Undo() {
  const undo = useUndo();
  return (
    <Control label={m.undo()} disabled={undo === undefined} onClick={undo}>
      <IconUndo />
    </Control>
  );
}

function pagesForm(own: Arranging): Form {
  return {
    name: 'pages',
    label: m.pocket_pages_all(),
    content: (
      <>
        <Undo />
        <Action quiet onClick={own.choose}>
          {m.pocket_pages_choose()}
        </Action>
        <Control label={m.pages_insert()} onClick={own.add}>
          <IconAdd />
        </Control>
        <Action onClick={own.done}>{m.pocket_done()}</Action>
      </>
    ),
  };
}

function chosenForm(own: Arranging): Form {
  return {
    name: 'pages-chosen',
    label: m.pages_selection(),
    content: (
      <>
        <Control label={m.pages_rotate()} onClick={rotate}>
          <IconTurn />
        </Control>
        <Control label={m.pocket_pages_move()} onClick={own.move}>
          <IconMove />
        </Control>
        <Control label={m.pocket_pages_share()} onClick={own.handing.press}>
          <IconShare />
        </Control>
        <Control label={m.pages_delete()} onClick={remove}>
          <IconRemove />
        </Control>
        <Control label={m.notice_close()} onClick={() => own.back()}>
          <IconClose />
        </Control>
      </>
    ),
  };
}

/** A page whose lines are being written, as the bar says that something is on its way. */
const Writing = () => (
  <span className={bar.writing} aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
);

function addForm(own: Arranging, { adding, slow }: Stand): Form {
  const row = (name: 'blank' | 'pdf', words: string, icon: ReactNode, onClick: () => void) => (
    <button
      type="button"
      className={bar.row}
      data-item=""
      aria-busy={adding === name || undefined}
      disabled={adding !== undefined && adding !== name}
      onClick={onClick}
    >
      {adding === name && slow ? <Writing /> : icon}
      <span>{words}</span>
    </button>
  );
  return {
    name: 'pages-add',
    label: m.pages_insert(),
    tray: true,
    wide: true,
    content: (
      <>
        {row('blank', m.pages_insert_blank(), <IconBlankPage />, own.addBlank)}
        {row('pdf', m.pocket_pages_pdf(), <IconFile />, () => void own.addPdf())}
      </>
    ),
  };
}

function formOf(own: Arranging, stand: Stand): Form {
  const back = () => own.back();
  switch (stand.kind) {
    case 'notice':
      if (stand.notice !== undefined) return failedForm(noticeText(stand.notice), pagesUi.reset);
      break;
    case 'share': {
      const { workspace } = workspaceStore.getState();
      const title =
        own.document === undefined ? '' : (workspace.documents[own.document]?.title ?? '');
      const name = m.pages_extract_title({ title });
      return shareForm(own.handing, name, stand.slow) ?? chosenForm(own);
    }
    case 'chosen':
      return chosenForm(own);
    case 'none':
      return asks('pages-none', m.pocket_pages_choose_hint(), back);
    case 'move':
      return asks('pages-move', m.pocket_pages_move_hint(), back);
    case 'add':
      return addForm(own, stand);
    case 'off':
    case 'pages':
      break;
  }
  return pagesForm(own);
}

export const arranging = new Arranging((own, stand) => ({
  form: formOf(own, stand),
  depth: stand.kind === 'pages' ? 1 : 2,
  holds: true,
  writing: false,
  offers: stand.kind === 'pages',
  screen: <Grid own={own} />,
}));
