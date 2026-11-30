/**
 * Markdown + KaTeX renderer (V1.5). Security (design §5, task 28):
 * - no `rehype-raw`: raw HTML in notes or scraped sources is shown as text;
 * - KaTeX runs with `trust: false`, so `\href`, `\includegraphics`, etc. are disabled;
 * - react-markdown's default URL transform strips `javascript:` and other unsafe schemes.
 * This module (and the KaTeX stylesheet) loads only with the Knowledge route.
 */
import { memo, type ReactNode } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import './prose.css';
import { remarkWikilinks } from './remarkWikilinks';

export interface MarkdownViewProps {
  source: string;
  resolve: (target: string) => string | undefined;
  onOpenNote: (noteId: string) => void;
  onCreateNote: (title: string) => void;
}

export const KATEX_OPTIONS = { trust: false, strict: 'ignore', throwOnError: false, output: 'htmlAndMathml' } as const;

function MarkdownViewImpl({ source, resolve, onOpenNote, onCreateNote }: MarkdownViewProps) {
  const components: Components = {
    a({ node: _node, href, children, ...props }) {
      const p = props as Record<string, unknown>;
      const target = p['data-wikilink'] as string | undefined;
      if (target !== undefined) {
        const noteId = p['data-note-id'] as string | undefined;
        return noteId ? (
          <button type="button" className="wikilink" onClick={() => onOpenNote(noteId)} title={`Open ${target}`}>
            {children as ReactNode}
          </button>
        ) : (
          <button
            type="button"
            className="wikilink wikilink-unresolved"
            onClick={() => onCreateNote(target)}
            title={`No note titled "${target}". Select to create it.`}
          >
            {children as ReactNode}
          </button>
        );
      }
      return (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      );
    },
  };
  return (
    <div className="prose-razai">
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath, [remarkWikilinks, { resolve }]]}
        rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}
        components={components}
      >
        {source}
      </Markdown>
    </div>
  );
}

export const MarkdownView = memo(MarkdownViewImpl);
