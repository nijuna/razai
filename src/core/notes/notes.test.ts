import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { extractWikilinks, findBacklinks, maskCode, normaliseTitle, resolveLinks } from './index';

const T = '2026-01-01T00:00:00.000Z';
const note = (id: string, title: string, body = '') => ({ id, title, body, topicIds: [], createdAt: T, updatedAt: T });

describe('core/notes wikilinks', () => {
  it('extracts plain, aliased, and heading links', () => {
    const links = extractWikilinks('See [[Hash Tables]], [[Tree Traversals|inorder]] and [[Proof by Induction#Example]].');
    expect(links.map(({ target, alias, heading }) => ({ target, alias, heading }))).toEqual([
      { target: 'Hash Tables', alias: undefined, heading: undefined },
      { target: 'Tree Traversals', alias: 'inorder', heading: undefined },
      { target: 'Proof by Induction', alias: undefined, heading: 'Example' },
    ]);
    expect(links[1]!.raw).toBe('[[Tree Traversals|inorder]]');
  });

  it('P-22: [[a|b]] resolves to note "A" with alias "b"', () => {
    const [link] = extractWikilinks('[[a|b]]');
    const { resolved, unresolved } = resolveLinks([link!], [note('n1', 'A'), note('n2', 'B')]);
    expect(unresolved).toEqual([]);
    expect(resolved).toEqual([{ target: 'a', alias: 'b', index: 0, raw: '[[a|b]]', noteId: 'n1' }]);
  });

  it('ignores links inside fenced code blocks, inline code, and display math', () => {
    const md = [
      'Real [[One]].',
      '```python',
      'x = "[[NotALink]]"',
      '```',
      '~~~',
      '[[AlsoNot]]',
      '~~~',
      'Inline `[[Code]]` and ``[[Double]]``.',
      '$$',
      '[[Math]]',
      '$$',
      'Real [[Two]].',
    ].join('\n');
    expect(extractWikilinks(md).map((l) => l.target)).toEqual(['One', 'Two']);
  });

  it('treats an unclosed fence as code to the end of the note', () => {
    expect(extractWikilinks('[[Before]]\n```\n[[Inside]]').map((l) => l.target)).toEqual(['Before']);
  });

  it('keeps offsets valid after masking', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (s) => {
        expect(maskCode(s)).toHaveLength(s.length);
      }),
    );
    const md = '`[[x]]` then [[Real]]';
    const [l] = extractWikilinks(md);
    expect(md.slice(l!.index, l!.index + l!.raw.length)).toBe('[[Real]]');
  });

  it('rejects empty or malformed links', () => {
    expect(extractWikilinks('[[]] [[ ]] [[a\nb]] [single] [[[nested]]]').map((l) => l.target)).toEqual(['nested']);
  });

  it('normalises titles for case- and whitespace-insensitive matching', () => {
    expect(normaliseTitle('  Binary   Search Trees ')).toBe('binary search trees');
    const { resolved, unresolved } = resolveLinks(extractWikilinks('[[binary search TREES]] [[Missing]]'), [note('n', 'Binary Search Trees')]);
    expect(resolved.map((r) => r.noteId)).toEqual(['n']);
    expect(unresolved.map((u) => u.target)).toEqual(['Missing']);
  });

  it('finds backlinks with context snippets', () => {
    const notes = [
      note('bst', 'Binary Search Trees', 'Inorder: see [[Tree Traversals|inorder]].'),
      note('trav', 'Tree Traversals', 'See [[Binary Search Trees]].'),
      note('plan', 'Plan', '1. [[binary search trees]]\n```\n[[Tree Traversals]]\n```'),
    ];
    expect(findBacklinks('trav', notes).map((b) => b.fromNoteId)).toEqual(['bst']);
    const toBst = findBacklinks('bst', notes);
    expect(toBst.map((b) => b.fromTitle)).toEqual(['Plan', 'Tree Traversals']);
    expect(toBst[1]!.snippet).toContain('[[Binary Search Trees]]');
  });
});
