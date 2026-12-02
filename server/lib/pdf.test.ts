import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makePdf } from '../test/pdfFixture.js';
import { runWithoutCanvas } from '../test/noCanvas.js';
import { DOMMatrixShim, ImageDataShim, Path2DShim, defaultCanvasLoader, installPdfGlobals, loadPdfParse, resetPdfRuntimeForTest } from './pdfRuntime.js';

const NAMES = ['DOMMatrix', 'ImageData', 'Path2D'] as const;
const g = globalThis as Record<string, unknown>;
let saved: Record<string, unknown>;
beforeEach(() => {
  saved = Object.fromEntries(NAMES.map((n) => [n, g[n]]));
  for (const n of NAMES) delete g[n];
  resetPdfRuntimeForTest();
});
afterEach(() => {
  resetPdfRuntimeForTest();
  for (const n of NAMES) {
    if (saved[n] === undefined) delete g[n];
    else g[n] = saved[n];
  }
});

describe('parsePdf without DOMMatrix, ImageData, or Path2D', () => {
  it('installs fallback shims and extracts text', async () => {
    for (const n of NAMES) expect(g[n]).toBeUndefined();
    // No canvas on this "host": the first load (which parsePdf then reuses) installs the shims.
    await loadPdfParse(async () => null);
    const { parsePdf } = await import('./pdf.js');
    const r = await parsePdf(makePdf(['Hello PDF']));
    expect(r).toMatchObject({ pageCount: 1, pages: [{ page: 1, text: 'Hello PDF' }] });
    expect((g.DOMMatrix as { isRazaiShim?: boolean }).isRazaiShim).toBe(true);
    expect(g.ImageData).toBe(ImageDataShim);
    expect(g.Path2D).toBe(Path2DShim);
  });

  it('prefers canvas classes from the loader when it provides them', async () => {
    class CanvasDOMMatrix extends DOMMatrixShim {}
    class CanvasImageData extends ImageDataShim {}
    class CanvasPath2D extends Path2DShim {}
    await loadPdfParse(async () => ({ DOMMatrix: CanvasDOMMatrix, ImageData: CanvasImageData, Path2D: CanvasPath2D }));
    expect([g.DOMMatrix, g.ImageData, g.Path2D]).toEqual([CanvasDOMMatrix, CanvasImageData, CanvasPath2D]);
  });

  it('the default loader returns canvas classes or null, never throws', async () => {
    const c = await defaultCanvasLoader();
    expect(c === null || typeof c.DOMMatrix === 'function').toBe(true);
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

  it('exposes DOMMatrix component getters and pre-multiplication', () => {
    const m = new DOMMatrixShim([1, 2, 3, 4, 5, 6]);
    expect([m.m11, m.m12, m.m21, m.m22, m.m41, m.m42]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new DOMMatrixShim([1, 0, 0, 1, 10, 0]).preMultiplySelf(new DOMMatrixShim([2, 0, 0, 2, 0, 0])).toArray()).toEqual([2, 0, 0, 2, 20, 0]);
    expect(new DOMMatrixShim(new Array(16).fill(0).map((_, i) => i)).toArray()).toEqual([0, 1, 4, 5, 12, 13]);
    expect(new DOMMatrixShim('matrix(1,0,0,1,0,0)').isIdentity).toBe(true);
    expect(new DOMMatrixShim([0, 0, 0, 0, 0, 0]).inverse().a).toBeNaN();
  });

  it('builds ImageData from data and accepts Path2D commands without rendering', () => {
    const img = new ImageDataShim(new Uint8ClampedArray(16), 2);
    expect([img.width, img.height, img.data.length]).toEqual([2, 2, 16]);
    const p = new Path2DShim();
    for (const fn of [p.addPath, p.moveTo, p.lineTo, p.bezierCurveTo, p.quadraticCurveTo, p.rect, p.arc, p.closePath]) expect(fn.call(p)).toBeUndefined();
  });
});

describe('loadPdfParse retry', () => {
  it('clears the cached loader after a failure so the next request retries', async () => {
    for (const n of NAMES) delete g[n];
    resetPdfRuntimeForTest();
    await expect(loadPdfParse(async () => {
      throw new Error('canvas loader crashed');
    })).rejects.toThrow('canvas loader crashed');
    const PDFParse = await loadPdfParse(async () => null);
    expect(typeof PDFParse).toBe('function');
  });
});

