/**
 * Feynman Workbench check (design §6, task 19.2): flags jargon and long
 * sentences in a plain-language explanation, and lists source key terms the
 * explanation does not cover. Deterministic; needs no API key.
 */
import { splitSentences, tokenizeDetailed, wordCount } from '../search/tokenize';
import { diffRecall, type KeyTerm } from './blurting';

export const MAX_AVG_SENTENCE_WORDS = 25;
export const LONG_SENTENCE_WORDS = 30;
export const LONG_WORD_CHARS = 13;

/** Phrases that signal the writer is defining a term right after using it. */
const DEFINITION_CUE = /^\s*(?:\(|,?\s*(?:which|that) (?:is|means)|,?\s*i\.e\.|,?\s*meaning|\s*[-–—:]|\s*is (?:when|where|a|an|the)\b|\s*means\b)/i;

export interface FeynmanCheck {
  wordCount: number;
  sentenceCount: number;
  avgSentenceWords: number;
  longSentences: string[];
  /** Source key terms used without an immediate plain-language definition. */
  undefinedJargon: string[];
  /** Very long words that are not source key terms. */
  longWords: string[];
  /** Source key terms the explanation never mentions. */
  missingTerms: string[];
  warnings: string[];
}

export function checkExplanation(text: string, keyTerms: readonly KeyTerm[]): FeynmanCheck {
  const sentences = splitSentences(text);
  const words = wordCount(text);
  const avg = sentences.length ? words / sentences.length : 0;
  const longSentences = sentences.filter((s) => wordCount(s) > LONG_SENTENCE_WORDS);

  const tokens = tokenizeDetailed(text);
  const termStems = new Set(keyTerms.flatMap((t) => t.stems));
  const undefinedJargon = new Set<string>();
  for (const term of keyTerms) {
    // Technical terms: multi-word terms or long single words.
    if (term.stems.length === 1 && term.label.length < 8) continue;
    for (let i = 0; i < tokens.length; i++) {
      if (!term.stems.every((s, k) => tokens[i + k]?.stem === s)) continue;
      const last = tokens[i + term.stems.length - 1]!;
      const after = text.slice(last.index + last.surface.length, last.index + last.surface.length + 30);
      if (!DEFINITION_CUE.test(after)) undefinedJargon.add(term.label);
      break;
    }
  }
  const longWords = [
    ...new Set(tokens.filter((t) => t.surface.length >= LONG_WORD_CHARS && !termStems.has(t.stem)).map((t) => t.surface.toLowerCase())),
  ];
  const missingTerms = diffRecall(keyTerms, text).missed.map((t) => t.label);

  const warnings: string[] = [];
  if (avg > MAX_AVG_SENTENCE_WORDS) warnings.push(`Average sentence length is ${avg.toFixed(1)} words. Aim for ${MAX_AVG_SENTENCE_WORDS} or fewer.`);
  if (longSentences.length) warnings.push(`${longSentences.length} sentence(s) exceed ${LONG_SENTENCE_WORDS} words.`);
  if (undefinedJargon.size) warnings.push(`Define or replace: ${[...undefinedJargon].join(', ')}.`);
  if (longWords.length) warnings.push(`Consider simpler words for: ${longWords.join(', ')}.`);

  return {
    wordCount: words,
    sentenceCount: sentences.length,
    avgSentenceWords: avg,
    longSentences,
    undefinedJargon: [...undefinedJargon],
    longWords,
    missingTerms,
    warnings,
  };
}
