/**
 * Tokenizer and light English stemmer shared by BM25 search, Blurting, and the
 * Feynman check (design §5.8). Deterministic and dependency-free.
 */

export const STOPWORDS: ReadonlySet<string> = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between both but by
  can could did do does doing down during each either few for from further had has have having he her here hers herself him
  himself his how i if in into is it its itself just let me more most my myself no nor not now of off on once only or other
  our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these
  they this those through to too under until up us very was we were what when where which while who whom why will with would
  you your yours yourself yourselves one two first next us use used using may might must shall get got make made like well
  every many much really thing things way ways today lecture`
    .split(/\s+/)
    .filter(Boolean),
);

const WORD_RE = /[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu;
const MATH_RE = /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g;

const VOWEL = /[aeiouy]/;

/**
 * Porter-style step-1 stemmer: plural, -ing, -ed, -ly. Conservative so that
 * related forms meet (trees/tree, searching/searched/search, studies/study).
 */
export function stem(word: string): string {
  let w = word.toLowerCase().replace(/['’]s$/, '');
  if (w.length <= 3 || /\d/.test(w)) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('sses')) return w.slice(0, -2);
  if (w.endsWith('es') && /(?:[sxz]|ch|sh)es$/.test(w) && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !/(?:ss|us|is|ys)$/.test(w) && w.length > 3) w = w.slice(0, -1);
  for (const suffix of ['ing', 'ed']) {
    if (w.endsWith(suffix)) {
      const base = w.slice(0, -suffix.length);
      if (base.length >= 3 && VOWEL.test(base)) {
        w = base;
        // running → run, stopped → stop (but keep "fall", "pass", "buzz").
        if (/([^aeiouylsz])\1$/.test(w)) w = w.slice(0, -1);
        break;
      }
    }
  }
  if (w.endsWith('ly') && w.length > 5) w = w.slice(0, -2);
  return w;
}

export function isStopword(word: string): boolean {
  return STOPWORDS.has(word.toLowerCase());
}

export interface Token {
  /** Stemmed, lowercase form used for matching. */
  stem: string;
  /** Original surface form. */
  surface: string;
  /** Offset in the input text. */
  index: number;
}

/** Tokens with positions. KaTeX `$…$` spans are kept whole as single tokens. */
export function tokenizeDetailed(text: string): Token[] {
  const out: Token[] = [];
  const normalised = text.normalize('NFKC');
  const spans: { start: number; end: number }[] = [];
  MATH_RE.lastIndex = 0;
  for (let m = MATH_RE.exec(normalised); m; m = MATH_RE.exec(normalised)) {
    spans.push({ start: m.index, end: m.index + m[0].length });
    out.push({ stem: m[0].replace(/\s+/g, ''), surface: m[0], index: m.index });
  }
  const inMath = (i: number) => spans.some((s) => i >= s.start && i < s.end);
  WORD_RE.lastIndex = 0;
  for (let m = WORD_RE.exec(normalised); m; m = WORD_RE.exec(normalised)) {
    if (inMath(m.index)) continue;
    const surface = m[0];
    const lower = surface.toLowerCase().replace(/['’]s$/, '');
    if (lower.length < 2 && !/\d/.test(lower)) continue;
    if (STOPWORDS.has(lower)) continue;
    out.push({ stem: stem(lower), surface, index: m.index });
  }
  return out.sort((a, b) => a.index - b.index);
}

/** Stemmed tokens with stopwords removed. */
export function tokenize(text: string): string[] {
  return tokenizeDetailed(text).map((t) => t.stem);
}

/** Split text into sentences (keeps abbreviations like "e.g." mostly intact). */
export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(\[])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export const wordCount = (text: string): number => (text.match(/\S+/g) ?? []).length;
