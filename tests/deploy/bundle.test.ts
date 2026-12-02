/** Built output audit (Task 28/30): no key literals in dist/ or dist-server/, and the entry chunk stays under budget. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findKeys } from '../security/keyPatterns.ts';

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

describe.skipIf(!existsSync(root('dist/index.html')) || !existsSync(root('dist-server/server/app.js')))('built output (requires npm run build)', () => {
  it('contains no credential-shaped strings', () => {
    const files = [...walk(root('dist')), ...walk(root('dist-server'))].filter((f) => /\.(js|mjs|css|html|json)$/.test(f) && !f.endsWith('.map'));
    const leaks = files.flatMap((f) => findKeys(readFileSync(f, 'utf8')).map((k) => `${f}: ${k}`));
    expect(leaks).toEqual([]);
  });

  it('keeps the entry script under 250 KB gzipped and free of heavy libraries', () => {
    const html = readFileSync(root('dist/index.html'), 'utf8');
    const entry = /<script type="module" crossorigin src="\/([^"]+)"/.exec(html)![1]!;
    const js = readFileSync(root(`dist/${entry}`));
    const gz = gzipSync(js, { level: 9 }).length;
    expect(gz).toBeLessThan(250 * 1024);
    const text = js.toString('utf8');
    for (const marker of ['KaTeX parse error', 'useDraggable', 'forceManyBody', 'zipSync']) expect(text).not.toContain(marker);
  });

  it('does not inline fonts as data: URIs, which the production CSP (font-src self) blocks', () => {
    const css = walk(root('dist')).filter((f) => f.endsWith('.css'));
    expect(css.length).toBeGreaterThan(0);
    for (const f of css) expect(readFileSync(f, 'utf8')).not.toMatch(/url\(\s*["']?data:font\//);
  });
});

