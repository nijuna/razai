import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarkdownView } from './MarkdownView';

const titles = new Map([
  ['tree traversals', 'n-trav'],
  ['hash tables', 'n-hash'],
]);
const render = (source: string) =>
  renderToStaticMarkup(
    <MarkdownView source={source} resolve={(t) => titles.get(t.toLowerCase())} onOpenNote={() => {}} onCreateNote={() => {}} />,
  );

describe('MarkdownView', () => {
  it('renders resolved and unresolved wikilinks as buttons, with aliases', () => {
    const html = render('See [[Tree Traversals|inorder]] and [[Pigeonhole Principle]].');
    expect(html).toContain('<button type="button" class="wikilink" title="Open Tree Traversals">inorder</button>');
    expect(html).toContain('class="wikilink wikilink-unresolved"');
    expect(html).toContain('>Pigeonhole Principle</button>');
  });

  it('does not turn wikilinks inside code or math into links', () => {
    const html = render('`[[Hash Tables]]`\n\n```\n[[Hash Tables]]\n```\n\n$$\n[[x]]\n$$');
    expect(html).not.toContain('class="wikilink');
  });

  it('renders GFM tables and KaTeX math', () => {
    const html = render('| a | b |\n|---|---|\n| 1 | 2 |\n\nInline $\\alpha = n/m$ and\n\n$$\nA\\mathbf{v} = \\lambda \\mathbf{v}\n$$');
    expect(html).toContain('<table>');
    expect(html).toContain('class="katex"');
    expect(html).toContain('katex-display');
  });

  it('shows raw HTML as text and strips javascript: URLs', () => {
    const html = render('<img src=x onerror="alert(1)"> <script>alert(1)</script>\n\n[click](javascript:alert(1))');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:');
  });

  it('keeps KaTeX trust disabled (\\href is not rendered as a link)', () => {
    const html = render('$\\href{javascript:alert(1)}{x}$');
    expect(html).not.toContain('href="javascript:');
  });

  it('renders ==cloze== spans as highlights but not inside code', () => {
    const html = render('The tree becomes a ==linked list==. `==not==`');
    expect(html).toContain('<mark>linked list</mark>');
    expect(html).toContain('<code>==not==</code>');
  });

  it('renders images only for http(s) sources', () => {
    expect(render('![chart](https://img.example/c.png)')).toContain('<img src="https://img.example/c.png" alt="chart" loading="lazy" referrerPolicy="no-referrer"/>');
    expect(render('![bad](javascript:alert(1))')).toBe('<div class="prose-razai"><p><span class="text-muted">bad</span></p></div>');
  });
});

