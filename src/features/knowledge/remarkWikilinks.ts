/**
 * remark plugin: turn `[[Target]]`, `[[Target|Alias]]`, and `[[Target#Heading]]`
 * in text into link nodes. Code, inline code, math, and existing links are
 * separate mdast node types, so they are never rewritten. `==cloze==` spans
 * (FSRS card syntax) are rendered as <mark> highlights.
 */
import type { Link, Nodes, Parent, PhrasingContent, Root, Text } from 'mdast';
import { extractWikilinks } from '@core/notes';

export const WIKILINK_HREF_PREFIX = '#wikilink/';

export interface WikilinkOptions {
  /** Returns the note ID for a target title, or undefined if unresolved. */
  resolve: (target: string) => string | undefined;
}

const SKIP = new Set(['link', 'linkReference', 'inlineCode', 'code', 'inlineMath', 'math', 'html', 'definition']);

const HIGHLIGHT_RE = /==(?=\S)([^=\n]*?\S)==/g;

function pushText(out: PhrasingContent[], value: string): void {
  let cursor = 0;
  HIGHLIGHT_RE.lastIndex = 0;
  for (let m = HIGHLIGHT_RE.exec(value); m; m = HIGHLIGHT_RE.exec(value)) {
    if (m.index > cursor) out.push({ type: 'text', value: value.slice(cursor, m.index) });
    out.push({ type: 'emphasis', data: { hName: 'mark' }, children: [{ type: 'text', value: m[1]! }] });
    cursor = m.index + m[0].length;
  }
  if (cursor < value.length) out.push({ type: 'text', value: value.slice(cursor) });
}

function splitText(node: Text, opts: WikilinkOptions): PhrasingContent[] | null {
  const links = extractWikilinks(node.value);
  HIGHLIGHT_RE.lastIndex = 0;
  if (links.length === 0 && !HIGHLIGHT_RE.test(node.value)) return null;
  const out: PhrasingContent[] = [];
  let cursor = 0;
  for (const l of links) {
    if (l.index > cursor) pushText(out, node.value.slice(cursor, l.index));
    const noteId = opts.resolve(l.target);
    const label = l.alias ?? (l.heading ? `${l.target} › ${l.heading}` : l.target);
    const link: Link = {
      type: 'link',
      url: `${WIKILINK_HREF_PREFIX}${encodeURIComponent(l.target)}`,
      children: [{ type: 'text', value: label }],
      data: {
        hProperties: {
          'data-wikilink': l.target,
          'data-resolved': noteId ? 'true' : 'false',
          ...(noteId ? { 'data-note-id': noteId } : {}),
        },
      },
    };
    out.push(link);
    cursor = l.index + l.raw.length;
  }
  if (cursor < node.value.length) pushText(out, node.value.slice(cursor));
  return out;
}

function walk(node: Nodes, opts: WikilinkOptions): void {
  if (!('children' in node) || SKIP.has(node.type)) return;
  const parent = node as Parent;
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i] as Nodes;
    if (child.type === 'text') {
      const parts = splitText(child, opts);
      if (parts) {
        parent.children.splice(i, 1, ...(parts as Parent['children']));
        i += parts.length - 1;
      }
    } else {
      walk(child, opts);
    }
  }
}

export function remarkWikilinks(opts: WikilinkOptions) {
  return (tree: Root) => walk(tree, opts);
}
