/**
 * Readability + Turndown article extraction for `POST /api/intake/web`.
 * Images, scripts, iframes, and forms are dropped: rendering remote images
 * would leak the reader's IP to third parties.
 */
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import TurndownService from 'turndown';
import { MIN_ARTICLE_CHARS } from '../../shared/api.js';
import { ApiFailure } from './errors.js';

export interface Article {
  title: string;
  byline?: string;
  siteName?: string;
  markdown: string;
  sections: { heading: string; text: string }[];
}

function turndownFor(pageUrl: string): TurndownService {
  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  td.remove(['script', 'style', 'noscript', 'form', 'button'] as never);
  // Added rules outrank Turndown's built-in image rule, which `remove()` does not.
  td.addRule('dropMedia', {
    filter: ['img', 'picture', 'video', 'audio', 'iframe', 'svg', 'canvas', 'object', 'embed'] as never,
    replacement: () => '',
  });
  td.addRule('absoluteLinks', {
    filter: (node) => node.nodeName === 'A' && !!(node as unknown as { getAttribute(n: string): string | null }).getAttribute('href'),
    replacement: (content, node) => {
      const href = (node as unknown as { getAttribute(n: string): string | null }).getAttribute('href') ?? '';
      let abs: string;
      try {
        abs = new URL(href, pageUrl).toString();
      } catch {
        return content;
      }
      // Only keep web links; drop javascript:, data:, mailto:, etc.
      if (!/^https?:/i.test(abs) || !content.trim()) return content;
      return `[${content}](${abs.replace(/\)/g, '%29')})`;
    },
  });
  return td;
}

export function splitSections(markdown: string): { heading: string; text: string }[] {
  const out: { heading: string; text: string }[] = [];
  let heading = '';
  let buf: string[] = [];
  let inFence = false;
  const flush = () => {
    const text = buf.join('\n').trim();
    if (text) out.push({ heading, text });
    buf = [];
  };
  for (const line of markdown.split('\n')) {
    if (/^\s{0,3}(```|~~~)/.test(line)) inFence = !inFence;
    const h = !inFence && /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      flush();
      heading = h[1]!.replace(/[*_`[\]]/g, '').trim();
    } else buf.push(line);
  }
  flush();
  return out;
}

export function extractArticle(html: string, pageUrl: string): Article {
  const { document } = parseHTML(html);
  let parsed: ReturnType<Readability<string>['parse']> = null;
  try {
    parsed = new Readability(document as never).parse();
  } catch {
    parsed = null;
  }
  const text = (parsed?.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!parsed?.content || text.length < MIN_ARTICLE_CHARS) throw new ApiFailure('READABILITY_EMPTY');
  const markdown = turndownFor(pageUrl).turndown(parsed.content).replace(/\n{3,}/g, '\n\n').trim();
  const sections = splitSections(markdown);
  if (sections.length === 0) throw new ApiFailure('READABILITY_EMPTY');
  const title = (parsed.title ?? '').trim() || new URL(pageUrl).hostname;
  return {
    title,
    ...(parsed.byline ? { byline: parsed.byline.trim() } : {}),
    ...(parsed.siteName ? { siteName: parsed.siteName.trim() } : {}),
    markdown,
    sections,
  };
}
