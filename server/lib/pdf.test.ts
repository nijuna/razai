import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makePdf } from '../test/pdfFixture.js';
import { runWithoutCanvas } from '../test/noCanvas.js';
import { DOMMatrixShim, ImageDataShim, installPdfGlobals } from './pdfRuntime.js';

// Force the no-canvas path for this file's in-process tests.
vi.mock('@napi-rs/canvas', () => {
  throw new Error("Cannot find module '@napi-rs/canvas'");
});

const NAMES = ['DOMMatrix', 'ImageData', 'Path2D'] as const;
const g = globalThis as Record<string, unknown>;
let saved: Record<string, unknown>;
beforeEach(() => {
  saved = Object.fromEntries(NAMES.map((n) => [n, g[n]]));
  for (const n of NAMES) delete g[n];
});
afterEach(() => {
  for (const n of NAMES) {
    if (saved[n] === undefined) delete g[n];
    else g[n] = saved[n];
  }
});

describe('parsePdf without DOMMatrix, ImageData, or Path2D', () => {
  it('installs fallback shims and extracts text', async () => {
    for (const n of NAMES) expect(g[n]).toBeUndefined();
    const { parsePdf } = await import('./pdf.js');
    const r = await parsePdf(makePdf(['Hello PDF']));
    expect(r).toMatchObject({ pageCount: 1, pages: [{ page: 1, text: 'Hello PDF' }] });
    expect((g.DOMMatrix as { isRazaiShim?: boolean }).isRazaiShim).toBe(true);
    expect(g.ImageData).toBe(ImageDataShim);
  });

  it('reproduces the crash when pdf-parse is imported without shims or canvas', () => {
    const root = fileURLToPath(new URL('../..', import.meta.url));
    const r = runWithoutCanvas(`let direct = 'loaded'; try { await import('pdf-parse'); } catch (e) { direct = String(e); } console.log(JSON.stringify({ direct }));`, root);
    expect(r.ok, r.stderr).toBe(true);
    expect((r.out as { direct: string }).direct).toContain('ReferenceError: DOMMatrix is not defined');
  }, 60_000);

  it('works in a fresh Node process where @napi-rs/canvas cannot load (serverless case)', () => {
    const root = fileURLToPath(new URL('../..', import.meta.url));
    const r = runWithoutCanvas(
      `const { makePdf } = await import('./server/test/pdfFixture.ts');
const before = [typeof globalThis.DOMMatrix, typeof globalThis.ImageData, typeof globalThis.Path2D];
const { parsePdf } = await import('./server/lib/pdf.ts');
const parsed = await parsePdf(makePdf(['Hello PDF']));
console.log(JSON.stringify({ before, parsed, shim: globalThis.DOMMatrix?.isRazaiShim === true }));`,
      root,
    );
    expect(r.ok, r.stderr).toBe(true);
    const out = r.out as { before: string[]; parsed: unknown; shim: boolean };
    expect(out.before).toEqual(['undefined', 'undefined', 'undefined']);
    expect(out.parsed).toEqual({ pageCount: 1, pages: [{ page: 1, text: 'Hello PDF' }] });
    expect(out.shim).toBe(true);
  }, 60_000);
});

describe('installPdfGlobals', () => {
  it('keeps existing globals, prefers canvas classes, and shims the rest', () => {
    class FakeImageData {}
    g.Path2D = 'existing';
    expect(installPdfGlobals({ ImageData: FakeImageData })).toEqual({ DOMMatrix: 'shim', ImageData: 'canvas', Path2D: 'existing' });
    expect(g.ImageData).toBe(FakeImageData);
    expect(g.Path2D).toBe('existing');
  });

  it('implements 2D DOMMatrix construction, multiplication, and inversion', () => {
    const m = new DOMMatrixShim([2, 0, 0, 3, 10, 20]);
    expect(m.toArray()).toEqual([2, 0, 0, 3, 10, 20]);
    expect(new DOMMatrixShim().isIdentity).toBe(true);
    expect(m.transformPoint({ x: 1, y: 1 })).toMatchObject({ x: 12, y: 23 });
    expect(m.multiply(m.inverse()).toArray().map((v) => Math.round(v * 1e9) / 1e9)).toEqual([1, 0, 0, 1, 0, 0]);
    expect(new DOMMatrixShim([1, 0, 0, 1, 0, 0]).translate(5, 6).scale(2).toArray()).toEqual([2, 0, 0, 2, 5, 6]);
    expect(() => new DOMMatrixShim([1, 2, 3])).toThrow(TypeError);
  });
});
