/**
 * "Open with" on a computer: a PDF opened from the system's own files comes to the installed app
 * (the manifest's `file_handlers`, vite.config.ts), in the window that is open if one is
 * (`launch_handler`). Chromium hands the files over in a queue, which holds them until someone
 * listens; other browsers have none and offer nothing.
 */
import { type FileHandleLike, rememberFileHandle } from '@pdf-editor/app-core/files';

interface LaunchQueue {
  setConsumer(consumer: (launch: { readonly files: readonly FileHandleLike[] }) => void): void;
}

/** Each file with its handle, by which Save writes back to it; one that cannot be read is left out. */
async function read(handles: readonly FileHandleLike[]): Promise<File[]> {
  const files = await Promise.all(
    handles.map(async (handle) => {
      const file = await handle.getFile().catch(() => undefined);
      if (file !== undefined) rememberFileHandle(file, handle);
      return file;
    }),
  );
  return files.filter((file) => file !== undefined);
}

/** Gives `open` the files of every launch from now on, and those of the ones that waited. */
export function takeLaunched(open: (files: Promise<File[]>) => void): void {
  const { launchQueue } = window as Window & { launchQueue?: LaunchQueue };
  // A start without files comes through here too.
  launchQueue?.setConsumer(({ files }) => {
    if (files.length > 0) open(read(files));
  });
}
