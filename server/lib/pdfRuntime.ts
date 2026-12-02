/**
 * Lazy pdf-parse loader that works in serverless Node.
 *
 * `pdfjs-dist` (used by pdf-parse) polyfills `DOMMatrix`, `ImageData`, and
 * `Path2D` from the optional `@napi-rs/canvas` package when its legacy build
 * loads, then calls `new DOMMatrix()` at module top level. Where the native
 * canvas binary is missing (e.g. a Vercel function), that import throws
 * `ReferenceError: DOMMatrix is not defined` and takes the whole server down.
 *
 * This module therefore:
 * 1. never imports pdf-parse statically, so the API starts even if PDF support cannot;
 * 2. installs the canvas classes if they load, otherwise minimal shims (text
 *    extraction never renders, so 2D matrix math and inert classes are enough);
 * 3. preloads the pdf.js worker by a static specifier and registers it as
 *    `globalThis.pdfjsWorker`, so pdf.js runs it on the main thread instead of
 *    importing a computed `workerSrc` path that serverless file tracing cannot follow.
 */
import type { PDFParse } from 'pdf-parse';

type Matrix2D = [number, number, number, number, number, number];

/** Minimal 2D `DOMMatrix` (a, b, c, d, e, f). Enough for pdf.js module setup and text-layer math. */
export class DOMMatrixShim {
  a = 1;
  b = 0;
  c = 0;
  d = 1;
  e = 0;
  f = 0;
  readonly is2D = true;
  static readonly isRazaiShim = true;

  constructor(init?: ArrayLike<number> | string) {
    if (init === undefined || typeof init === 'string') return;
    const v = Array.from(init);
    if (v.length === 6) [this.a, this.b, this.c, this.d, this.e, this.f] = v as Matrix2D;
    else if (v.length === 16) [this.a, this.b, this.c, this.d, this.e, this.f] = [v[0]!, v[1]!, v[4]!, v[5]!, v[12]!, v[13]!];
    else throw new TypeError('DOMMatrix expects 6 or 16 values.');
  }

  get m11() { return this.a; }
  get m12() { return this.b; }
  get m21() { return this.c; }
  get m22() { return this.d; }
  get m41() { return this.e; }
  get m42() { return this.f; }
  get isIdentity() {
    return this.a === 1 && this.b === 0 && this.c === 0 && this.d === 1 && this.e === 0 && this.f === 0;
  }

  private set6([a, b, c, d, e, f]: Matrix2D): this {
    Object.assign(this, { a, b, c, d, e, f });
    return this;
  }
  private static product(m: DOMMatrixShim, n: { a: number; b: number; c: number; d: number; e: number; f: number }): Matrix2D {
    return [m.a * n.a + m.c * n.b, m.b * n.a + m.d * n.b, m.a * n.c + m.c * n.d, m.b * n.c + m.d * n.d, m.a * n.e + m.c * n.f + m.e, m.b * n.e + m.d * n.f + m.f];
  }

  multiplySelf(other: DOMMatrixShim): this {
    return this.set6(DOMMatrixShim.product(this, other));
  }
  preMultiplySelf(other: DOMMatrixShim): this {
    return this.set6(DOMMatrixShim.product(other, this));
  }
  multiply(other: DOMMatrixShim): DOMMatrixShim {
    return new DOMMatrixShim(DOMMatrixShim.product(this, other));
  }
  translateSelf(tx = 0, ty = 0): this {
    return this.multiplySelf(new DOMMatrixShim([1, 0, 0, 1, tx, ty]));
  }
  translate(tx = 0, ty = 0): DOMMatrixShim {
    return new DOMMatrixShim(this.toArray()).translateSelf(tx, ty);
  }
  scaleSelf(sx = 1, sy = sx): this {
    return this.multiplySelf(new DOMMatrixShim([sx, 0, 0, sy, 0, 0]));
  }
  scale(sx = 1, sy = sx): DOMMatrixShim {
    return new DOMMatrixShim(this.toArray()).scaleSelf(sx, sy);
  }
  invertSelf(): this {
    const det = this.a * this.d - this.b * this.c;
    if (!det) return this.set6([NaN, NaN, NaN, NaN, NaN, NaN]);
    const { a, b, c, d, e, f } = this;
    return this.set6([d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]);
  }
  inverse(): DOMMatrixShim {
    return new DOMMatrixShim(this.toArray()).invertSelf();
  }
  transformPoint(p: { x?: number; y?: number } = {}): { x: number; y: number; z: number; w: number } {
    const x = p.x ?? 0;
    const y = p.y ?? 0;
    return { x: this.a * x + this.c * y + this.e, y: this.b * x + this.d * y + this.f, z: 0, w: 1 };
  }
  toArray(): Matrix2D {
    return [this.a, this.b, this.c, this.d, this.e, this.f];
  }
}

