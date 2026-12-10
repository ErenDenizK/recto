/**
 * Text measured as the interface sets it (`--type-ui`, tabular numerals), for lengths that come
 * from text: a capsule, the primary button. Call it once the fonts have loaded (`fontsReady`).
 */
let probe: HTMLSpanElement | null = null;

export function textWidth(text: string): number {
  if (!probe) {
    probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font:var(--type-ui);font-variant-numeric:tabular-nums';
    document.body.append(probe);
  }
  probe.textContent = text;
  return probe.getBoundingClientRect().width;
}

/** Resolves when the interface's faces are loaded (or failed: the fallback face is then measured). */
export async function fontsReady(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load('500 15px "Funnel Sans"', 'recto ğşİ'),
      document.fonts.load('600 24px "Funnel Display"', 'recto ğşİ'),
    ]);
  } catch {
    // The fallback face is measured and shown.
  }
}
