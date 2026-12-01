import { describe, expect, it } from 'vitest';
import { CLOZE_BLANK, extractCards } from './cards';

const note = (body: string) => ({ id: 'n1', body, topicIds: ['t1'] });

describe('core/notes extractCards', () => {
  it('creates one cloze card per span with the other spans shown', () => {
    const cards = extractCards(note('- Collisions use ==chaining== or ==open addressing==.'));
    expect(cards.map((c) => [c.kind, c.front, c.back])).toEqual([
      ['cloze', `Collisions use ${CLOZE_BLANK} or open addressing.`, 'chaining'],
      ['cloze', `Collisions use chaining or ${CLOZE_BLANK}.`, 'open addressing'],
    ]);
    expect(cards[0]!.topicIds).toEqual(['t1']);
  });

  it('creates basic cards from Q::A lines', () => {
    const cards = extractCards(note('What is the load factor?::$\\alpha = n/m$\nSee https://example.com::x'));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ kind: 'basic', front: 'What is the load factor?', back: '$\\alpha = n/m$' });
  });

  it('P-20: re-extracting an unchanged note yields identical card IDs', () => {
    const body = 'A ==heap== is a tree.\nQ1::A1\n\nThe root is the ==minimum==.';
    const a = extractCards(note(body)).map((c) => c.id);
    const b = extractCards(note(`${body}\n\nA new unrelated paragraph.`)).map((c) => c.id);
    expect(a).toEqual(b.slice(0, a.length));
    expect(new Set(a).size).toBe(a.length);
    // IDs ignore whitespace and case changes in the front.
    expect(extractCards(note('a  ==HEAP== is a tree.'))[0]!.id).toBe(extractCards(note('A ==heap== is a tree.'))[0]!.id);
    // A different note gives different IDs.
    expect(extractCards({ ...note(body), id: 'n2' })[0]!.id).not.toBe(a[0]);
  });

  it('P-21: ==x== and Q::A inside code produce no card', () => {
    const body = ['```', 'x = "==not a card=="', 'Q::A', '```', 'Inline `==no==` here.', '$$', '==no==', '$$'].join('\n');
    expect(extractCards(note(body))).toEqual([]);
  });

  it('extracts cards from the Demo Student BST note format', () => {
    const cards = extractCards(
      note(
        'The worst case occurs when keys arrive in sorted order and the tree degenerates into a ==linked list==.\n\nWhat is the height?::$n - 1$, because every node has only a right child.',
      ),
    );
    expect(cards.map((c) => c.kind)).toEqual(['cloze', 'basic']);
  });
});
