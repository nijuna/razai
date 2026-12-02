/** XSS audit (Task 28): rendering of notes, sources, and assistant text never executes or links script. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { KATEX_OPTIONS, MarkdownView } from '@features/knowledge/MarkdownView';
import { SourceReader } from '@features/notebook/SourceReader';
import { markdownToPlainText } from '@core/search';
import type { Source } from '@core/types';
import { MALICIOUS_MARKDOWN } from './fixtures';

// Vitest runs from the repository root (jsdom's URL does not work with fileURLToPath).
const ROOT = process.cwd();
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });

const FORBIDDEN_TAGS = ['script', 'iframe', 'object', 'embed', 'style', 'svg', 'form', 'base', 'link', 'meta', 'img'];

/** Parse rendered HTML and check elements and attributes, not text. */
function assertInert(html: string) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  for (const tag of FORBIDDEN_TAGS) expect(doc.querySelectorAll(`body ${tag}`).length, `<${tag}> element`).toBe(0);
  for (const el of doc.body.querySelectorAll('*')) {
    for (const attr of el.attributes) {
      expect(attr.name.startsWith('on'), `${el.tagName} ${attr.name}`).toBe(false);
      if (['href', 'src', 'action', 'formaction', 'xlink:href'].includes(attr.name)) expect(attr.value, `${el.tagName} ${attr.name}`).toMatch(/^(https?:|#|$)/i);
    }
  }
}

/** Source with comments removed, so documentation that names a banned API is not flagged. */
const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('XSS: Markdown + KaTeX rendering', () => {
  const html = renderToStaticMarkup(<MarkdownView source={MALICIOUS_MARKDOWN} resolve={() => undefined} onOpenNote={() => {}} onCreateNote={() => {}} />);

  it('renders the malicious fixture with no executable markup or script URLs', () => {
    assertInert(html);
    // TeX source survives only as text inside MathML annotations.
    expect(html).toContain('<annotation encoding="application/x-tex">\\href{javascript:alert(12)}{click}</annotation>');
    // Raw HTML is shown as text, not elements.
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img src=x onerror=');
  });

  it('keeps link text but drops unsafe hrefs', () => {
    expect(html).toContain('md link');
    expect(html).toContain('data link');
    for (const m of html.matchAll(/href="([^"]*)"/g)) expect(m[1] === '' || /^https?:|^#|^mailto:/i.test(m[1]!)).toBe(true);
  });

  it('runs KaTeX with trust disabled', () => {
    expect(KATEX_OPTIONS.trust).toBe(false);
    expect(html).toContain('class="katex"');
  });

  it('never enables raw HTML rendering or dangerouslySetInnerHTML in application code', () => {
    const files = ['src', 'shared'].flatMap((d) => walk(join(ROOT, d)));
    const offenders = files.filter((f) => /rehype-raw|dangerouslySetInnerHTML|\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write\(|new Function\(|\beval\(/.test(code(f)));
    expect(offenders).toEqual([]);
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(pkg.dependencies).not.toHaveProperty('rehype-raw');
  });
});

describe('XSS: source reader and plain-text conversion', () => {
  it('shows web source text as inert text, including after Markdown stripping', () => {
    const source: Source = { id: 's', kind: 'web', title: '<img src=x onerror=alert(1)>', url: 'javascript:alert(2)', topicIds: [], status: 'ready', createdAt: '', updatedAt: '' };
    const segments = [{ sourceId: 's', idx: 0, text: markdownToPlainText(MALICIOUS_MARKDOWN), locator: { kind: 'section' as const, heading: '<b>h</b>' } }];
    const html = renderToStaticMarkup(<SourceReader source={source} segments={segments} target={null} />);
    assertInert(html);
    // A stored javascript: URL (e.g. from an imported backup) is shown as text, never as a link.
    expect(html).not.toMatch(/<a [^>]*javascript/i);
    expect(html).toContain('javascript:alert(2)</span>');
  });
});

describe('safeHref', () => {
  it('allows only http(s) URLs', async () => {
    const { safeHref } = await import('@features/common/safeUrl');
    expect(safeHref('https://example.com/a')).toBe('https://example.com/a');
    for (const bad of ['javascript:alert(1)', ' JAVASCRIPT:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', '/relative', '', undefined]) expect(safeHref(bad)).toBeUndefined();
  });
});

