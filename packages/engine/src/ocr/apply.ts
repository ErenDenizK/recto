/**
 * Writing an OCR run as invisible text on the hosted engine (spec §1.2, the redaction
 * pattern of ADR-0011 §3): the caller saves the source as it is; foreign invisible text is
 * removed through the raw API in a private scratch document when the plan asks for it; the
 * layer is added with pdf-lib; the result is verified on fresh scratch copies (every word
 * where it was written, no invisible text left that was to be removed, the 150 dpi render of
 * every planned page pixel-identical to the input). A few words PDFium does not give back in their
 * place, most often specks of a photo read as signs, are left out and the rest is written and
 * verified again (PF-55): one speck must not cost the page its text. Otherwise it fails closed:
 * `EngineError('internal')` with the problems, never unverified bytes.
 */
import { runTask } from '../pdfium/task-bridge';
import { openScratch, type RedactionHost } from '../redaction/engine-session';
import {
  EngineError,
  type OcrApplyResult,
  type OcrLayerPlan,
  type OcrLayerVerification,
} from '../types';
import { writeOcrLayer } from './layer';
import { removeInvisibleText } from './raw';
import { type OcrRemovalOutcome, verifyOcrLayer } from './verify';

/** The part of `HostedEngine` the pipeline uses (the redaction pipeline's). */
export type OcrHost = RedactionHost;

/** The share of a page's words that may be left out, and how often others are tried without them. */
const MOST_LEFT_OUT = 0.1;
const TRIES = 3;

/** `plan` without the words its check did not find in place; undefined when that is no remedy. */
function withoutUnplaced(
  plan: OcrLayerPlan,
  { pages }: OcrLayerVerification,
): OcrLayerPlan | undefined {
  const unplaced = new Set(pages.flatMap((page) => page.unplaced));
  const few = pages.every(
    (page) => page.unplaced.length <= Math.max(1, page.words * MOST_LEFT_OUT),
  );
  if (unplaced.size === 0 || !few) return undefined;
  return {
    ...plan,
    pages: plan.pages.map((page) => ({
      ...page,
      words: page.words.filter((word) => !unplaced.has(word)),
    })),
  };
}

export interface ApplyOcrLayerOptions {
  readonly signal?: AbortSignal;
  /** Written into the layer's `/PdfEditorOCR /Engine` when a page has none. */
  readonly engine?: string;
}

/** A layer that failed its verification: the problems, and the checks. */
export class OcrLayerFailedError extends EngineError {
  constructor(
    message: string,
    readonly verification: OcrLayerVerification,
  ) {
    super('internal', message);
    this.name = 'OcrLayerFailedError';
  }
}

/**
 * Applies `plan` to `input` (unencrypted PDF bytes) and returns the verified layered bytes.
 * `decrypted` is left to the caller (it knows whether the source was encrypted).
 */
export async function applyOcrLayerToBytes(
  host: OcrHost,
  input: ArrayBuffer,
  plan: OcrLayerPlan,
  options: ApplyOcrLayerOptions = {},
): Promise<Omit<OcrApplyResult, 'decrypted'>> {
  const started = performance.now();
  const { signal } = options;
  const planned = plan.pages.reduce((sum, page) => sum + page.words.length, 0);
  const scratchOptions = signal ? { signal } : {};
  let bytes = new Uint8Array(input.slice(0));
  let invisibleTextObjects = 0;
  const removal: OcrRemovalOutcome[] = [];
  if (plan.replace === 'all-invisible') {
    const scratch = await openScratch(host, bytes, scratchOptions);
    try {
      const pages = plan.pages.map((p) => p.pageIndex);
      const outcome = await host.withRawAccess(
        scratch.id,
        (raw) => pages.map((pageIndex) => ({ pageIndex, ...removeInvisibleText(raw, pageIndex) })),
        scratchOptions,
      );
      for (const { pageIndex, removed, remaining } of outcome) {
        invisibleTextObjects += removed;
        removal.push({ pageIndex, remaining });
      }
      if (invisibleTextObjects > 0) {
        bytes = new Uint8Array(
          await runTask(host.engine.saveAsCopy(scratch.doc), signal, { op: 'save' }),
        );
      }
    } finally {
      await scratch.close();
    }
  }
  const write = (words: OcrLayerPlan) =>
    writeOcrLayer(bytes, words, options.engine ? { engine: options.engine } : {});
  let written = await write(plan);
  const before = await openScratch(host, input, scratchOptions);
  const verify = async (words: OcrLayerPlan): Promise<OcrLayerVerification> => {
    const after = await openScratch(host, written.bytes, scratchOptions);
    try {
      // Leftovers of the removal fail the check like a missing word (fails closed).
      return await verifyOcrLayer(before, after, words, { removal });
    } finally {
      await after.close();
    }
  };
  let verification: OcrLayerVerification;
  try {
    verification = await verify(plan);
    let rest: OcrLayerPlan | undefined = plan;
    for (let tries = 1; !verification.ok && tries < TRIES; tries++) {
      rest = withoutUnplaced(rest, verification);
      if (rest === undefined) break;
      written = await write(rest);
      verification = await verify(rest);
    }
  } finally {
    await before.close();
  }
  if (!verification.ok) {
    throw new OcrLayerFailedError(
      `The OCR layer failed its check: ${verification.problems.join('; ')}`,
      verification,
    );
  }
  const out = written.bytes;
  return {
    bytes:
      out.buffer.byteLength === out.byteLength ? (out.buffer as ArrayBuffer) : out.slice().buffer,
    pages: written.pages,
    wordsWritten: written.wordsWritten,
    wordsSkipped: planned - written.wordsWritten,
    removed: { ourLayers: written.ourLayersRemoved, invisibleTextObjects },
    verification,
    durationMs: Math.round(performance.now() - started),
  };
}
