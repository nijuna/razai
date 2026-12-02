/**
 * Every correctness property P-xx defined in design.md §5 must have a test
 * whose title starts with (or contains) "P-xx:" (Task 27.1).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    if (n === 'node_modules' || n.startsWith('.') || n === 'dist' || n === 'dist-server' || n === 'coverage') return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.test\.tsx?$/.test(n) ? [p] : [];
  });

describe('correctness property index', () => {
  const design = readFileSync(join(ROOT, '.kiro/specs/razai-core/design.md'), 'utf8');
  const section5 = design.slice(design.indexOf('## 5. Core algorithms'), design.indexOf('## 6. Feature layer'));
  const defined = [...new Set([...section5.matchAll(/\*\*(P-\d\d)\*\*/g)].map((m) => m[1]!))].sort();
  const titles = ['src', 'server', 'tests'].flatMap((d) => walk(join(ROOT, d))).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\bit(?:\.each\([^)]*\))?\(\s*['"`]([^'"`]+)/g)].map((m) => m[1]!));

  it('finds P-01 through P-47 in design §5', () => {
    expect(defined).toEqual(Array.from({ length: 47 }, (_, i) => `P-${String(i + 1).padStart(2, '0')}`));
  });

  it.each(defined)('%s has a named test', (pid) => {
    expect(titles.some((t) => t.includes(`${pid}:`))).toBe(true);
  });
});
