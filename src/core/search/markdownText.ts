/**
 * Readable plain text from Markdown produced by web intake (Turndown). Used for
 * reading, search, and recall, so link URLs and syntax markers do not clutter
 * the text or the BM25 index. Stored segments keep the original Markdown.
 */
export function markdownToPlainText(md: string): string {
  return md
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // images → alt text
    .replace(/\[([^\]]+)\]\((?:[^()\s]|\([^()]*\))+(?:\s+"[^"]*")?\)/g, '$1') // [label](url "title") → label
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1') // [label][ref] → label
    .replace(/^[ \t]{0,3}\[[^\]]+\]:\s+\S+.*$/gm, '') // reference definitions
    .replace(/<(https?:\/\/[^>\s]+)>/g, '$1') // <https://…> autolinks
    .replace(/^[ \t]{0,3}#{1,6}\s+/gm, '') // heading markers
    .replace(/^[ \t]{0,3}>[ \t]?/gm, '') // blockquote markers
    .replace(/^([ \t]*)[-*+][ \t]+/gm, '$1• ') // bullets
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2') // bold
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, '$1$2') // *italic*
    .replace(/(^|[^\w_])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1$2') // _italic_
    .replace(/`([^`\n]+)`/g, '$1') // inline code
    .replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, '$1') // Markdown escapes
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
