/**
 * Tier-2 character codes (review M3): the code each replacement character is written with
 * in the original font. PDFium's own `FPDFText_SetText` picks one code per Unicode value,
 * which is wrong when the font maps several codes to the same character with different
 * glyphs (an alternate or small-cap "A" whose /ToUnicode says "A"). So the editor finds
 * every code the font reads as each character and requires them to draw one glyph:
 *
 * - candidates: simple fonts, all 256 codes; Type0 fonts with an Identity encoding, the
 *   codes their /ToUnicode maps to the character (other Type0 fonts: none we can trust);
 * - PDFium reads each candidate on a text page (probe.ts; map errors excluded), so the
 *   mapping is the one the read-back uses;
 * - candidates that draw the same glyph (same advance and box, same rendering, like
 *   WinAnsi's space and no-break space, or hyphen and soft hyphen) count as one;
 * - a code the page draws text with comes before the others: a font may hold a second glyph
 *   for a character no text of it uses (T1's "SS" reads as "ß"). Without one, a code that does
 *   not advance is no glyph of the font (a subset numbered from 1 still reads its missing code
 *   120 as "x"), and neither is one drawn as several other characters are, or as code 0 of a
 *   Type0 font is: that is the box a font draws for what it lacks (TXT-30);
 * - otherwise the character is `ambiguous-encoding` (tier 2 refused, tier 1 used);
 * - except the space: code 32, when it reads as a space, is the space (other codes the text
 *   page reads as a space are no-break or other white space, often glyphless in a subset).
 */
import type { ObjectAnalysis } from './analysis';
import type { CodeProbe, CodeProbes } from './probe';

const METRIC_TOLERANCE = 0.02;
/**
 * Ink in one and the same box for this many other characters is the font's sign for a missing
 * one. (Not `sameRendering`: it draws the advance too, and each missing code keeps its own.)
 */
const MISSING_SHARED = 8;
/** The code that is no glyph in a Type0 font with an Identity encoding: CID 0, `.notdef`. */
const NOTDEF = 0;

export type CodeChoice =
  | { readonly ok: true; readonly codes: readonly number[] }
  | {
      readonly ok: false;
      readonly reason: 'ambiguous-encoding' | 'missing-glyphs';
      readonly chars: readonly string[];
    };

/** Codes to probe for tier 2 (undefined: the font's codes cannot be enumerated). */
export function tier2Candidates(
  analysis: Pick<ObjectAnalysis, 'type0' | 'identity' | 'toUnicode'>,
  replacement: string,
): number[] | undefined {
  if (!analysis.type0) return Array.from({ length: 256 }, (_, i) => i);
  if (!analysis.identity || !analysis.toUnicode) return undefined;
  const wanted = new Set(Array.from(replacement));
  // Code 0 shows how the font draws what it lacks (`drawn`).
  const out: number[] = [NOTDEF];
  for (const [code, text] of analysis.toUnicode) if (wanted.has(text)) out.push(code);
  return out;
}

const close = (x: number, y: number) =>
  (Number.isNaN(x) && Number.isNaN(y)) || Math.abs(x - y) <= METRIC_TOLERANCE;

function sameBox(a: CodeProbe, b: CodeProbe): boolean {
  return (
    close(a.box.x, b.box.x) &&
    close(a.box.y, b.box.y) &&
    close(a.box.width, b.box.width) &&
    close(a.box.height, b.box.height)
  );
}

function sameMetrics(a: CodeProbe, b: CodeProbe): boolean {
  return close(a.advance, b.advance) && sameBox(a, b);
}

/** The font has a glyph of its own for a code no text of the page uses. */
function drawn(p: CodeProbe, all: readonly CodeProbe[], type0: boolean): boolean {
  if (!Number.isFinite(p.advance) || p.advance === 0) return false;
  if (p.box.width <= METRIC_TOLERANCE || p.box.height <= METRIC_TOLERANCE) return false;
  if (type0 && all.some((q) => q.code === NOTDEF && sameBox(p, q))) return false;
  return all.filter((q) => q.text !== p.text && sameBox(p, q)).length < MISSING_SHARED;
}

/** The code for each character of `replacement`, or why there is none. */
export function chooseTier2Codes(
  probes: CodeProbes | undefined,
  analysis: ObjectAnalysis,
  replacement: string,
  /** Tests only: a character without a code gets an arbitrary one (the read-back must catch it). */
  lenient = false,
): CodeChoice {
  const chars = Array.from(replacement);
  const wanted = [...new Set(chars)];
  if (chars.length === 0) return { ok: true, codes: [] };
  if (!probes) return { ok: false, reason: 'ambiguous-encoding', chars: wanted };
  const all = [...probes.results.values()].sort((a, b) => a.code - b.code);
  const choice = new Map<string, number | 'ambiguous' | 'missing'>();
  for (const ch of wanted) {
    const reading = all.filter((p) => p.text === ch && !p.mapError);
    const known = reading.filter((p) => analysis.used?.has(p.code));
    // A space draws nothing and shows no advance, so it is left out of the second test.
    const candidates =
      known.length > 0 ? known : reading.filter((p) => ch === ' ' || drawn(p, all, analysis.type0));
    const [head, ...rest] = candidates;
    if (!head) {
      choice.set(ch, 'missing');
      continue;
    }
    // A space is code 32 whenever the font reads code 32 as one: the text page folds the
    // other white-space codes (WinAnsi's no-break space 160, often without a glyph in a
    // subset) into a space too, and only code 32 takes Tw. Refusing it as ambiguous would
    // leave rewritten lines without space glyphs, and readers glue the words.
    const space = ch === ' ' ? candidates.find((p) => p.code === 32) : undefined;
    if (space) {
      choice.set(ch, space.code);
      continue;
    }
    const single =
      rest.every((p) => sameMetrics(p, head)) &&
      rest.every((p) => probes.sameRendering(head.code, p.code));
    if (!single) {
      choice.set(ch, 'ambiguous');
      continue;
    }
    // Equivalent codes: the one numbered like the character (a space is 32, which keeps
    // Tw applying), else the lowest.
    const natural = candidates.find((p) => p.code === ch.codePointAt(0));
    choice.set(ch, (natural ?? head).code);
  }
  const codes: number[] = [];
  const ambiguous: string[] = [];
  const missing: string[] = [];
  for (const ch of chars) {
    const c = choice.get(ch);
    if (c === 'ambiguous') {
      if (!ambiguous.includes(ch)) ambiguous.push(ch);
    } else if (c === 'missing' || c === undefined) {
      if (lenient) codes.push((ch.codePointAt(0) ?? 0) & (analysis.type0 ? 0xffff : 0xff));
      else if (!missing.includes(ch)) missing.push(ch);
    } else {
      codes.push(c);
    }
  }
  if (ambiguous.length > 0) return { ok: false, reason: 'ambiguous-encoding', chars: ambiguous };
  if (missing.length > 0) return { ok: false, reason: 'missing-glyphs', chars: missing };
  return { ok: true, codes };
}