/** Minimal `ImageData`: `new ImageData(w, h)` or `new ImageData(data, w, h?)`. */
export class ImageDataShim {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  readonly colorSpace = 'srgb';
  constructor(a: number | Uint8ClampedArray, b: number, c?: number) {
    if (typeof a === 'number') {
      this.width = a;
      this.height = b;
      this.data = new Uint8ClampedArray(a * b * 4);
    } else {
      this.data = a;
      this.width = b;
      this.height = c ?? a.length / 4 / b;
    }
  }
}

/** Inert `Path2D`: path commands are accepted and ignored (nothing is rendered). */
export class Path2DShim {
  addPath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  bezierCurveTo(): void {}
  quadraticCurveTo(): void {}
  rect(): void {}
  arc(): void {}
  closePath(): void {}
}

export interface CanvasClasses {
  DOMMatrix?: unknown;
  ImageData?: unknown;
  Path2D?: unknown;
}

export type GlobalSource = 'existing' | 'canvas' | 'shim';

/**
 * Define `DOMMatrix`, `ImageData`, and `Path2D` on `globalThis` only where
 * undefined, preferring `canvas` classes and falling back to the shims.
 */
export function installPdfGlobals(canvas?: CanvasClasses | null): Record<'DOMMatrix' | 'ImageData' | 'Path2D', GlobalSource> {
  const g = globalThis as Record<string, unknown>;
  const shims = { DOMMatrix: DOMMatrixShim, ImageData: ImageDataShim, Path2D: Path2DShim } as const;
  const out = {} as Record<keyof typeof shims, GlobalSource>;
  for (const name of Object.keys(shims) as (keyof typeof shims)[]) {
    if (g[name] !== undefined) out[name] = 'existing';
    else if (canvas?.[name]) {
      g[name] = canvas[name];
      out[name] = 'canvas';
    } else {
      g[name] = shims[name];
      out[name] = 'shim';
    }
  }
  return out;
}

/**
 * Optional native package. Imported through a variable so TypeScript never
 * needs its type declarations (it is a transitive, possibly unhoisted or
 * absent dependency), and serverless file tracing does not try to bundle it.
 */
const CANVAS_PKG = '@napi-rs/canvas';

export type CanvasLoader = () => Promise<CanvasClasses | null>;

/** Load `@napi-rs/canvas` if this host has it; `null` otherwise. */
export const defaultCanvasLoader: CanvasLoader = async () => {
  try {
    const mod = (await import(CANVAS_PKG)) as CanvasClasses & { default?: CanvasClasses };
    return mod.DOMMatrix ? mod : (mod.default ?? null);
  } catch {
    return null; // Optional native dependency; text extraction works without it.
  }
};

let runtime: Promise<typeof PDFParse> | null = null;

/**
 * Load pdf-parse once per process with globals and the worker in place. The
 * first call wins; `loadCanvas` lets tests choose the canvas source
 * deterministically. Production callers use the default.
 */
export function loadPdfParse(loadCanvas: CanvasLoader = defaultCanvasLoader): Promise<typeof PDFParse> {
  runtime ??= (async () => {
    const needsGlobals = ['DOMMatrix', 'ImageData', 'Path2D'].some((n) => (globalThis as Record<string, unknown>)[n] === undefined);
    installPdfGlobals(needsGlobals ? await loadCanvas() : null);
    const worker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker ??= { WorkerMessageHandler: worker.WorkerMessageHandler };
    const { PDFParse } = await import('pdf-parse');
    return PDFParse;
  })().catch((e: unknown) => {
    runtime = null; // allow a retry on the next request
    throw e;
  });
  return runtime;
}

/** Test-only: forget the cached loader so the next call re-runs global installation. */
export function resetPdfRuntimeForTest(): void {
  runtime = null;
}
