import { describe, expect, it } from 'vitest';
import { markdownToPlainText } from './markdownText';

describe('core/search markdownToPlainText', () => {
  it('keeps link labels and drops URLs', () => {
    expect(markdownToPlainText('See [more proofs](https://news.example/proofs) and [this](https://a.example/(x)) "now".')).toBe('See more proofs and this "now".');
    expect(markdownToPlainText('A [ref][1] link.\n\n[1]: https://x.example')).toBe('A ref link.');
    expect(markdownToPlainText('Auto <https://x.example/a> link')).toBe('Auto https://x.example/a link');
    expect(markdownToPlainText('![diagram](https://x.example/i.png) caption')).toBe('diagram caption');
  });

  it('removes emphasis, headings, quotes, code ticks, and escapes but keeps the words', () => {
    expect(markdownToPlainText('## Proof technique\n\n> **Assume** each _box_ holds *one* item: `n > m`.\n\n- first\n- second\n\n2 \\* 3')).toBe(
      'Proof technique\n\nAssume each box holds one item: n > m.\n\n• first\n• second\n\n2 * 3',
    );
    expect(markdownToPlainText('snake_case_name and 2*3*4')).toBe('snake_case_name and 2*3*4');
  });
});
