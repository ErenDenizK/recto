/**
 * The reader's page in the preview app (`#reader`): the reader, the ways in (a file picker, a
 * drop anywhere on the window, the sample) and the plain states around opening a file: asking
 * for a password, a wrong password, a damaged file, a file that is not a PDF. The design lane
 * dresses the states; their logic and words are here.
 *
 * Temporary, for the frame lane to remove: the bar with "Open a PDF", "Open the sample" and the
 * zoom readout. The frame's own pieces replace them.
 */
import { getEngineService } from '@pdf-editor/app-core/engine';
import { dragHasFiles, filesFromDataTransfer, pickPdfFiles } from '@pdf-editor/app-core/files';
import { viewStore } from '@pdf-editor/app-core/viewer';
import {
  answerPassword,
  type PasswordRequest,
  passwordStore,
  requestPassword,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import { useEffect, useRef, useState } from 'react';

import { m } from '../i18n';
import { type OpenFailure, openFiles, openTheSample } from './open';
import { Reader } from './Reader';
import styles from './ReaderPage.module.css';
import { useStore } from './use-store';

function failureText(failure: OpenFailure): string {
  switch (failure.kind) {
    case 'broken':
      return m.reader_failed_broken({ name: failure.name });
    case 'not-pdf':
      return m.reader_failed_not_pdf({ name: failure.name });
    case 'sample':
      return m.reader_failed_sample();
  }
}

export function ReaderPage() {
  const open = useStore(workspaceStore, (s) => s.workspace.activeDocument !== undefined);
  const opening = useStore(workspaceStore, (s) => s.opening > 0);
  const request = useStore(passwordStore, (s) => s.queue[0]);
  const zoom = useStore(viewStore, (s) => s.zoom);
  const [failure, setFailure] = useState<OpenFailure | undefined>(undefined);

  // Locked files ask through the password queue, which this page answers.
  useEffect(() => {
    const service = getEngineService();
    service.setPasswordPrompt(requestPassword);
    return () => service.setPasswordPrompt(undefined);
  }, []);

  // A drop anywhere on the window opens what was dropped.
  useEffect(() => {
    const over = (event: DragEvent) => {
      if (!dragHasFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer || !dragHasFiles(event.dataTransfer)) return;
      event.preventDefault();
      // Read now: the browser empties the transfer once this handler returns.
      const files = filesFromDataTransfer(event.dataTransfer, () => true);
      setFailure(undefined);
      void files.then(openFiles).then(setFailure);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  const pick = () => {
    setFailure(undefined);
    void pickPdfFiles(m.reader_file_type()).then(openFiles).then(setFailure);
  };
  const sample = () => {
    setFailure(undefined);
    void openTheSample().then(setFailure);
  };

  let notice = null;
  if (request !== undefined) notice = <PasswordForm key={request.id} request={request} />;
  else if (failure !== undefined) {
    notice = (
      <p className={styles.notice} role="alert">
        {failureText(failure)}
      </p>
    );
  } else if (opening) {
    notice = (
      <p className={styles.notice} role="status">
        {m.reader_opening()}
      </p>
    );
  } else if (!open) {
    notice = <p className={styles.notice}>{m.reader_drop_hint()}</p>;
  }

  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <button type="button" onClick={pick}>
          {m.reader_open()}
        </button>
        <button type="button" onClick={sample}>
          {m.reader_open_sample()}
        </button>
        {open ? (
          <output className={styles.zoom}>
            {m.reader_zoom({ percent: Math.round(zoom * 100) })}
          </output>
        ) : null}
      </div>
      <main className={styles.stage}>
        <Reader />
        {notice}
      </main>
    </div>
  );
}

function PasswordForm({ request }: { readonly request: PasswordRequest }) {
  const [password, setPassword] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <form
      className={styles.notice}
      aria-labelledby="reader-password-title"
      onSubmit={(event) => {
        event.preventDefault();
        answerPassword(request.id, password);
      }}
    >
      <h2 id="reader-password-title" className={styles.title}>
        {m.reader_password_title()}
      </h2>
      <p>{m.reader_password_description({ name: request.fileName })}</p>
      {request.incorrect ? <p role="alert">{m.reader_password_incorrect()}</p> : null}
      <label className={styles.field}>
        {m.reader_password_label()}
        <input
          ref={input}
          type="password"
          autoComplete="off"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      <div className={styles.actions}>
        <button type="submit">{m.reader_password_open()}</button>
        <button type="button" onClick={() => answerPassword(request.id, null)}>
          {m.reader_password_skip()}
        </button>
      </div>
    </form>
  );
}
